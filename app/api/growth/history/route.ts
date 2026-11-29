import { NextResponse } from 'next/server';
import { serverError } from '@/lib/api-error';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { formatWeekLabel, getWeekStart } from '@/lib/growth/week';
import { requireGrowthStudent } from '@/lib/growth/server';

// 학생 성장로그 기록 목록 — 내 주차들(이번 주까지, 최근 순). 그래프 없음(1단계).

export async function GET() {
  const auth = await requireGrowthStudent();
  if ('error' in auth) return auth.error;

  const current = getWeekStart();
  const [records, feedback] = await Promise.all([
    supabaseAdmin.from('weekly_growth').select('week_start,status,weekly_goals(id)').eq('student_id', auth.student.id),
    supabaseAdmin.from('weekly_growth_feedback').select('week_start')
      .eq('student_id', auth.student.id).eq('class_id', auth.student.class_id),
  ]);
  if (records.error) return serverError(records.error);
  if (feedback.error) return serverError(feedback.error);

  const byWeek = new Map((records.data ?? []).map((row) => [row.week_start, row]));
  const feedbackWeeks = new Set((feedback.data ?? []).map((row) => row.week_start));
  const weeks = [...new Set([...byWeek.keys(), ...feedbackWeeks])]
    .filter((weekStart) => weekStart <= current)
    .sort((a, b) => b.localeCompare(a))
    .map((weekStart) => {
      const record = byWeek.get(weekStart);
      return {
        weekStart,
        label: formatWeekLabel(weekStart),
        status: record?.status ?? 'none',
        goalCount: record?.weekly_goals?.length ?? 0,
        hasFeedback: feedbackWeeks.has(weekStart),
      };
    });
  return NextResponse.json({ weeks });
}
