import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { requireActor, type Actor } from '@/lib/starboard/actor';
import { requireBoardTeacher, who } from '@/lib/starboard/access';
import { cleanTemplate } from '@/lib/starboard/card-fields';
import type { BoardView } from '@/lib/starboard/types';
import { sharedBoard } from '@/lib/starboard/shared-reads';
import { studentView } from '@/lib/starboard/student-view';
import { cleanBoardTitle } from '@/lib/starboard/inputs';
import { dbFail, isUuid, jsonError, notFoundResponse, readJson } from '@/lib/starboard/http';
import { boardFilePaths, descendantBoardIds, removeStoragePaths, signPathsCached } from '@/lib/starboard/storage';

type Params = { params: { boardId: string } };

/**
 * 학생 화면을 반 전체가 나눠 쓰는 사본에서 만든다(2026-12-24, shared-reads.ts·student-view.ts).
 * 가리기가 걸린 작업장이면 'personal' — 아래 GET이 예전처럼 DB 함수로 학생별 화면을 받는다.
 *   ?fresh=1       방금 저장했거나 구조가 바뀌었다. 지금부터 새로 읽은 것만 쓴다.
 *   ?since=<시각>  이 변경 시각까지 들어 있는 사본만 쓴다.
 */
async function fromShared(actor: Extract<Actor, { kind: 'student' }>, boardId: string, sp: URLSearchParams) {
  const since = Date.parse(sp.get('since') ?? '');
  const { value, at } = await sharedBoard(boardId, {
    fresh: sp.get('fresh') === '1',
    accept: Number.isNaN(since) ? undefined : (s) => !s || Date.parse(s.view.content_at ?? '') >= since,
  });
  return { view: value && studentView(value, { id: actor.id, classId: actor.classId }), ageMs: Date.now() - at };
}

/**
 * 작업장 화면 데이터(원본 get_board_view). 가리기로 숨긴 데이터는 응답에 없다.
 *
 * 권한 확인·화면·댓글·댓글 허용·변경 시각·(학생) 평가 기준을 DB 함수 sb_open_board 한 번으로 받는다(2026-12-03).
 * 예전에는 왕복이 8번이라 수업 중 반 전체가 동시에 열면 운영 DB가 포화됐다.
 * 권한 판단은 함수 안의 sb_get_board_view가 한다(볼 수 없으면 null → 404).
 */
export async function GET(req: Request, { params }: Params) {
  const auth = await requireActor(req);
  if ('error' in auth) return auth.error;
  if (!isUuid(params.boardId)) return notFoundResponse();
  // 작업장에서 학생은 등록된 기준을 볼 수 있다. 점수와 피드백은 기존 공개 규칙을 따른다.
  const sp = new URL(req.url).searchParams;
  const wantRubric = sp.get('rubric') === '1';
  if (auth.actor.kind === 'student' && wantRubric) {
    try {
      const { view, ageMs } = await fromShared(auth.actor, params.boardId, sp);
      if (!view) return notFoundResponse();
      if (view !== 'personal') return NextResponse.json({ view: await withThumbs(view), age_ms: ageMs });
    } catch (e) {
      return dbFail(e as { message: string; code?: string });
    }
  }
  const { data, error } = await supabaseAdmin.rpc('sb_open_board', {
    p_board: params.boardId,
    ...who(auth.actor),
    p_rubric: wantRubric,
  });
  if (error) return dbFail(error);
  if (!data) return notFoundResponse();
  return NextResponse.json({ view: await withThumbs(data as BoardView) });
}

async function withThumbs(view: BoardView): Promise<BoardView> {
  // 카드 미리보기(썸네일) 주소를 함께 준다. 화면에 들어 있는 경로 = 이 사람이 볼 수 있는 경로(가리기 적용)라
  // 서명 URL 라우트를 따로 부르지 않아도 같은 규칙이다. 실패하면 빼고 보낸다(화면이 따로 받는다).
  const thumbs = view.cards.flatMap((c) => c.attachments.flatMap((a) => (a.thumb_path ? [a.thumb_path] : [])));
  return thumbs.length ? { ...view, signed_urls: await signPathsCached(thumbs) } : view;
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
