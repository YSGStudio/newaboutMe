import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { requireActor } from '@/lib/group-project/actor';
import { authorColumns, loadCard } from '@/lib/starboard/access';
import { aiCheckComment } from '@/lib/starboard/comment-ai';
import { COMMENT_MAX, quickCheck } from '@/lib/starboard/comment-check';
import { dbFail, forbiddenResponse, jsonError, readJson } from '@/lib/starboard/http';

type Params = { params: { cardId: string } };

/**
 * 카드 댓글 쓰기(2026-11-30). 그 카드를 읽을 수 있어야 한다(가리기로 숨긴 카드는 404).
 * - 교사(담임): 언제나 쓸 수 있고 검사하지 않는다.
 * - 학생: 작업장의 학생 댓글이 켜져 있어야 한다(개인 보드는 부모 작업장 설정).
 *   간단 검사 → AI 검사를 통과해야 저장한다. 걸리면 422와 다시 쓰라는 안내 문구를 돌려준다.
 * 수정 기능은 없다.
 */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireActor(req);
  if ('error' in auth) return auth.error;
  const ctx = await loadCard(auth.actor, params.cardId);
  if ('error' in ctx) return ctx.error;
  const body = await readJson(req);
  const text = typeof body.body === 'string' ? body.body.trim() : '';

  if (!ctx.isTeacher) {
    const evalBoardId = ctx.board.kind === 'personal' ? ctx.board.parent_id : ctx.board.id;
    const { data: flag } = await supabaseAdmin.from('sb_boards').select('comments_enabled').eq('id', evalBoardId ?? ctx.board.id).maybeSingle();
    if (!flag?.comments_enabled) return forbiddenResponse('지금은 댓글을 쓸 수 없어요.');

    const { data: recent } = await supabaseAdmin
      .from('sb_comments')
      .select('body')
      .eq('card_id', ctx.card.id)
      .eq('author_student_id', auth.actor.id)
      .order('created_at', { ascending: false })
      .limit(5);
    let check = quickCheck(text, (recent ?? []).map((r) => r.body as string));
    if (check.ok) check = (await aiCheckComment(text, ctx.card.title)) ?? check;
    if (!check.ok) return NextResponse.json({ error: check.message, reason: check.reason, blocked: true }, { status: 422 });
  } else if (!text) {
    return jsonError('댓글 내용을 적어 주세요.', 400);
  } else if (text.length > COMMENT_MAX) {
    return jsonError(`댓글은 ${COMMENT_MAX}자까지 쓸 수 있습니다.`, 400);
  }

  const { data, error } = await supabaseAdmin
    .from('sb_comments')
    .insert({ card_id: ctx.card.id, board_id: ctx.board.id, body: text, ...authorColumns(auth.actor, 'author') })
    .select('id')
    .single();
  if (error) return dbFail(error);
  return NextResponse.json({ id: data.id });
}
