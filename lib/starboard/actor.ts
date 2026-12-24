import 'server-only';
import type { NextResponse } from 'next/server';
import { requireTeacher, type TeacherProfile } from '@/lib/auth';
import { requireStudentIdentity } from '@/lib/student-session';
import { STARBOARD_ACTOR_HEADER } from './actor-header';
import { STARBOARD_STUDENT_ENABLED, STARBOARD_TEACHER_READ_ONLY } from '@/lib/features';
import { isSupabaseBusy } from '@/lib/supabase/health';
import { forbiddenResponse, jsonError } from './http';

export type Actor =
  | { kind: 'teacher'; id: string; name: string; profile: TeacherProfile }
  | { kind: 'student'; id: string; name: string; classId: string };

async function teacherActor(): Promise<{ actor: Actor } | { error: NextResponse }> {
  const auth = await requireTeacher();
  if ('error' in auth) return { error: auth.error as NextResponse };
  return { actor: { kind: 'teacher', id: auth.teacher.id, name: auth.teacher.name, profile: auth.teacher } };
}

async function studentActor(): Promise<{ actor: Actor } | { error: NextResponse }> {
  const auth = await requireStudentIdentity();
  if ('error' in auth) return { error: auth.error as NextResponse };
  return { actor: { kind: 'student', id: auth.student.id, name: auth.student.name, classId: auth.student.class_id } };
}

/** 쓰기처럼 POST로 부르지만 실제로는 읽기만 하는 라우트(본문이 길어 POST를 쓴다) */
const READ_ONLY_POSTS = [/\/projects\/[^/]+\/counts$/, /\/boards\/[^/]+\/signed-urls$/];

const STUDENT_OFF_MESSAGE = '별빛보드는 지금 쉬고 있어요.';
const STUDENT_BUSY_MESSAGE = '별빛보드가 잠깐 쉬고 있어요. 1분 뒤에 다시 해 볼까요?';
const TEACHER_READ_ONLY_MESSAGE = '별빛보드는 현재 읽기 전용입니다.';

/** 이 요청이 데이터를 바꾸는 요청인지(GET·HEAD와 읽기용 POST가 아니면 쓰기로 본다) */
export function isStarboardWrite(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') return false;
  const path = new URL(req.url).pathname;
  return !(method === 'POST' && READ_ONLY_POSTS.some((re) => re.test(path)));
}

/**
 * 별빛보드 출입 판단. 기능 플래그(lib/features.ts)로 막으면 403, DB가 밀려 학생을 잠깐 쉬게 하면 503
 * (lib/supabase/health.ts), 통과면 null을 돌려준다.
 * requireActor가 부르고, requireActor를 거치지 않는 라우트(학급 프로젝트 목록·학생 프로젝트 목록)도 직접 부른다.
 */
export function starboardGate(req: Request, kind: Actor['kind']): NextResponse | null {
  if (kind === 'student' && !STARBOARD_STUDENT_ENABLED) return forbiddenResponse(STUDENT_OFF_MESSAGE);
  if (kind === 'student' && isSupabaseBusy()) return jsonError(STUDENT_BUSY_MESSAGE, 503);
  if (kind === 'teacher' && STARBOARD_TEACHER_READ_ONLY && isStarboardWrite(req)) return forbiddenResponse(TEACHER_READ_ONLY_MESSAGE);
  return null;
}

function gated(req: Request, result: { actor: Actor } | { error: NextResponse }): { actor: Actor } | { error: NextResponse } {
  if ('error' in result) return result;
  const denied = starboardGate(req, result.actor.kind);
  return denied ? { error: denied } : result;
}

export async function requireActor(req: Request): Promise<{ actor: Actor } | { error: NextResponse }> {
  // 막을 학생 요청이면 세션을 확인하기(DB) 전에 돌려보낸다.
  if (wantedActor(req) === 'student') {
    const denied = starboardGate(req, 'student');
    if (denied) return { error: denied };
  }
  return gated(req, await resolveActor(req));
}

/** 화면이 헤더로 알린 행위자. 이전에 열린 별빛보드 화면은 기존 헤더를 보낼 수 있다. */
const wantedActor = (req: Request) => req.headers.get(STARBOARD_ACTOR_HEADER) ?? req.headers.get('x-gp-actor');

async function resolveActor(req: Request): Promise<{ actor: Actor } | { error: NextResponse }> {
  const wanted = wantedActor(req);
  if (wanted === 'teacher') return teacherActor();
  if (wanted === 'student') return studentActor();

  // 헤더가 없으면 있는 세션을 쓴다(화면은 항상 헤더를 보낸다).
  const teacher = await teacherActor();
  if ('actor' in teacher) return teacher;
  const student = await studentActor();
  return 'actor' in student ? student : teacher;
}
