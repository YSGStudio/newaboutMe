'use client';

/**
 * ProjectRoom — 프로젝트 = 하나의 방(원본 projects/[id]/layout.tsx + ProjectSidebar)
 * 왼쪽 작업장 사이드바는 방 안 모든 화면에서 유지되고(작업장 설정 화면에서만 숨김), 오른쪽에 현재 화면을 그립니다.
 * 프로젝트를 열면(home) 소개·최신 카드·멤버 화면 대신 첫 작업장의 카드 화면으로 바로 갑니다(교사·학생 모두).
 *
 * 실시간 반영: 원본은 Supabase Realtime(board_events)을 구독했다. 별빛로그 학생은 Auth 사용자가 아니라
 * 같은 방식을 쓸 수 없어, 3초마다 변경 시각(versions)만 가볍게 읽고 바뀐 것만 다시 부른다.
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
import type { BoardView, Project, TreeNode } from '@/lib/starboard/types';
import { firstAccessible } from '@/lib/starboard/tree';
import { json, useSb, type Screen } from './context';
import ProjectSidebar from './ProjectSidebar';
import BoardScreen from './BoardScreen';
import WorkspaceSettings from './WorkspaceSettings';

type RoomScreen = Exclude<Screen, { name: 'projects' } | { name: 'criteria' }>;
type Tree = { project: Project; isTeacher: boolean; nodes: TreeNode[] };
type Ev = { board_id: string; content_at: string; structure_at: string };

export type RoomSignals = {
  /** 구조가 바뀔 때마다 오른다 */
  structure: number;
  /** 작업장별 내용 변경 횟수 */
  content: Record<string, number>;
};

export default function ProjectRoom({ screen }: { screen: RoomScreen }) {
  const { api, go } = useSb();
  const projectId = screen.projectId;
  const [tree, setTree] = useState<Tree | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [error, setError] = useState('');
  const [signals, setSignals] = useState<RoomSignals>({ structure: 0, content: {} });
  const pendingCounts = useRef(new Set<string>());
  const last = useRef<Map<string, Ev> | null>(null);
  /** 작업장 id → 마지막으로 받은 화면. 위 주석 "작업장 화면 기억" 참고. */
  const viewCache = useRef(new Map<string, BoardView>());

  const loadTree = useCallback(async () => {
    const t = await api<Tree>(`/projects/${projectId}/tree?counts=skip`);
    setTree(t);
    setError('');
    return t;
  }, [api, projectId]);

  useEffect(() => {
    loadTree().catch((e: Error) => setError(e.message));
  }, [loadTree]);

  const poll = useCallback(async () => {
    const { events } = await api<{ events: Ev[] }>(`/projects/${projectId}/versions`);
    const next = new Map(events.map((e) => [e.board_id, e]));
    const prev = last.current;

    let structure = !!prev && prev.size !== next.size;
    const changed: string[] = [];
    if (prev) {
      for (const [id, event] of next) {
        const before = prev.get(id);
        if (!before || before.structure_at !== event.structure_at) structure = true;
        if (before && before.content_at !== event.content_at) changed.push(id);
      }
    }
    if (!structure && prev && !changed.length && !pendingCounts.current.size) return;
    const currentTree = structure ? await loadTree() : tree;
    if (!currentTree) return;
    last.current = next;
    if (structure || changed.length) {
      if (structure) viewCache.current.clear();
      setSignals(s => {
        const content = { ...s.content };
        for (const id of changed) content[id] = (content[id] ?? 0) + 1;
        return { structure: s.structure + Number(structure), content };
      });
    }

    if (structure) {
      pendingCounts.current.clear();
      setCounts({});
    }
    const changedIds = new Set(changed);
    for (const node of currentTree.nodes) {
      if (node.accessible && (!prev || structure || changedIds.has(node.id))) pendingCounts.current.add(node.id);
    }
    const boardIds = Array.from(pendingCounts.current);
    if (!boardIds.length) return;
    const result = await api<{ counts: Record<string, number> }>(
      `/projects/${projectId}/counts`, json('POST', { boardIds }),
    );
    setCounts(old => ({ ...old, ...result.counts }));
    pendingCounts.current.clear();
  }, [api, projectId, loadTree, tree]);

  usePoll(poll, { enabled: Boolean(tree), intervalMs: 3000, immediate: true });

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
      </div>
    );
  }
  if (!tree) return <p className="hint">불러오는 중...</p>;
  if (firstId) return <p className="hint">불러오는 중...</p>;

  const refresh = () => {
    loadTree().catch(() => {});
  };
  const onSettings = screen.name === 'settings';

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
            <p className="hint">{tree.isTeacher ? '첫 작업장을 만들면 수업 자료와 카드를 모을 수 있어요.' : '선생님이 작업장을 열면 여기에서 카드를 볼 수 있어요.'}</p>
            {tree.isTeacher && (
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
        {screen.name === 'settings' && (
          <WorkspaceSettings project={tree.project} nodes={tree.nodes} counts={counts} initialSelected={screen.boardId ?? null} initialTab={screen.tab} onTreeChanged={refresh} />
        )}
      </div>
    </div>
  );
}
