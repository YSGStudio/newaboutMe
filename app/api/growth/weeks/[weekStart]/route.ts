import { NextResponse } from 'next/server';
import { serverError } from '@/lib/api-error';
import { addDays, formatWeekLabel, isWeekEditable, isWeekStart } from '@/lib/growth/week';
import { loadBehaviorsForRecords, loadCategories, loadStudentFeedback, loadWeekRecords, requireGrowthStudent } from '@/lib/growth/server';

// 학생 한 주 기록 — 성찰 흐름과 기록 상세가 함께 쓴다.
// nextWeekGoals: 성찰 4단계가 이미 정해 둔 다음 주 목표를 보여 주고, 바꿀지 물어보는 데 쓴다(R26).

type Params = { params: { weekStart: string } };

export async function GET(_: Request, { params }: Params) {
  const auth = await requireGrowthStudent();
  if ('error' in auth) return auth.error;
  if (!isWeekStart(params.weekStart)) return NextResponse.json({ error: '주차를 찾을 수 없어요.' }, { status: 400 });

  try {
    const nextWeekStart = addDays(params.weekStart, 7);
    const [records, categories, feedback] = await Promise.all([
      loadWeekRecords(auth.student.id, [params.weekStart, nextWeekStart]),
      loadCategories(),
      loadStudentFeedback(auth.student, [params.weekStart]),
    ]);
    const record = records.get(params.weekStart) ?? null;
    const behaviors = await loadBehaviorsForRecords(auth.student.class_id, [record]);

    return NextResponse.json({
      weekStart: params.weekStart,
      weekLabel: formatWeekLabel(params.weekStart),
      nextWeekLabel: formatWeekLabel(nextWeekStart),
      editable: isWeekEditable(params.weekStart, record?.status ?? null),
      categories,
      behaviors,
      record,
      feedback: feedback.get(params.weekStart) ?? null,
      nextWeekGoals: records.get(nextWeekStart)?.goals ?? [],
    });
  } catch (error) {
    return serverError(error as { message?: string });
  }
}
