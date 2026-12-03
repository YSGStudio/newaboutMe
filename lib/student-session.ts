import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createHmac, timingSafeEqual } from 'crypto';
import { serverEnv } from '@/lib/env.server';
import { randomToken, sha256 } from '@/lib/utils';

const COOKIE_KEY = 'maum_student_session';
const EXPIRE_DAYS = 14;
/** 읽기 요청용 확인증 쿠키. 아래 requireStudentIdentity 참고. */
const PASS_COOKIE_KEY = 'maum_student_pass';
/** 확인증 유효 시간. 교사가 세션을 지워도 읽기 요청은 이 시간까지 통과할 수 있다(2026-12-03 사용자 결정). */
const PASS_TTL_MS = 10 * 60 * 1000;

export async function createStudentSession(studentId: string) {
  const token = randomToken();
  const tokenHash = sha256(token);
  const expires = new Date();
  expires.setDate(expires.getDate() + EXPIRE_DAYS);

  const { error } = await supabaseAdmin.from('student_sessions').insert({
    student_id: studentId,
    token_hash: tokenHash,
    expires_at: expires.toISOString()
  });

  if (error) throw error;

  const cookieStore = await cookies();
  cookieStore.set(COOKIE_KEY, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires
  });
}

export async function clearStudentSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_KEY)?.value;
  if (token) {
    await supabaseAdmin.from('student_sessions').delete().eq('token_hash', sha256(token));
  }
  cookieStore.delete(COOKIE_KEY);
  cookieStore.delete(PASS_COOKIE_KEY);
}

export async function requireStudentSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_KEY)?.value;

  if (!token) {
    return { error: NextResponse.json({ error: 'Student session required' }, { status: 401 }) };
  }

  const tokenHash = sha256(token);

  // 세션 → 학생 → 학급을 한 번의 조회로 가져온다.
  // 모든 학생 API가 이 함수를 먼저 거치므로, 예전처럼 세 번 차례로 물어보면
  // 요청마다 DB 왕복 두 번이 그대로 지연으로 쌓인다.
  const { data: session, error } = await supabaseAdmin
    .from('student_sessions')
    .select(
      'id,expires_at,students(id,name,student_number,class_id,classes(id,class_name,class_code,letters_enabled,growth_enabled,teacher_id))'
    )
    .eq('token_hash', tokenHash)
    .maybeSingle<SessionJoinRow>();

  if (error || !session) {
    return { error: NextResponse.json({ error: 'Invalid session' }, { status: 401 }) };
  }

  if (new Date(session.expires_at).getTime() < Date.now()) {
    await supabaseAdmin.from('student_sessions').delete().eq('id', session.id);
    cookieStore.delete(COOKIE_KEY);
    return { error: NextResponse.json({ error: 'Session expired' }, { status: 401 }) };
  }

  const joined = session.students;
  if (!joined) {
    return { error: NextResponse.json({ error: 'Student not found' }, { status: 401 }) };
  }

  const { classes: classRow, ...student } = joined;
  if (!classRow) {
    return { error: NextResponse.json({ error: 'Class not found' }, { status: 401 }) };
  }

  return {
    student: {
      ...student,
      classes: classRow
    }
  };
}

/** requireStudentSession의 한 번짜리 조회 결과 모양. */
type SessionJoinRow = {
  id: string;
  expires_at: string;
  students: {
    id: string;
    name: string;
    student_number: number;
    class_id: string;
    classes: {
      id: string;
      class_name: string;
      class_code: string;
      letters_enabled: boolean | null;
      /** 이번 주 성장로그 학급 스위치(기본 꺼짐). lib/growth/server.ts의 requireGrowthStudent가 본다. */
      growth_enabled: boolean | null;
      teacher_id: string;
    } | null;
  } | null;
};

/**
 * 학급의 별빛메일이 꺼져 있으면 403 응답을 반환한다.
 *
 * 교사가 별빛메일 설정을 끄면 학생 화면은 다음 갱신 때 탭을 닫지만, 그 사이에
 * 열려 있던 편지 쓰기 창에서 보내기를 누를 수 있다. 화면을 감추는 것만으로는
 * 라우트가 막히지 않으므로 학생용 편지 라우트에서 이 함수로 한 번 더 확인한다.
 */
export function denyLettersDisabled(student: { classes: { letters_enabled: boolean | null } }): NextResponse | null {
  if (student.classes.letters_enabled !== false) return null;
  return NextResponse.json({ error: '선생님이 별빛메일을 잠시 꺼 두었어요.' }, { status: 403 });
}

/* ── 읽기 요청용 학생 확인증 ── */

/** 확인증에 담는 최소 신원(학급 설정 같은 바뀌는 값은 담지 않는다) */
export type StudentIdentity = { id: string; name: string; class_id: string };

type PassBody = { t: string; s: string; n: string; c: string; e: number };

function passSign(body: string, secret: string): string {
  return createHmac('sha256', `student-pass:${secret}`).update(body).digest('base64url');
}

/** 확인증을 만든다(테스트를 위해 비밀값·시각을 인자로 받는다). */
export function makeStudentPass(student: StudentIdentity, tokenHash: string, now: number, secret = serverEnv.supabaseServiceRoleKey): string {
  const body: PassBody = { t: tokenHash.slice(0, 32), s: student.id, n: student.name, c: student.class_id, e: now + PASS_TTL_MS };
  const encoded = Buffer.from(JSON.stringify(body)).toString('base64url');
  return `${encoded}.${passSign(encoded, secret)}`;
}

/** 확인증을 읽는다. 서명·만료·지금 세션 쿠키와의 짝이 모두 맞을 때만 신원을 돌려준다. */
export function readStudentPass(pass: string | undefined, tokenHash: string, now = Date.now(), secret = serverEnv.supabaseServiceRoleKey): StudentIdentity | null {
  if (!pass) return null;
  const dot = pass.indexOf('.');
  if (dot < 1) return null;
  const body = pass.slice(0, dot);
  const sig = Buffer.from(pass.slice(dot + 1));
  const expected = Buffer.from(passSign(body, secret));
  if (sig.length !== expected.length || !timingSafeEqual(sig, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as PassBody;
    // 다른 세션(로그아웃 후 다른 학생으로 로그인 등)의 확인증은 쓰지 않는다
    if (p.t !== tokenHash.slice(0, 32) || !(p.e > now)) return null;
    return { id: p.s, name: p.n, class_id: p.c };
  } catch {
    return null;
  }
}

/**
 * 읽기 요청용 학생 확인(2026-12-03).
 *
 * 모든 학생 요청이 student_sessions를 읽어 수업 중 DB 조회의 가장 큰 몫이 됐다. 그래서 DB로 한 번 확인한 뒤
 * 서버가 서명한 10분짜리 확인증 쿠키를 주고, 그 안에는 DB 없이 서명만 검사한다.
 * - 세션 쿠키 해시와 짝을 지어, 로그아웃하거나 다른 학생으로 로그인하면 바로 무효가 된다.
 * - 교사가 세션을 지우거나 학생을 지운 것은 최대 10분 늦게 반영된다(읽기만). 쓰기 요청은 쓰지 말 것 —
 *   쓰기는 늘 requireStudentSession으로 DB에서 확인한다.
 * - 학급 설정(별빛메일·성장로그 스위치 등)은 담지 않는다. 그런 값이 필요한 라우트는 requireStudentSession을 쓴다.
 */
export async function requireStudentIdentity(): Promise<{ student: StudentIdentity } | { error: NextResponse }> {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_KEY)?.value;
  if (!token) {
    return { error: NextResponse.json({ error: 'Student session required' }, { status: 401 }) };
  }
  const tokenHash = sha256(token);
  const cached = readStudentPass(cookieStore.get(PASS_COOKIE_KEY)?.value, tokenHash);
  if (cached) return { student: cached };

  const auth = await requireStudentSession();
  if ('error' in auth) return auth;
  const student: StudentIdentity = { id: auth.student.id, name: auth.student.name, class_id: auth.student.class_id };
  try {
    cookieStore.set(PASS_COOKIE_KEY, makeStudentPass(student, tokenHash, Date.now()), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api',
      maxAge: PASS_TTL_MS / 1000,
    });
  } catch {
    // 쿠키를 쓸 수 없는 문맥이면 다음 요청에서 다시 DB로 확인한다
  }
  return { student };
}
