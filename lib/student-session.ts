import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { randomToken, sha256 } from '@/lib/utils';

const COOKIE_KEY = 'maum_student_session';
const EXPIRE_DAYS = 14;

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
      /** 이번 주 나의 성장 학급 스위치(기본 꺼짐). lib/growth/server.ts의 requireGrowthStudent가 본다. */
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
