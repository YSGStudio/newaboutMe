/**
 * 학생 읽기 요청이 함께 쓰는 DB 조회 (2026-12-24). 기억하는 방식은 shared-loader.ts, 학생별 계산은 student-view.ts.
 * 교사 요청과 쓰기 권한 확인은 여기를 거치지 않고 늘 DB에서 바로 읽는다.
 */
import 'server-only';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createSharedLoader } from './shared-loader';
import type { BoardSnapshot } from './student-view';
import type { Access, BoardView, Project } from './types';

/** 권한·보관·가리기 설정을 바꾼 뒤 예전 상태가 남을 수 있는 최대 시간이기도 하다. */
const SNAPSHOT_TTL_MS = 10_000;
const EVENTS_TTL_MS = 3_000;

type DbResult<T> = { data: T | null; error: { message: string; code?: string } | null };
function unwrap<T>(r: DbResult<T>): T | null {
  if (r.error) throw r.error;
  return r.data;
}

type BoardMeta = BoardSnapshot['board'] & {
  id: string;
  parent_id: string | null;
  sb_projects: { teacher_id: string; class_id: string; archived_at: string | null };
};

async function loadSnapshot(boardId: string): Promise<BoardSnapshot | null> {
  const meta = unwrap(await supabaseAdmin
    .from('sb_boards')
    .select('id,parent_id,kind,owner_student_id,default_access,sb_projects!inner(teacher_id,class_id,archived_at)')
    .eq('id', boardId)
    .maybeSingle<BoardMeta>());
  if (!meta) return null;
  const evaluationBoard = meta.kind === 'personal' && meta.parent_id ? meta.parent_id : meta.id;
  const [view, members, permissions, evaluations] = await Promise.all([
    supabaseAdmin.rpc('sb_open_board', { p_board: boardId, p_teacher: meta.sb_projects.teacher_id, p_student: null, p_rubric: true }),
    supabaseAdmin.from('students').select('id').eq('class_id', meta.sb_projects.class_id),
    supabaseAdmin.from('sb_board_permissions').select('student_id,access').eq('board_id', boardId),
    supabaseAdmin.from('sb_evaluations').select('student_id,levels,feedback,updated_at').eq('board_id', evaluationBoard).eq('published', true),
  ]);
  const data = unwrap<BoardView>(view);
  if (!data) return null;
  return {
    board: { kind: meta.kind, owner_student_id: meta.owner_student_id, default_access: meta.default_access },
    project: { class_id: meta.sb_projects.class_id, archived_at: meta.sb_projects.archived_at },
    members: new Set((unwrap(members) ?? []).map((m) => m.id as string)),
    permissions: new Map((unwrap(permissions) ?? []).map((p) => [p.student_id as string, p.access as Access])),
    view: data,
    evaluations: new Map((unwrap(evaluations) ?? []).map(({ student_id, ...e }) => [student_id as string, e])),
  };
}

/** 작업장 화면 사본 */
export const sharedBoard = createSharedLoader(loadSnapshot, SNAPSHOT_TTL_MS);

/** 프로젝트 행 */
export const sharedProject = createSharedLoader(
  async (projectId): Promise<Project | null> =>
    unwrap(await supabaseAdmin.from('sb_projects').select('*').eq('id', projectId).maybeSingle<Project>()),
  SNAPSHOT_TTL_MS,
);

export type BoardEvent = { board_id: string; content_at: string; structure_at: string; counts_at: string | null };

/** 프로젝트의 작업장별 변경 시각 */
export const sharedEvents = createSharedLoader(
  async (projectId): Promise<BoardEvent[]> =>
    unwrap(await supabaseAdmin.from('sb_board_events').select('board_id,content_at,structure_at,counts_at').eq('project_id', projectId)) ?? [],
  EVENTS_TTL_MS,
);
