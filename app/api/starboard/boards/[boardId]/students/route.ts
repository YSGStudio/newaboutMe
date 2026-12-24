import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { requireActor } from '@/lib/starboard/actor';
import { requireBoardTeacher } from '@/lib/starboard/access';
import type { Criterion } from '@/lib/starboard/criteria';
import { dbFail } from '@/lib/starboard/http';

type Params = { params: { boardId: string } };

/** 교사: 학생별 보기(원본 get_board_student_summary) */
export async function GET(req: Request, { params }: Params) {
  const auth = await requireActor(req);
  if ('error' in auth) return auth.error;
  const ctx = await requireBoardTeacher(auth.actor, params.boardId);
  if ('error' in ctx) return ctx.error;
  const { data, error } = await supabaseAdmin.rpc('sb_get_board_student_summary', { p_board: ctx.board.id, p_teacher: auth.actor.id });
  if (error) return dbFail(error);
  // 별 개수를 5점 만점으로 바꾸려면 기준마다 단계 수가 필요하다
  const attached = await supabaseAdmin.from('sb_board_criteria')
    .select('sb_criteria!inner(id,name,description,levels)')
    .eq('board_id', ctx.board.id)
    .order('position')
    .returns<{ sb_criteria: Criterion }[]>();
  if (attached.error) return dbFail(attached.error);
  const reviews: { reviewer_student_id: string; target_student_id: string; stars: Record<string, number> }[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const page = await supabaseAdmin.from('sb_peer_reviews')
      .select('reviewer_student_id, target_student_id, stars')
      .eq('board_id', ctx.board.id)
      .order('id')
      .range(offset, offset + pageSize - 1);
    if (page.error) return dbFail(page.error);
    reviews.push(...page.data);
    if (page.data.length < pageSize) break;
  }
  return NextResponse.json({ board: { id: ctx.board.id, title: ctx.board.title }, summary: data, criteria: attached.data.map((row) => row.sb_criteria), reviews });
}
