import { NextResponse } from 'next/server';
import { serverError } from '@/lib/api-error';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { addDays } from '@/lib/growth/week';
import { goalKey } from '@/lib/growth/recommend';
import { completeSchema } from '@/lib/growth/validation';
import { NEXT_GOALS_EXIST } from '@/lib/growth/types';
import { GROWTH_GOALS_ENABLED } from '@/lib/features';
import { findWeekRow, getOrCreateWeekRow, loadWeekRecord, loadWeekRecords, replaceGoals, requireGrowthStudent } from '@/lib/growth/server';
import { badWeek, foreignBehavior, lockedWeek } from '@/lib/growth/route-guards';

// 성찰 4단계 저장 + 완료(R26·R27).
// 고른 목표를 다음 주 weekly_goals로 넣고(source = carried_from_reflection), 이 주를 completed로 바꾼다.
// 다음 주 목표가 이미 있고 내용이 다르면, replace: true로 다시 보내기 전까지 409로 멈춘다(학생에게 바꿀지 묻는다).

type Params = { params: { weekStart: string } };

export async function POST(req: Request, { params }: Params) {
  const auth = await requireGrowthStudent();
  if ('error' in auth) return auth.error;
  const invalid = badWeek(params.weekStart);
  if (invalid) return invalid;

  const parsed = completeSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? '목표를 다시 확인해 주세요.' }, { status: 400 });
  }

  try {
    const existing = await findWeekRow(auth.student.id, params.weekStart);
    if (!existing && GROWTH_GOALS_ENABLED) return NextResponse.json({ error: '먼저 이번 주 목표를 정해 주세요.' }, { status: 404 });
    const locked = lockedWeek(params.weekStart, existing?.status ?? null);
    if (locked) return locked;
    const row = existing ?? (await getOrCreateWeekRow(auth.student, params.weekStart));

    // 주간 목표를 쓰지 않으면 다음 주 목표 연결 없이 완료만 한다(lib/features.ts GROWTH_GOALS_ENABLED).
    const nextGoals = GROWTH_GOALS_ENABLED ? parsed.data.nextGoals : undefined;
    if (GROWTH_GOALS_ENABLED && !nextGoals) {
      return NextResponse.json({ error: '다음 주 목표를 1개 이상 정해 주세요.' }, { status: 400 });
    }
    if (nextGoals) {
      const foreign = await foreignBehavior(auth.student.class_id, nextGoals.map((g) => g.behaviorId));
      if (foreign) return foreign;

      const nextWeekStart = addDays(params.weekStart, 7);
      const nextRecord = (await loadWeekRecords(auth.student.id, [nextWeekStart])).get(nextWeekStart) ?? null;
      const existingGoals = nextRecord?.goals ?? [];
      const same =
        existingGoals.length === nextGoals.length && existingGoals.every((g, i) => goalKey(g) === goalKey(nextGoals[i]));

      if (existingGoals.length > 0 && !same && !parsed.data.replace) {
        return NextResponse.json(
          { error: '다음 주 목표가 이미 있어요. 바꿀까요?', code: NEXT_GOALS_EXIST, goals: existingGoals },
          { status: 409 },
        );
      }

      if (!same) {
        const nextRow = await getOrCreateWeekRow(auth.student, nextWeekStart);
        await replaceGoals(
          nextRow.id,
          // 이미 있던 목표와 같은 목표는 id를 이어 받아 그대로 둔다 — 월요일에 지난주 성찰을 끝낼 때(R28)
          // "다음 주"가 곧 이번 주라서, 새로 넣으면 그 목표의 돌아보기 응답까지 지워진다.
          nextGoals.map((g) => {
            const kept = existingGoals.find((e) => goalKey(e) === goalKey(g));
            return kept
              ? { id: kept.id, behaviorId: kept.behaviorId, goalText: kept.goalText, source: kept.source }
              : { behaviorId: g.behaviorId, goalText: g.goalText, source: 'carried_from_reflection' as const };
          }),
        );
      }
    }

    const { error } = await supabaseAdmin
      .from('weekly_growth')
      .update({ status: 'completed', current_step: 4, completed_at: row.completed_at ?? new Date().toISOString() })
      .eq('id', row.id)
      .eq('student_id', auth.student.id);
    if (error) return serverError(error);

    return NextResponse.json({ record: await loadWeekRecord(auth.student.id, params.weekStart) });
  } catch (error) {
    return serverError(error as { message?: string });
  }
}
