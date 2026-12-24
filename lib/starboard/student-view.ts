/**
 * 작업장 화면 하나를 반 전체가 나눠 쓰기 위한 계산 (2026-12-24, DB를 부르지 않는 순수 함수).
 *
 * 교사가 보는 화면(sb_open_board)을 한 번 읽어 두고 학생별로 다른 부분만 바꾼다: 내 카드·내 댓글 표시, 권한, 내 평가.
 *
 * **가리기가 하나라도 걸린 작업장은 나눠 쓰지 않는다**(canShare가 false). 누가 무엇을 볼 수 있는지는 DB 함수만 판단하고,
 * 여기에 가리기 규칙을 옮겨 적지 않는다 — 어긋나면 남의 카드가 새기 때문이다.
 * 접근 수준은 DB 함수 sb_student_access와 같은 규칙이다. 그 함수를 고치면 여기도 고친다.
 */
import type { Criterion } from './criteria';
import type { Access, BoardView } from './types';

export type BoardSnapshot = {
  board: { kind: 'shared' | 'personal'; owner_student_id: string | null; default_access: Access };
  project: { class_id: string; archived_at: string | null };
  /** 이 학급의 학생 id. 지워지거나 다른 반으로 옮긴 학생은 확인증이 남아 있어도 볼 수 없다 */
  members: Set<string>;
  /** 학생 id → 따로 정한 권한 */
  permissions: Map<string, Access>;
  /** 교사가 보는 화면 */
  view: BoardView;
  /** 학생 id → 공개된 평가 */
  evaluations: Map<string, { levels: Record<string, number>; feedback: string; updated_at: string }>;
};

export function canShare(s: BoardSnapshot): boolean {
  const columns = new Set(s.view.columns.map((c) => c.id));
  return s.view.columns.every((c) => c.effective_hide === 'off') && s.view.cards.every((c) => columns.has(c.column_id));
}

export function studentAccess(s: BoardSnapshot, student: { id: string; classId: string }): Access {
  if (s.project.class_id !== student.classId || s.project.archived_at || !s.members.has(student.id)) return 'none';
  const own = s.permissions.get(student.id);
  if (own) return own;
  if (s.board.kind === 'personal' && s.board.owner_student_id === student.id) return 'edit';
  return s.board.default_access;
}

/** 학생 화면(rubric=1). 볼 수 없으면 null, 나눠 쓸 수 없으면 'personal'(DB가 학생별로 판단). */
export function studentView(s: BoardSnapshot, student: { id: string; classId: string }): BoardView | null | 'personal' {
  const access = studentAccess(s, student);
  if (access === 'none') return null;
  if (!canShare(s)) return 'personal';

  let mine: BoardView['my_evaluation'] = null;
  const evaluation = s.evaluations.get(student.id);
  if (evaluation && (s.board.kind === 'shared' || s.board.owner_student_id === student.id)) {
    const byId = new Map<string, Criterion>(s.view.criteria.map((c) => [c.id, c]));
    // 작업장에서 뗀 기준으로 받은 평가는 기준 글을 따로 읽어야 하므로 DB에 맡긴다.
    if (Object.keys(evaluation.levels).some((id) => !byId.has(id))) return 'personal';
    mine = { ...evaluation, criteria: s.view.criteria.filter((c) => c.id in evaluation.levels) };
  }

  const isMe = (role: string | null | undefined, id: string | null) => role === 'student' && id === student.id;
  return {
    ...s.view,
    board: { ...s.view.board, default_access: null, viewer_id: student.id, access, can_write: access === 'edit' },
    cards: s.view.cards.map((c) => {
      const isMine = isMe(c.author_role, c.author_id);
      return { ...c, is_mine: isMine, can_edit: isMine && access === 'edit' };
    }),
    comments: Object.fromEntries(
      Object.entries(s.view.comments ?? {}).map(([cardId, list]) => [
        cardId,
        list.map((c) => {
          const isMine = isMe(c.author_role, c.author_id);
          return { ...c, is_mine: isMine, can_delete: isMine };
        }),
      ]),
    ),
    my_evaluation: mine,
  };
}
