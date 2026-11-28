import { NextResponse } from 'next/server';
import { serverError } from '@/lib/api-error';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { formatWeekLabel, getWeekStart } from '@/lib/growth/week';
import { requireGrowthStudent } from '@/lib/growth/server';

// 학생 나의 성장 기록 목록 — 내 주차들(이번 주까지, 최근 순). 그래프 없음(1단계).

export async function GET() {
  const auth = await requireGrowthStudent();
  if ('error' in auth) return auth.error;

  const { data, error } = await supabaseAdmin
    .from('weekly_growth')
    .select('id,week_start,status,weekly_goals(id)')
    .eq('student_id', auth.student.id)
    .order('week_start', { ascending: false });
  if (error) return serverError(error);

  const current = getWeekStart();
  return NextResponse.json({
    weeks: (data ?? [])
      // 다음 주 목표를 미리 정해 둔 행은 아직 오지 않은 주라 목록에서 뺀다.
      .filter((row) => row.week_start <= current)
      .map((row) => ({
        weekStart: row.week_start,
        label: formatWeekLabel(row.week_start),
        status: row.status,
        goalCount: (row.weekly_goals as unknown[] | null)?.length ?? 0,
      })),
  });
}
