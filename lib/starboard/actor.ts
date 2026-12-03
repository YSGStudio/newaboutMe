import 'server-only';
import type { NextResponse } from 'next/server';
import { requireTeacher, type TeacherProfile } from '@/lib/auth';
import { requireStudentIdentity } from '@/lib/student-session';
import { STARBOARD_ACTOR_HEADER } from './actor-header';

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

export async function requireActor(req: Request): Promise<{ actor: Actor } | { error: NextResponse }> {
  // 이전에 열린 별빛보드 화면은 기존 헤더를 보낼 수 있다.
  const wanted = req.headers.get(STARBOARD_ACTOR_HEADER) ?? req.headers.get('x-gp-actor');
  if (wanted === 'teacher') return teacherActor();
  if (wanted === 'student') return studentActor();

  // 헤더가 없으면 있는 세션을 쓴다(화면은 항상 헤더를 보낸다).
  const teacher = await teacherActor();
  if ('actor' in teacher) return teacher;
  const student = await studentActor();
  return 'actor' in student ? student : teacher;
}
