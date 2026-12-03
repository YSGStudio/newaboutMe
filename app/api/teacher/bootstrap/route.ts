import { NextResponse } from 'next/server';
import { serverError } from '@/lib/api-error';
import { createSupabaseServer } from '@/lib/supabase/server';
import { TeacherProfile, TeacherRole } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { monthlyAiLimit, seoulMonthStartIso } from '@/lib/ai/usage';

/**
 * 교사 첫 화면 부트스트랩 (교사 전용).
 *
 * 교사 정보와 학급 목록으로 첫 화면을 연다. 학급 대시보드는 별도 API에서 집계한다.
 *
 * classId를 주면 그 학급으로 연다(학급을 바꾼 뒤 새로고침한 경우).
 * 담당 학급이 아니면 조용히 첫 학급으로 되돌린다 — 첫 화면을 오류로 막을 이유가 없다.
 */
export async function GET(req: Request) {
  // requireTeacher()를 쓰지 않고 직접 편다.
  // 그 헬퍼는 인증 뒤에 teacher_profiles를 순차로 읽는데,
  // teacher_profiles.id는 곧 auth 사용자 id라 프로필·학급·사용량을 한 배치로 던질 수 있다.
  // 왕복 한 번을 아끼려는 것이고, 확인하는 내용은 헬퍼와 같다.
  // 인증도 헬퍼와 같이 getClaims()로 이 서버 안에서 JWT를 검증한다 — getUser()의 Auth 서버 왕복을 없앤다.
  // (만료 전 토큰은 다른 곳에서 로그아웃해도 통과하는 대가와 그 이유는 lib/auth.ts requireTeacher 주석 참고.)
  const supabase = await createSupabaseServer();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = typeof claimsData?.claims?.sub === 'string' ? claimsData.claims.sub : null;
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const user = { id: userId };

  const requestedClassId = new URL(req.url).searchParams.get('classId');

  const [profileRes, classesRes, usageCountRes] = await Promise.all([
    supabaseAdmin
      .from('teacher_profiles')
      .select('id,name,role,paid_until')
      .eq('id', user.id)
      .maybeSingle(),
    supabaseAdmin
      .from('classes')
      .select('id,class_name,grade,section,class_code,letters_enabled,created_at')
      .eq('teacher_id', user.id)
      .order('created_at', { ascending: false }),
    supabaseAdmin
      .from('ai_usage_logs')
      .select('id', { count: 'exact', head: true })
      .eq('teacher_id', user.id)
      .gte('created_at', seoulMonthStartIso()),
  ]);

  if (!profileRes.data) {
    return NextResponse.json({ error: 'Teacher profile not found' }, { status: 403 });
  }
  if (classesRes.error) {
    return serverError(classesRes.error);
  }

  const teacher: TeacherProfile = {
    id: profileRes.data.id,
    name: profileRes.data.name,
    role: (profileRes.data.role ?? 'general') as TeacherRole,
    paidUntil: profileRes.data.paid_until ?? null,
  };

  // 한도는 등급에 따라 갈리므로 프로필을 받은 뒤에 계산한다(설정값은 캐시된다).
  const limit = await monthlyAiLimit(teacher);
  const used = usageCountRes.count ?? 0;
  const usage = { used, limit, remaining: limit === null ? null : Math.max(0, limit - used) };

  const classes = classesRes.data ?? [];
  const selected = classes.find((row) => row.id === requestedClassId) ?? classes[0] ?? null;

  return NextResponse.json({
    teacher: {
      name: teacher.name,
      role: teacher.role,
      paidUntil: teacher.paidUntil,
    },
    classes,
    selectedClassId: selected?.id ?? null,
    usage,
  });
}
