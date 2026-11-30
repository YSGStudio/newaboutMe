import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { requireActor } from '@/lib/group-project/actor';
import { loadCard } from '@/lib/starboard/access';
import { dbFail, forbiddenResponse, isUuid, notFoundResponse } from '@/lib/starboard/http';

type Params = { params: { commentId: string } };

/** 댓글 지우기(2026-11-30). 담임 교사는 모든 댓글, 학생은 자기 댓글만. 카드를 읽을 수 없으면 404. */
export async function DELETE(req: Request, { params }: Params) {
  const auth = await requireActor(req);
  if ('error' in auth) return auth.error;
  if (!isUuid(params.commentId)) return notFoundResponse();
  const { data: comment } = await supabaseAdmin
    .from('sb_comments')
    .select('id, card_id, author_student_id')
    .eq('id', params.commentId)
    .maybeSingle();
  if (!comment) return notFoundResponse();
  const ctx = await loadCard(auth.actor, comment.card_id as string);
  if ('error' in ctx) return ctx.error;
  if (!ctx.isTeacher && comment.author_student_id !== auth.actor.id) return forbiddenResponse('내가 쓴 댓글만 지울 수 있어요.');
  const { error } = await supabaseAdmin.from('sb_comments').delete().eq('id', comment.id);
  if (error) return dbFail(error);
  return NextResponse.json({ ok: true });
}
