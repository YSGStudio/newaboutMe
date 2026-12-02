import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { requireActor } from '@/lib/group-project/actor';
import { loadBoard, requireBoardTeacher, who } from '@/lib/starboard/access';
import { cleanTemplate } from '@/lib/starboard/card-fields';
import type { BoardView } from '@/lib/starboard/types';
import type { Criterion } from '@/lib/starboard/criteria';
import { cleanBoardTitle } from '@/lib/starboard/inputs';
import { dbFail, jsonError, notFoundResponse, readJson } from '@/lib/starboard/http';
import { boardFilePaths, descendantBoardIds, removeStoragePaths } from '@/lib/starboard/storage';

type Params = { params: { boardId: string } };

/**
 * 작업장 화면 데이터(원본 get_board_view). 가리기로 숨긴 데이터는 응답에 없다.
 *
 * DB 왕복을 줄이려고 서로 기다릴 필요 없는 조회는 한 번에 던진다(2026-12-02).
 *   1) 권한 확인(loadBoard) ‖ 이 작업장의 변경 시각(content_at)
 *   2) 보드 화면 RPC ‖ 댓글 RPC ‖ 댓글 허용 여부 ‖ (학생 작업장 화면이면) 평가 기준
 * 예전에는 보드 화면 → 기준 → 댓글 순서로 기다려 왕복이 2~3번 더 있었다.
 *
 * content_at은 화면(BoardScreen)이 "이미 받은 변경인지" 가리는 데 쓴다. 보드 화면을 읽기 **전에** 읽으므로
 * 화면 데이터는 항상 이 시각 이후의 것이다 — 그래서 이 값으로 다시 받기를 건너뛰어도 변경을 놓치지 않는다.
 */
export async function GET(req: Request, { params }: Params) {
  const auth = await requireActor(req);
  if ('error' in auth) return auth.error;
  const [ctx, event] = await Promise.all([
    loadBoard(auth.actor, params.boardId),
    supabaseAdmin.from('sb_board_events').select('content_at').eq('board_id', params.boardId).maybeSingle(),
  ]);
  if ('error' in ctx) return ctx.error;

  // 평가 작업장(sb_evaluation_board와 같은 판단): 학생 개인 보드는 부모 작업장의 기준·댓글 설정을 따른다.
  const evaluationBoardId = ctx.board.kind === 'personal' && ctx.board.parent_id ? ctx.board.parent_id : ctx.board.id;
  // 작업장에서 학생은 등록된 기준을 볼 수 있다. 점수와 피드백은 기존 공개 규칙을 따른다.
  // 보드 화면이 기준을 담아 오지 않았을 때만 쓰지만, 기다리지 않으려고 미리 같이 읽는다.
  const wantRubric = !ctx.isTeacher && new URL(req.url).searchParams.get('rubric') === '1';

  const [viewRes, comments, flag, rubric] = await Promise.all([
    supabaseAdmin.rpc('sb_get_board_view', { p_board: ctx.board.id, ...who(auth.actor) }),
    // 카드 댓글과 학생 댓글 허용 여부(개인 보드는 부모 작업장 설정)
    supabaseAdmin.rpc('sb_get_board_comments', { p_board: ctx.board.id, ...who(auth.actor) }),
    supabaseAdmin.from('sb_boards').select('comments_enabled').eq('id', evaluationBoardId).maybeSingle(),
    wantRubric
      ? supabaseAdmin
          .from('sb_board_criteria')
          .select('criterion:sb_criteria(id, name, description, levels)')
          .eq('board_id', evaluationBoardId)
          .order('position')
      : null,
  ]);
  if (viewRes.error) return dbFail(viewRes.error);
  if (!viewRes.data) return notFoundResponse();
  const view = viewRes.data as BoardView;
  if (wantRubric && rubric && !view.criteria.length) {
    if (rubric.error) return dbFail(rubric.error);
    view.criteria = (rubric.data ?? []).map((row) => row.criterion as unknown as Criterion);
  }
  if (comments.error) return dbFail(comments.error);
  view.comments = (comments.data ?? {}) as BoardView['comments'];
  view.board.comments_enabled = Boolean(flag.data?.comments_enabled);
  view.content_at = event.data?.content_at ?? null;
  return NextResponse.json({ view });
}

const HIDE = ['off', 'hidden', 'count', 'anonymous'];
const ACCESS = ['none', 'read', 'edit'];

/** 교사: 작업장 설정(원본 updateBoardSettings). 모두 공개/다시 가리기는 revealed만 바꾼다. */
export async function PATCH(req: Request, { params }: Params) {
  const auth = await requireActor(req);
  if ('error' in auth) return auth.error;
  const ctx = await requireBoardTeacher(auth.actor, params.boardId);
  if ('error' in ctx) return ctx.error;
  const body = await readJson(req);
  const patch: Record<string, unknown> = {};
  if (body.title !== undefined) {
    const t = cleanBoardTitle(body.title);
    if (typeof t !== 'string') return jsonError(t.error, 400);
    patch.title = t;
  }
  if (body.hide_mode !== undefined) {
    if (!HIDE.includes(body.hide_mode as string)) return jsonError('가리기 방식이 올바르지 않습니다.', 400);
    patch.hide_mode = body.hide_mode;
  }
  if (body.default_access !== undefined) {
    if (!ACCESS.includes(body.default_access as string)) return jsonError('권한 값이 올바르지 않습니다.', 400);
    patch.default_access = body.default_access;
  }
  for (const k of ['show_criteria', 'revealed', 'peer_review', 'comments_enabled'] as const) {
    if (body[k] !== undefined) {
      if (typeof body[k] !== 'boolean') return jsonError('설정 값이 올바르지 않습니다.', 400);
      patch[k] = body[k];
    }
  }
  if (body.card_fields !== undefined) {
    const t = cleanTemplate(body.card_fields);
    if (typeof t === 'string') return jsonError(t, 400);
    patch.card_fields = t;
  }
  if (!Object.keys(patch).length) return jsonError('바꿀 내용이 없습니다.', 400);
  const { error } = await supabaseAdmin.from('sb_boards').update(patch).eq('id', ctx.board.id);
  if (error) return dbFail(error);
  return NextResponse.json({ ok: true });
}

/** 교사: 작업장 삭제(원본 deleteBoard). 하위 작업장·카드·첨부 파일까지 지운다. */
export async function DELETE(req: Request, { params }: Params) {
  const auth = await requireActor(req);
  if ('error' in auth) return auth.error;
  const ctx = await requireBoardTeacher(auth.actor, params.boardId);
  if ('error' in ctx) return ctx.error;
  const ids = await descendantBoardIds(ctx.project.id, ctx.board.id);
  const paths = await boardFilePaths(ids);
  const { error } = await supabaseAdmin.from('sb_boards').delete().eq('id', ctx.board.id);
  if (error) return dbFail(error);
  await removeStoragePaths(paths);
  return NextResponse.json({ parentId: ctx.board.parent_id });
}
