/**
 * 모둠 프로젝트 인증 어댑터.
 * 교사(Supabase Auth)와 학생(자체 쿠키 세션)을 Actor 하나로 합친다.
 *
 * 한 브라우저에 두 세션이 함께 있을 수 있어서 화면이 X-GP-Actor 헤더로 쓸 세션을 고른다.
 * 서버는 고른 세션을 그대로 검증하므로 헤더 값 자체는 아무 권한도 주지 않는다.
 */
import 'server-only';
import type { NextResponse } from 'next/server';
import { requireTeacher, type TeacherProfile } from '@/lib/auth';
import { requireStudentIdentity, requireStudentSession } from '@/lib/student-session';

export type Actor =
  | { kind: 'teacher'; id: string; name: string; profile: TeacherProfile }
  | { kind: 'student'; id: string; name: string; classId: string };

export const ACTOR_HEADER = 'x-gp-actor';

async function teacherActor(): Promise<{ actor: Actor } | { error: NextResponse }> {
  const auth = await requireTeacher();
  if ('error' in auth) return { error: auth.error as NextResponse };
  return { actor: { kind: 'teacher', id: auth.teacher.id, name: auth.teacher.name, profile: auth.teacher } };
}

/**
 * @param usePass 참이면 DB 대신 10분짜리 확인증으로 확인한다(lib/student-session.ts requireStudentIdentity).
 *   거짓이면 DB에서 세션을 확인한다.
 */
async function studentActor(usePass: boolean): Promise<{ actor: Actor } | { error: NextResponse }> {
  const auth = usePass ? await requireStudentIdentity() : await requireStudentSession();
  if ('error' in auth) return { error: auth.error as NextResponse };
  return { actor: { kind: 'student', id: auth.student.id, name: auth.student.name, classId: auth.student.class_id } };
}

/**
 * 별빛보드 라우트는 쓰기(카드·댓글·별점·사진)도 확인증으로 확인한다(2026-12-03 사용자 요청).
 * 학생 20명 부하 시험에서 쓰기 요청마다 세션 표를 다시 읽는 것이 Supabase 호출을 크게 늘렸다.
 * 대신 로그아웃은 그 브라우저에서 바로 막히지만(확인증 쿠키도 지운다), 세션을 DB에서 지운 경우는
 * 최대 10분 뒤에 막힌다. 모둠 프로젝트 라우트는 지금처럼 쓰기마다 DB로 확인한다.
 */
function isStarboardRoute(req: Request): boolean {
  try {
    return new URL(req.url).pathname.startsWith('/api/starboard/');
  } catch {
    return false;
  }
}

export async function requireActor(req: Request): Promise<{ actor: Actor } | { error: NextResponse }> {
  const wanted = req.headers.get(ACTOR_HEADER);
  const usePass = req.method === 'GET' || isStarboardRoute(req);
  if (wanted === 'teacher') return teacherActor();
  if (wanted === 'student') return studentActor(usePass);

  // 헤더가 없으면 있는 세션을 쓴다(화면은 항상 헤더를 보낸다).
  const teacher = await teacherActor();
  if ('actor' in teacher) return teacher;
  const student = await studentActor(usePass);
  return 'actor' in student ? student : teacher;
}

/** 작성자 쌍 컬럼 값을 만든다. 예: actorColumns(actor, 'created_by') */
export function actorColumns<P extends string>(actor: Actor, prefix: P) {
  return {
    [`${prefix}_teacher_id`]: actor.kind === 'teacher' ? actor.id : null,
    [`${prefix}_student_id`]: actor.kind === 'student' ? actor.id : null,
  } as Record<`${P}_teacher_id` | `${P}_student_id`, string | null>;
}
