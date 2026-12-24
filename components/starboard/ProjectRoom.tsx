'use client';

/**
 * ProjectRoom — 프로젝트 = 하나의 방(원본 projects/[id]/layout.tsx + ProjectSidebar)
 * 왼쪽 작업장 사이드바는 방 안 모든 화면에서 유지되고(작업장 설정 화면에서만 숨김), 오른쪽에 현재 화면을 그립니다.
 * 프로젝트를 열면(home) 소개·최신 카드·멤버 화면 대신 첫 작업장의 카드 화면으로 바로 갑니다(교사·학생 모두).
 *
 * 실시간 반영(2026-12-03~): DB 트리거가 'sb:project:<id>' 채널로 보내는 변경 알림 방송(Realtime Broadcast)을 듣는다.
 * 학생은 Auth 사용자가 아니라 원본처럼 테이블 변경 구독(RLS)은 못 쓰고, 내용 없는 public 방송만 쓴다.
 * 방송을 듣는 동안 폴링은 3분 안전장치로만 돌고, 연결이 끊기면 아래 10초 폴링으로 돌아간다.
 * 예전 방식: 10초마다 변경 시각(versions)만 가볍게 읽고 바뀐 것만 다시 부른다.
 * (2026-12-02 3초→10초: 내용이 바뀌면 보고 있는 학생 전원이 보드 화면을 다시 불러, 수업 중 운영 DB(Micro)의
 *  CPU가 바닥나 로그인·대시보드까지 느려졌다. 내가 고친 카드는 낙관적 업데이트로 바로 보이므로
 *  남의 변경이 몇 초 늦게 오는 것만 달라진다. POLL_INTERVAL_MS를 줄이면 되돌릴 수 있다.)
 *   - structure 변경(작업장·권한) → 트리·카드 수를 다시 부르고 열린 화면도 새로 고친다
 *   - 작업장 content 변경 → 카드 수를 다시 세고, 그 작업장을 보고 있으면 화면을 새로 고친다
 * 탭이 뒤에 있으면 usePoll이 멈춘다.
 *
 * 작업장 화면 기억(viewCache): 한 번 받은 작업장 화면을 이 방에 있는 동안 기억해 두고, 다시 열면 기억한 화면을
 * 바로 그린 뒤 뒤에서 최신으로 맞춘다(BoardScreen). 작업장을 옮길 때마다 "불러오는 중"부터 기다리지 않게 하려는 것.
 * 구조(작업장·권한)가 바뀌면 기억을 모두 비운다 — 권한이 줄어든 작업장을 예전 화면으로 보여 주지 않게.
 * 방을 나가면(프로젝트 목록 등) 이 컴포넌트와 함께 사라진다.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Notice from '@/components/ui/Notice';
import usePoll from '@/lib/use-poll';
import { createSupabaseBrowser } from '@/lib/supabase/browser';
import type { BoardView, Project, TreeNode } from '@/lib/starboard/types';
import { firstAccessible } from '@/lib/starboard/tree';
import { json, useSb, type Screen } from './context';
import ProjectSidebar from './ProjectSidebar';
import BoardScreen from './BoardScreen';
import WorkspaceSettings from './WorkspaceSettings';

/** 변경 확인 주기. 위 머리 주석 참고. 실제로는 화면마다 POLL_JITTER_MS 안에서 조금씩 다르게 돈다. */
const POLL_INTERVAL_MS = 10_000;
/**
 * 화면마다 주기를 이만큼 안에서 무작위로 늘린다(2026-12-03).
 * 반 전체가 같은 순간 작업장을 열면 10초마다 똑같은 박자로 요청이 몰려 DB가 밀렸다.
 */
const POLL_JITTER_MS = 5_000;
/** 변경 확인이 이보다 오래 걸리거나 실패하면 서버가 바쁜 것으로 보고 POLL_BACKOFF_MS 동안 쉰다. */
const POLL_SLOW_MS = 4_000;
const POLL_BACKOFF_MS = 30_000;

/**
 * 카드 수 요청이 실패하면 이만큼 쉬었다가 다시 센다(2026-12-02).
 * 예전에는 실패하면 받을 목록이 비워지지 않아 폴링마다 같은 요청을 되풀이했다. 운영 DB에 함수가 빠졌던 날
 * 학생 전원이 3초마다 실패 요청을 보내 Supabase 연결 통로가 막히고 로그인까지 수 분씩 멈췄다.
 * 사이드바 카드 수만 늦게 맞춰질 뿐 화면 갱신(신호)은 그대로 돈다.
 */
const COUNTS_RETRY_MS = 60_000;
/** 카드 수는 이 간격 안에 한 번만 센다(사이드바 숫자라 몇 초 늦어도 된다). */
const COUNTS_MIN_GAP_MS = 15_000;
/** 학생은 더 드물게, 그리고 늘 흩어서 센다 — 2026-12-04에 10명이 2초 안에 함께 세면서 멈추기 시작했다. */
const STUDENT_COUNTS_MIN_GAP_MS = 60_000;
const COUNTS_SPREAD_MS = 10_000;
/**
 * 변경 알림 방송을 듣는 동안의 안전장치 폴링 주기. 방송을 놓친 변경을 이 안에 따라잡는다.
 * 끊겼다 다시 이어지면 RESYNC_SPREAD_MS 안에 바로 한 번 맞추므로 1분에서 3분으로 늘렸다(2026-12-24).
 */
const LIVE_POLL_INTERVAL_MS = 180_000;
const RESYNC_SPREAD_MS = 5_000;
/** 처음 열 때 변경 시각을 함께 받았으니 이 시간 동안은 폴링을 건너뛴다(ms). */
const OPEN_POLL_SKIP_MS = 10_000;
/**
 * 변경 알림 방송이 끊긴 동안의 폴링 상한(ms). 끊긴 채로 폴링할 때마다 간격을 두 배로 늘린다(10 → 20 → 40 → 60초).
 * 방송이 끊기는 건 대개 서버가 바쁠 때라, 반 전체가 10초마다 묻던 것을 그대로 두면 회복을 더 늦춘다(2026-12-03).
 * 다시 연결되면 원래 간격으로 돌아간다.
 */
const OFFLINE_POLL_MAX_MS = 60_000;

type RoomScreen = Exclude<Screen, { name: 'projects' } | { name: 'criteria' }>;
type Tree = { project: Project; isTeacher: boolean; nodes: TreeNode[] };
/**
 * 작업장별 변경 시각(sb_board_events). counts_at은 보이는 카드 수가 달라질 수 있는 변경(카드 생성·삭제·섹션 이동,
 * 섹션 변경)에만 오른다(2026-12-03) — 댓글·본문 수정에는 카드 수를 다시 세지 않는다.
 * 마이그레이션 전 서버처럼 counts_at이 없으면 내용 변경마다 센다(예전 동작).
 */
type Ev = { board_id: string; content_at: string; structure_at: string; counts_at?: string | null };

export type RoomSignals = {
  /** 구조가 바뀔 때마다 오른다 */
  structure: number;
  /** 작업장별 내용 변경 횟수 */
  content: Record<string, number>;
  /** 작업장별 마지막 내용 변경 시각(sb_board_events.content_at). BoardScreen이 이미 받은 변경인지 가린다. */
  contentAt: Record<string, string>;
};

export default function ProjectRoom({ screen }: { screen: RoomScreen }) {
  const { api, go, isTeacher, readOnly } = useSb();
  const projectId = screen.projectId;
  const [tree, setTree] = useState<Tree | null>(null);
  /** 방송 처리처럼 렌더 밖에서 최신 트리를 읽을 때 */
  const treeRef = useRef<Tree | null>(null);
  treeRef.current = tree;
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [error, setError] = useState('');
  const [signals, setSignals] = useState<RoomSignals>({ structure: 0, content: {}, contentAt: {} });
  const pendingCounts = useRef(new Set<string>());
  /** 카드 수 요청이 실패한 뒤 다시 시도해도 되는 시각(ms). 실패한 요청을 매 폴링마다 되풀이하지 않게 한다. */
  const countsRetryAt = useRef(0);
  const last = useRef<Map<string, Ev> | null>(null);
  /** 작업장 id → 마지막으로 받은 화면. 위 주석 "작업장 화면 기억" 참고. */
  const viewCache = useRef(new Map<string, BoardView>());

  const loadTree = useCallback(async () => {
    const t = await api<Tree>(`/projects/${projectId}/tree?counts=skip`);
    setTree(t);
    setError('');
    return t;
  }, [api, projectId]);

  /**
   * 프로젝트를 처음 열 때: 트리·변경 시각·카드 수를 요청 한 번으로 받는다(tree 라우트 ?open=1, 2026-12-03).
   * 변경 시각을 이미 받았으니 곧바로 도는 첫 폴링(과 방송 연결 직후 주기가 바뀌며 도는 폴링)은 건너뛴다.
   */
  const openProject = useCallback(async () => {
    const t = await api<Tree & { counts: Record<string, number>; events: Ev[] }>(`/projects/${projectId}/tree?open=1`);
    const { counts: firstCounts, events, ...rest } = t;
    last.current = new Map(events.map((e) => [e.board_id, e]));
    pollPauseUntil.current = Date.now() + OPEN_POLL_SKIP_MS;
    countsAt.current = Date.now();
    setCounts(firstCounts);
    // 작업장을 처음 열 때도 이 시각까지 들어 있는 화면만 받게 한다(BoardScreen의 since) — 방금 올린 카드가 새로고침 뒤 빠지지 않게
    setSignals((s) => ({ ...s, contentAt: Object.fromEntries(events.map((e) => [e.board_id, e.content_at])) }));
    setTree(rest);
    setError('');
  }, [api, projectId]);

  useEffect(() => {
    openProject().catch((e: Error) => setError(e.message));
  }, [openProject]);

  /** 서버가 바빠서 변경 확인을 쉬는 마감 시각(ms) */
  const pollPauseUntil = useRef(0);
  const [pollInterval] = useState(() => POLL_INTERVAL_MS + Math.round(Math.random() * POLL_JITTER_MS));
  const [liveInterval] = useState(() => LIVE_POLL_INTERVAL_MS + Math.round(Math.random() * POLL_JITTER_MS));
  /** 변경 알림 방송을 듣고 있는지. 듣는 동안 폴링은 안전장치로만 느리게 돈다. */
  const [live, setLive] = useState(false);
  const liveRef = useRef(false);
  liveRef.current = live;
  /** 방송이 끊긴 채로 폴링한 횟수(간격 늘리기, OFFLINE_POLL_MAX_MS 주석) */
  const [offlineStep, setOfflineStep] = useState(0);
  useEffect(() => {
    if (live) setOfflineStep(0);
  }, [live]);
  /** 마지막으로 카드 수를 받은 시각과 미뤄 둔 카드 수 요청 */
  const countsAt = useRef(0);
  const countsTimer = useRef<number | null>(null);
  /** 변경 반영을 한 번에 하나씩(폴링과 방송이 겹쳐도 순서대로) */
  const chain = useRef<Promise<void>>(Promise.resolve());

  /** 받을 카드 수를 센다. 반 전체가 같은 변경을 받으므로 COUNTS_MIN_GAP_MS 안에는 한 번만, 조금씩 흩어서. */
  const flushCounts = useCallback(async (scheduled = false) => {
    countsTimer.current = null;
    const boardIds = Array.from(pendingCounts.current);
    if (!boardIds.length) return;
    const gap = isTeacher ? COUNTS_MIN_GAP_MS : STUDENT_COUNTS_MIN_GAP_MS;
    const wait = Math.max(countsRetryAt.current, countsAt.current + gap) - Date.now();
    if (wait > 0 || (!isTeacher && !scheduled)) {
      const spread = Math.random() * (isTeacher ? 2_000 : COUNTS_SPREAD_MS);
      countsTimer.current = window.setTimeout(() => void flushCounts(true).catch(() => {}), Math.max(0, wait) + spread);
      return;
    }
    countsAt.current = Date.now();
    let result: { counts: Record<string, number> };
    try {
      result = await api<{ counts: Record<string, number> }>(
        `/projects/${projectId}/counts`, json('POST', { boardIds }),
      );
    } catch (e) {
      // 받을 목록은 남겨 두고(나중에 다시 센다) 재시도만 미룬다.
      countsRetryAt.current = Date.now() + COUNTS_RETRY_MS;
      throw e;
    }
    countsRetryAt.current = 0;
    setCounts(old => ({ ...old, ...result.counts }));
    for (const id of boardIds) pendingCounts.current.delete(id);
  }, [api, projectId, isTeacher]);

  useEffect(() => () => {
    if (countsTimer.current) window.clearTimeout(countsTimer.current);
  }, []);

  /** 작업장별 변경 시각 목록(next)을 지난번과 견주어 화면에 알린다. 폴링과 방송이 함께 쓴다. */
  const applyEvents = useCallback(async (next: Map<string, Ev>) => {
    const prev = last.current;

    let structure = !!prev && prev.size !== next.size;
    const changed: string[] = [];
    /** 카드 수를 다시 셀 작업장(Ev 주석) */
    const countsChanged: string[] = [];
    if (prev) {
      for (const [id, event] of next) {
        const before = prev.get(id);
        if (!before || before.structure_at !== event.structure_at) structure = true;
        if (before && before.content_at !== event.content_at) changed.push(id);
        const knowsCounts = before?.counts_at !== undefined && event.counts_at !== undefined;
        if (before && (knowsCounts ? before.counts_at !== event.counts_at : before.content_at !== event.content_at)) countsChanged.push(id);
      }
    }
    // 받을 카드 수가 남아 있어도, 방금 실패했다면 재시도 시각 전에는 쉰다(아래 COUNTS_RETRY_MS 주석).
    const countsDue = pendingCounts.current.size > 0 && Date.now() >= countsRetryAt.current;
    if (!structure && prev && !changed.length && !countsDue) return;
    const currentTree = structure ? await loadTree() : treeRef.current;
    if (!currentTree) return;
    last.current = next;
    if (structure || changed.length) {
      if (structure) viewCache.current.clear();
      setSignals(s => {
        const content = { ...s.content };
        const contentAt = { ...s.contentAt };
        for (const id of changed) {
          content[id] = (content[id] ?? 0) + 1;
          contentAt[id] = next.get(id)!.content_at;
        }
        return { structure: s.structure + Number(structure), content, contentAt };
      });
    }

    if (structure) {
      pendingCounts.current.clear();
      setCounts({});
    }
    const countIds = new Set(countsChanged);
    for (const node of currentTree.nodes) {
      if (node.accessible && (!prev || structure || countIds.has(node.id))) pendingCounts.current.add(node.id);
    }
    if (!countsTimer.current) await flushCounts();
  }, [loadTree, flushCounts]);

  const enqueue = useCallback((work: () => Promise<void>) => {
    const run = chain.current.then(work, work);
    chain.current = run.catch(() => {});
    return run;
  }, []);

  const poll = useCallback(() => enqueue(async () => {
    if (Date.now() < pollPauseUntil.current) return;
    if (!liveRef.current) setOfflineStep((n) => Math.min(n + 1, 3));
    const started = Date.now();
    let events: Ev[];
    try {
      ({ events } = await api<{ events: Ev[] }>(`/projects/${projectId}/versions`));
    } catch (e) {
      pollPauseUntil.current = Date.now() + POLL_BACKOFF_MS;
      throw e;
    }
    if (Date.now() - started > POLL_SLOW_MS) pollPauseUntil.current = Date.now() + POLL_BACKOFF_MS;
    await applyEvents(new Map(events.map((e) => [e.board_id, e])));
  }), [enqueue, api, projectId, applyEvents]);

  // 첫 변경 시각은 openProject가 받아 두므로 바로 묻지 않는다(immediate 없음 — 간격이 바뀔 때마다 한 번 더 묻던 것도 막는다).
  // 탭에 돌아오면 usePoll이 바로 한 번 맞춘다.
  const offlineInterval = Math.min(pollInterval * 2 ** offlineStep, OFFLINE_POLL_MAX_MS);
  usePoll(poll, { enabled: Boolean(tree), intervalMs: live ? liveInterval : offlineInterval });

  // 변경 알림 방송 듣기(2026-12-03). DB 트리거(sb_board_events_broadcast)가 작업장 id와 변경 시각만 보낸다.
  // 방송 하나가 바뀐 작업장 하나의 새 시각이므로, 지난 목록에 그 한 줄만 바꿔 넣어 폴링과 같은 판단을 탄다.
  // 탭이 뒤에 있으면 흘려보낸다 — 돌아오면 usePoll이 바로 한 번 맞춘다.
  const hasTree = Boolean(tree);
  useEffect(() => {
    if (!hasTree) return;
    let dropped = false;
    let resync: number | null = null;
    const supabase = createSupabaseBrowser();
    const channel = supabase
      .channel(`sb:project:${projectId}`)
      .on('broadcast', { event: 'board_event' }, ({ payload }) => {
        const ev = payload as Ev | undefined;
        if (!ev?.board_id || document.hidden) return;
        void enqueue(async () => {
          const prev = last.current;
          if (!prev) return;
          const next = new Map(prev);
          next.set(ev.board_id, ev);
          await applyEvents(next);
        }).catch(() => {});
      })
      .subscribe((status) => {
        const on = status === 'SUBSCRIBED';
        setLive(on);
        // 끊긴 사이의 변경은 방송으로 다시 오지 않는다. 반 전체가 함께 이어지므로 흩어서 맞춘다.
        if (on && dropped && resync === null) {
          resync = window.setTimeout(() => {
            resync = null;
            if (!document.hidden) void poll().catch(() => {});
          }, Math.random() * RESYNC_SPREAD_MS);
        }
        dropped = !on;
      });
    return () => {
      if (resync !== null) window.clearTimeout(resync);
      setLive(false);
      void supabase.removeChannel(channel);
    };
  }, [hasTree, projectId, enqueue, applyEvents, poll]);

  // 프로젝트 첫 화면(home)은 첫 작업장의 카드 화면으로 바로 넘긴다. 볼 수 있는 작업장이 없을 때만 빈 안내를 그린다.
  const firstId = tree && screen.name === 'home' ? (firstAccessible(tree.nodes)?.id ?? null) : null;
  useEffect(() => {
    if (firstId) go({ name: 'board', projectId, boardId: firstId });
  }, [firstId, go, projectId]);

  if (error && !tree) {
    return (
      <div className="sb-room">
        <Notice type="error" message={error} />
        <button type="button" className="sb-btn ghost" onClick={() => go({ name: 'projects' })}>
          ← 프로젝트 목록
        </button>
        <button type="button" className="sb-btn ghost" onClick={() => openProject().catch((e: Error) => setError(e.message))}>
          다시 불러오기
        </button>
      </div>
    );
  }
  if (!tree) return <p className="hint">불러오는 중...</p>;
  if (firstId) return <p className="hint">불러오는 중...</p>;

  const refresh = () => {
    loadTree().catch(() => {});
  };
  // 교사 읽기 전용이면 설정 화면에 들어가는 버튼을 모두 감췄다. 그래도 들어오면 사이드바와 안내만 그린다.
  const onSettings = screen.name === 'settings' && !readOnly;
  const canManage = tree.isTeacher && !readOnly;

  return (
    <div className={onSettings ? 'sb-room is-wide' : 'sb-room'}>
      {!onSettings && (
        <ProjectSidebar
          projectId={projectId}
          title={tree.project.title}
          nodes={tree.nodes}
          counts={counts}
          currentId={screen.name === 'board' ? screen.boardId : undefined}
          onHome={screen.name === 'home'}
          onChanged={refresh}
        />
      )}
      <div className="sb-room-main">
        {screen.name === 'home' && (
          <div className="card sb-empty-board sb-empty-project" data-testid="empty-project">
            <p className="sb-empty-title">아직 작업장이 없어요</p>
            <p className="hint">{canManage ? '첫 작업장을 만들면 수업 자료와 카드를 모을 수 있어요.' : tree.isTeacher ? '이 프로젝트에는 작업장이 없습니다.' : '선생님이 작업장을 열면 여기에서 카드를 볼 수 있어요.'}</p>
            {canManage && (
              <button type="button" className="sb-btn-gold" onClick={() => go({ name: 'settings', projectId })}>＋ 첫 작업장 만들기</button>
            )}
          </div>
        )}
        {screen.name === 'board' && (
          <BoardScreen
            key={screen.boardId}
            project={tree.project}
            boardId={screen.boardId}
            tree={tree.nodes}
            signals={signals}
            viewCache={viewCache.current}
          />
        )}
        {screen.name === 'settings' && readOnly && <p className="hint">별빛보드는 현재 읽기 전용이라 작업장 설정을 열 수 없습니다.</p>}
        {onSettings && (
          <WorkspaceSettings project={tree.project} nodes={tree.nodes} counts={counts} initialSelected={screen.boardId ?? null} initialTab={screen.tab} onTreeChanged={refresh} />
        )}
      </div>
    </div>
  );
}
