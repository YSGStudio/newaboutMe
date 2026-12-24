import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { requireActor } from '@/lib/starboard/actor';
import { loadBoard } from '@/lib/starboard/access';
import { dbFail } from '@/lib/starboard/http';

type Params = { params: { boardId: string } };

/**
 * 학생: 이 작업장에서 내가 친구들에게 준 별점 전부(친구 id → 별점). 평가 창을 열 때 채워 둔다.
 * 예전에는 친구마다 따로 받아 반 전체가 서로 평가하면 요청이 학생 수의 제곱으로 늘었다(2026-12-24 한 번으로 합침).
 * 읽지 못하면 빈 별점이 아니라 오류를 돌려준다 — 빈 칸으로 보이면 저장할 때 예전 별점을 덮어쓴다.
 */
export async function GET(req: Request, { params }: Params) {
  const auth = await requireActor(req);
  if ('error' in auth) return auth.error;
  if (auth.actor.kind !== 'student') return NextResponse.json({ reviews: {} });
  const ctx = await loadBoard(auth.actor, params.boardId);
  if ('error' in ctx) return ctx.error;
  const { data, error } = await supabaseAdmin
    .from('sb_peer_reviews')
    .select('target_student_id,stars')
    .eq('board_id', ctx.board.id)
    .eq('reviewer_student_id', auth.actor.id);
  if (error) return dbFail(error);
  return NextResponse.json({ reviews: Object.fromEntries((data ?? []).map((r) => [r.target_student_id, r.stars])) });
}
