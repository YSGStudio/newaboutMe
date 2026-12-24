import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { requireActor } from '@/lib/starboard/actor';
import { loadProject, who } from '@/lib/starboard/access';
import { dbFail } from '@/lib/starboard/http';
import { sharedEvents } from '@/lib/starboard/shared-reads';
import type { TreeNode } from '@/lib/starboard/types';

type Params = { params: { projectId: string } };

/**
 * 작업장 트리(원본 get_board_tree) + 작업장별 보이는 카드 수(원본 loadCardCounts)
 *
 * ?open=1 — 프로젝트를 처음 열 때 쓴다(2026-12-03). 트리·변경 시각(versions 라우트와 같은 내용)·
 * 볼 수 있는 작업장의 카드 수(counts 라우트와 같은 계산)를 한 번에 준다. 예전에는 화면이 이 셋을
 * 요청 세 번으로 나눠 받았고, 요청마다 로그인·프로젝트 확인을 다시 해서 20명이 동시에 들어오면
 * 첫 10초에 Supabase 호출이 300번 몰렸다.
 * ?counts=skip — 구조가 바뀌어 트리만 다시 받을 때. 카드 수는 화면이 따로 받는다.
 */
export async function GET(req: Request, { params }: Params) {
  const auth = await requireActor(req);
  if ('error' in auth) return auth.error;
  const ctx = await loadProject(auth.actor, params.projectId);
  if ('error' in ctx) return ctx.error;
  const args = { p_project: ctx.project.id, ...who(auth.actor) };
  const sp = new URL(req.url).searchParams;
  const open = sp.get('open') === '1';
  const skipCounts = open || sp.get('counts') === 'skip';
  const [tree, counts, events] = await Promise.all([
    supabaseAdmin.rpc('sb_get_board_tree', args),
    skipCounts ? { data: [], error: null } : supabaseAdmin.rpc('sb_visible_card_counts', args),
    open
      ? sharedEvents(ctx.project.id, { fresh: true }).then((r) => ({ data: r.value, error: null }), (error: { message: string; code?: string }) => ({ data: null, error }))
      : { data: null, error: null },
  ]);
  const failed = tree.error ?? counts.error ?? events.error;
  if (failed) return dbFail(failed);
  const nodes = (tree.data ?? []) as TreeNode[];
  const countMap: Record<string, number> = {};
  for (const r of (counts.data ?? []) as { board_id: string; count: number }[]) countMap[r.board_id] = Number(r.count);
  if (open) {
    const ids = nodes.filter((n) => n.accessible).map((n) => n.id);
    for (const id of ids) countMap[id] = 0;
    for (let i = 0; i < ids.length; i += 500) {
      const { data, error } = await supabaseAdmin.rpc('sb_visible_counts_for_boards', { ...args, p_boards: ids.slice(i, i + 500) });
      if (error) return dbFail(error);
      for (const row of (data ?? []) as { board_id: string; count: number }[]) countMap[row.board_id] = Number(row.count);
    }
  }
  return NextResponse.json({
    project: ctx.project,
    isTeacher: ctx.isTeacher,
    nodes,
    counts: countMap,
    ...(open ? { events: events.data ?? [] } : {}),
  });
}
