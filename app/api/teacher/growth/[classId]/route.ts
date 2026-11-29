import { NextResponse } from 'next/server';
import { serverError } from '@/lib/api-error';
import { requireTeacher } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { addDays, formatWeekLabel, getWeekStart, isWeekStart } from '@/lib/growth/week';
import { loadBehaviorsForRecords, loadCategories, loadClassWeekRecords } from '@/lib/growth/server';
import { summarizeWeek } from '@/lib/growth/insights';

// 교사 "성장로그" 탭 — 한 주 동안 학급 학생 전원의 체크 여부와 점수.
// 담당 학급인지 먼저 확인한다(service role이라 RLS가 대신 막아 주지 않는다).
// 학생 화면과 달리 점수(영역 평균)를 내려보낸다 — 교사만 보는 값이다.

type Params = { params: { classId: string } };

export async function GET(req: Request, { params }: Params) {
  const auth = await requireTeacher();
  if ('error' in auth) return auth.error;

  const current = getWeekStart();
  const requested = new URL(req.url).searchParams.get('week') ?? current;
  if (!isWeekStart(requested)) return NextResponse.json({ error: '주차 형식이 올바르지 않습니다.' }, { status: 400 });
  // 아직 오지 않은 주는 볼 일이 없다(다음 주 목표를 미리 정해 둔 행만 있다).
  const weekStart = requested > current ? current : requested;

  const [classRes, studentsRes] = await Promise.all([
    supabaseAdmin.from('classes').select('id,growth_enabled').eq('id', params.classId).eq('teacher_id', auth.teacher.id).maybeSingle(),
    supabaseAdmin.from('students').select('id,name,student_number').eq('class_id', params.classId).order('student_number', { ascending: true }),
  ]);
  if (!classRes.data) return NextResponse.json({ error: '학급 접근 권한이 없습니다.' }, { status: 403 });
  if (studentsRes.error) return serverError(studentsRes.error);

  try {
    const students = studentsRes.data ?? [];
    const [records, categories, feedbackRes] = await Promise.all([
      loadClassWeekRecords(students.map((s) => s.id), [weekStart]),
      loadCategories(),
      supabaseAdmin.from('weekly_growth_feedback').select('student_id,feedback')
        .eq('class_id', params.classId).eq('week_start', weekStart),
    ]);
    if (feedbackRes.error) return serverError(feedbackRes.error);
    const feedback = new Map((feedbackRes.data ?? []).map((row) => [row.student_id, row.feedback]));
    const weekRecords = students.map((s) => records.get(s.id)?.get(weekStart) ?? null);
    const behaviors = await loadBehaviorsForRecords(params.classId, weekRecords);

    return NextResponse.json({
      enabled: classRes.data.growth_enabled === true,
      weekStart,
      weekLabel: formatWeekLabel(weekStart),
      prevWeek: addDays(weekStart, -7),
      nextWeek: weekStart < current ? addDays(weekStart, 7) : null,
      isCurrentWeek: weekStart === current,
      categories,
      behaviors,
      students: students.map((student, i) => ({
        student,
        record: weekRecords[i],
        feedback: feedback.get(student.id) ?? null,
        summary: summarizeWeek(weekRecords[i], behaviors),
      })),
    });
  } catch (error) {
    return serverError(error as { message?: string });
  }
}
