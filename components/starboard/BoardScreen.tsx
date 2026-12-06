'use client';

/**
 * BoardScreen — 작업장 화면(원본 boards/[boardId]/page.tsx + BoardClient)
 * 작업장 머리에 현재 위치와 운영 버튼을 모아 두고, 변경 신호를 받으면 보드를 다시 불러옵니다.
 * 방(ProjectRoom)이 기억해 둔 화면이 있으면 그것부터 바로 그리고, 뒤에서 최신 화면을 받아 바꿉니다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Notice from '@/components/ui/Notice';
import { HIDE_MODE_LABEL } from '@/lib/starboard/hiding';
import { pathTo } from '@/lib/starboard/tree';
import type { BoardView, Project, TreeNode } from '@/lib/starboard/types';
import { json, useSb } from './context';
import type { RoomSignals } from './ProjectRoom';
import Kanban from './Kanban';
import { primeSignedUrls } from './attachments/useSignedUrls';
import StudentStatusOverlay from './StudentStatusOverlay';

/**
 * 남이 고친 내용 신호를 모아 받는 시간(ms): 첫 신호부터 5~10초 뒤에 한 번만 받는다(2026-12-03).
 * 학생 20명 부하 시험에서 카드 한 장(사진 포함)이 신호 2~3개를 내고, 신호마다 반 전체가 화면을 다시 받아
 * 초당 16건쯤에서 Supabase 앞단이 멈췄다. 모아 받으면 연달아 바뀌어도 학생마다 한 번이다.
 * 내 카드는 낙관적 업데이트로 바로 보이고, 친구 카드만 몇 초 늦게 보인다.
 */
const SIGNAL_GATHER_MIN_MS = 5_000;
const SIGNAL_GATHER_SPREAD_MS = 5_000;

type Props = {
  project: Project;
  boardId: string;
  tree: TreeNode[];
  signals: RoomSignals;
  /** 방이 기억해 둔 작업장 화면(작업장 id → 화면). 받을 때마다 여기에 다시 적는다. */
  viewCache?: Map<string, BoardView>;
};

export default function BoardScreen({ project, boardId, tree, signals, viewCache }: Props) {
  const { api, go, isTeacher, readOnly } = useSb();
  /** 작업장 설정·공개·글쓰기 켜고 끄기 버튼을 그릴지(교사 읽기 전용이면 감춘다) */
  const canManage = isTeacher && !readOnly;
  // 기억한 화면이 있으면 "불러오는 중" 없이 바로 그린다. 아래 첫 요청이 최신으로 바꾼다.
  const [view, setView] = useState<BoardView | null | undefined>(() => viewCache?.get(boardId));
  /** 지금 화면이 기억에서 꺼낸 것이고 아직 서버로 확인하지 않았는지 */
  const fromCache = useRef(view !== undefined);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  /** 학생별 활동 전체 화면 창(교사, 공용 작업장) */
  const [statusOpen, setStatusOpen] = useState(false);

  /** 지금 화면을 읽기 직전의 작업장 변경 시각. 아래 신호 effect가 이미 받은 변경인지 가린다. */
  const seenAt = useRef<string | null>(null);

  /** 받는 중인 요청과, 그사이 또 받아야 한다는 표시(겹쳐 쏘지 않고 끝난 뒤 한 번만 더 받는다) */
  const inFlight = useRef<Promise<void> | null>(null);
  const again = useRef(false);

  const fetchView = useCallback(async () => {
    try {
      const requestedAt = Date.now();
      const r = await api<{ view: BoardView }>(`/boards/${boardId}?rubric=1`);
      primeSignedUrls(r.view.signed_urls);
      seenAt.current = r.view.content_at ?? null;
      const next = { ...r.view, fetched_at: requestedAt };
      setView(next);
      viewCache?.set(boardId, next);
      fromCache.current = false;
      setError('');
    } catch (e) {
      if (fromCache.current) {
        // 기억한 화면을 서버가 확인해 주지 않았다(권한이 사라졌거나 작업장이 지워졌을 수 있음) — 예전 화면을 남기지 않는다.
        viewCache?.delete(boardId);
        fromCache.current = false;
        setView(null);
      } else {
        // 보던 중 잠깐의 실패는 보던 화면을 그대로 둔다.
        setView((v) => (v === undefined ? null : v));
      }
      setError(e instanceof Error ? e.message : '불러오지 못했습니다.');
    }
  }, [api, boardId, viewCache]);

  /**
   * 작업장 화면 받기. 앞선 요청이 안 끝났으면 새로 쏘지 않고 끝난 뒤 한 번만 더 받는다(2026-12-03).
   * 서버가 느려질 때 신호·저장마다 요청이 겹겹이 쌓여 DB를 더 막던 것을 끊는다.
   */
  const refetchView = useCallback((): Promise<void> => {
    if (inFlight.current) {
      again.current = true;
      return inFlight.current;
    }
    const run = (async () => {
      try {
        do {
          again.current = false;
          await fetchView();
        } while (again.current);
      } finally {
        inFlight.current = null;
      }
    })();
    inFlight.current = run;
    return run;
  }, [fetchView]);

  // 처음 열 때와 구조가 바뀔 때는 늘 다시 받는다. 내용 변경 신호는 이미 받은 화면보다 새로울 때만 받는다.
  // 내가 카드를 고치면 칸반이 저장 직후 화면을 한 번 받는데(onChanged), 다음 폴링이 같은 변경을 또 알려 와
  // 같은 화면을 두 번 받던 것을 막는다(2026-12-02). 남이 고친 변경은 시각이 더 새로우므로 그대로 받는다.
  const mine = signals.content[boardId] ?? 0;
  const signalAt = signals.contentAt[boardId];
  const handledStructure = useRef<number | null>(null);
  /** 모아 받는 중인 타이머와, 그동안 온 가장 새 신호 시각 */
  const gatherTimer = useRef<number | null>(null);
  const latestSignalAt = useRef<string | undefined>(signalAt);
  latestSignalAt.current = signalAt;
  useEffect(() => () => {
    if (gatherTimer.current) window.clearTimeout(gatherTimer.current);
  }, []);
  useEffect(() => {
    const structureChanged = handledStructure.current !== signals.structure;
    handledStructure.current = signals.structure;
    const alreadySeen = Boolean(signalAt && seenAt.current && Date.parse(signalAt) <= Date.parse(seenAt.current));
    if (!structureChanged && alreadySeen) return;
    // 처음 열 때·구조가 바뀔 때는 바로 받는다.
    if (structureChanged) {
      refetchView();
      return;
    }
    // 남이 고친 내용 신호는 모아서 한 번만 받는다(위 SIGNAL_GATHER_MIN_MS 주석). 이미 모으는 중이면 그 타이머가 함께 받는다.
    // 새 신호가 와도 타이머를 다시 시작하지 않는다 — 계속 바뀌는 수업 중에도 최대 10초 안에는 받는다.
    if (gatherTimer.current) return;
    gatherTimer.current = window.setTimeout(() => {
      gatherTimer.current = null;
      const at = latestSignalAt.current;
      // 그사이 내 저장 뒤 다시 받기(onChanged)가 이미 이 변경까지 받았으면 건너뛴다
      if (at && seenAt.current && Date.parse(at) <= Date.parse(seenAt.current)) return;
      refetchView();
    }, SIGNAL_GATHER_MIN_MS + Math.random() * SIGNAL_GATHER_SPREAD_MS);
  }, [refetchView, signals.structure, mine, signalAt]);

  const b = view?.board;
  const path = useMemo(() => pathTo(tree, boardId), [tree, boardId]);

  /** 교사 아이콘 설정(글쓰기·평가) — 서버도 담임 교사만 받는다(requireBoardTeacher). */
  const toggle = async (patch: Record<string, unknown>) => {
    if (!b) return;
    setPending(true);
    try {
      await api(`/boards/${b.id}`, json('PATCH', patch));
      setError('');
      await refetchView();
    } catch (e) {
      setError(e instanceof Error ? e.message : '바꾸지 못했습니다.');
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="sb-board-screen">

      {view === undefined ? (
        <p className="hint">불러오는 중...</p>
      ) : !view || !b ? (
        <div className="card sb-no-access" data-testid="no-access">
          <p>{error && error !== '찾을 수 없어요' ? error : '이 보드를 볼 권한이 없습니다.'}</p>
          {error && error !== '찾을 수 없어요' && (
            <button type="button" className="sb-btn ghost" onClick={() => refetchView()}>
              다시 불러오기
            </button>
          )}
        </div>
      ) : (
        <>
          <Notice type="error" message={error} />
          <Kanban
            view={view}
            onChanged={refetchView}
            appearance="workspace"
            heading={
              <div className={canManage ? 'sb-board-heading has-tools' : 'sb-board-heading'}>
                {canManage && (
                  <div className="sb-board-title-tools" role="group" aria-label="작업장 관리">
                    <button
                      type="button"
                      className="sb-round-btn"
                      aria-label="작업장 설정"
                      title="작업장 설정"
                      onClick={() => go({ name: 'settings', projectId: project.id, boardId: b.id })}
                    >
                      <span aria-hidden="true">⚙️</span>
                    </button>
                    {b.kind === 'shared' && b.hide_mode !== 'off' && (
                      <button
                        type="button"
                        className={b.revealed ? 'sb-round-btn is-on' : 'sb-round-btn'}
                        aria-label={b.revealed ? '다시 가리기' : '모두 공개'}
                        title={b.revealed ? '다시 가리기' : '모두 공개'}
                        disabled={pending}
                        onClick={() => toggle({ revealed: !b.revealed })}
                      >
                        <span aria-hidden="true">{b.revealed ? '🔒' : '👁️'}</span>
                      </button>
                    )}
                    {b.kind === 'shared' && (
                      <>
                        <button
                          type="button"
                          className={b.default_access === 'edit' ? 'sb-round-btn is-on' : 'sb-round-btn is-off'}
                          aria-pressed={b.default_access === 'edit'}
                          aria-label={b.default_access === 'edit' ? '학생 글쓰기 켜짐 — 눌러서 끄기' : '학생 글쓰기 꺼짐 — 눌러서 켜기'}
                          title={b.default_access === 'none' ? '학생에게 숨긴 작업장이에요. 설정 › 권한에서 바꿔요.' : b.default_access === 'edit' ? '학생 글쓰기 켜짐' : '학생 글쓰기 꺼짐'}
                          disabled={pending || b.default_access === 'none'}
                          data-testid="toggle-writing"
                          onClick={() => toggle({ default_access: b.default_access === 'edit' ? 'read' : 'edit' })}
                        >
                          <span aria-hidden="true">✏️</span>
                        </button>
                        <button
                          type="button"
                          className={b.comments_enabled ? 'sb-round-btn is-on' : 'sb-round-btn is-off'}
                          aria-pressed={Boolean(b.comments_enabled)}
                          aria-label={b.comments_enabled ? '학생 댓글 켜짐 — 눌러서 끄기' : '학생 댓글 꺼짐 — 눌러서 켜기'}
                          title={b.comments_enabled ? '학생 댓글 켜짐' : '학생 댓글 꺼짐'}
                          disabled={pending}
                          data-testid="toggle-comments"
                          onClick={() => toggle({ comments_enabled: !b.comments_enabled })}
                        >
                          <span aria-hidden="true">💬</span>
                        </button>
                        <button
                          type="button"
                          className={b.peer_review ? 'sb-round-btn is-on' : 'sb-round-btn is-off'}
                          aria-pressed={Boolean(b.peer_review)}
                          aria-label={b.peer_review ? '학생끼리 평가 켜짐 — 눌러서 끄기' : '학생끼리 평가 꺼짐 — 눌러서 켜기'}
                          title={b.peer_review ? '학생끼리 평가 켜짐' : '학생끼리 평가 꺼짐'}
                          disabled={pending}
                          data-testid="toggle-peer-review"
                          onClick={() => toggle({ peer_review: !b.peer_review })}
                        >
                          <span aria-hidden="true">⭐</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
                {/* 글자 칸 — 프로젝트 경로와 작업장 이름 */}
                <div className="sb-board-heading-text">
                  <p>{[project.title, ...path.slice(0, -1).map((node) => node.title)].join(' / ')}</p>
                  <h1 data-testid="board-title">{b.title || path.at(-1)?.title}</h1>
                </div>
              </div>
            }
            actions={isTeacher && b.kind === 'shared' && (
              <button type="button" className="sb-btn-dark" data-testid="open-student-status" onClick={() => setStatusOpen(true)}>
                <span aria-hidden="true">📊</span> 학생별 활동
              </button>
            )}
            status={isTeacher && b.kind === 'shared' && b.hide_mode !== 'off' && (
              <p className="sb-visibility-note">
                <strong>학생에게 보이는 범위</strong>
                {b.revealed ? ' · 현재 모두 공개 중' : ` · ${HIDE_MODE_LABEL[b.hide_mode]}`}
                {canManage && (
                  <button type="button" className="sb-link" onClick={() => go({ name: 'settings', projectId: project.id, boardId: b.id, tab: '가리기' })}>공개 범위 확인</button>
                )}
              </p>
            )}
          />
        </>
      )}
      {statusOpen && b && (
        <StudentStatusOverlay
          boardId={b.id}
          boardTitle={b.title}
          onClose={() => {
            setStatusOpen(false);
            refetchView();
          }}
        />
      )}
    </div>
  );
}
