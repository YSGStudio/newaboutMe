import { NextResponse } from 'next/server';
import { GROWTH_GOALS_ENABLED } from '@/lib/features';
import { serverError } from '@/lib/api-error';
import { addDays, formatWeekLabel, getWeekStart, isWeekEditable } from '@/lib/growth/week';
import { loadBehaviorsForRecords, loadCategories, loadWeekRecords, requireGrowthStudent } from '@/lib/growth/server';

// 학생 나의 성장 첫 화면 — 이번 주·지난주 기록과 학급 문항.
// 세션의 학생 id로만 읽는다. 점수·평균은 내려보내지 않는다(PRD R29).

export async function GET() {
  const auth = await requireGrowthStudent();
  if ('error' in auth) return auth.error;

  try {
    const weekStart = getWeekStart();
    const lastWeekStart = addDays(weekStart, -7);
    const [records, categories] = await Promise.all([
      loadWeekRecords(auth.student.id, [weekStart, lastWeekStart]),
      loadCategories(),
    ]);
    const current = records.get(weekStart) ?? null;
    const lastWeek = records.get(lastWeekStart) ?? null;
    const behaviors = await loadBehaviorsForRecords(auth.student.class_id, [current, lastWeek]);

    return NextResponse.json({
      weekStart,
      weekLabel: formatWeekLabel(weekStart),
      lastWeekStart,
      lastWeekLabel: formatWeekLabel(lastWeekStart),
      categories,
      behaviors,
      current,
      lastWeek,
      // 목표를 쓰지 않으면 지난주에 성찰을 시작만 해 둔 경우에도 마저 할 수 있다.
      lastWeekEditable: lastWeek
        ? isWeekEditable(lastWeekStart, lastWeek.status) && (GROWTH_GOALS_ENABLED ? lastWeek.goals.length > 0 : true)
        : false,
    });
  } catch (error) {
    return serverError(error as { message?: string });
  }
}
