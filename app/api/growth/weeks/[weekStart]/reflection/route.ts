import { NextResponse } from 'next/server';
import { serverError } from '@/lib/api-error';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { saveReflectionSchema } from '@/lib/growth/validation';
import { findWeekRow, getOrCreateWeekRow, requireGrowthStudent } from '@/lib/growth/server';
import { GROWTH_GOALS_ENABLED } from '@/lib/features';
import { badWeek, foreignBehavior, lockedWeek } from '@/lib/growth/route-guards';

// 성찰 임시 저장(R25) — 바뀐 칸만 받는다. 화면이 "다음"을 누르거나 2초 멈추면 부른다.
// 첫 저장에서 status가 goals_set → reflecting이 된다. 완료(completed)된 주는 상태를 되돌리지 않는다(R27).

type Params = { params: { weekStart: string } };

export async function PUT(req: Request, { params }: Params) {
  const auth = await requireGrowthStudent();
  if ('error' in auth) return auth.error;
  const invalid = badWeek(params.weekStart);
  if (invalid) return invalid;

  const parsed = saveReflectionSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? '입력한 내용을 다시 확인해 주세요.' }, { status: 400 });
  }
  const { step, responses, selfChecks, reflection } = parsed.data;

  try {
    const existing = await findWeekRow(auth.student.id, params.weekStart);
    // 주간 목표를 쓸 때는 목표를 정해야 그 주 행이 생긴다. 쓰지 않으면 첫 성찰 저장에서 만든다.
    if (!existing && GROWTH_GOALS_ENABLED) return NextResponse.json({ error: '먼저 이번 주 목표를 정해 주세요.' }, { status: 404 });
    const locked = lockedWeek(params.weekStart, existing?.status ?? null);
    if (locked) return locked;
    const row = existing ?? (await getOrCreateWeekRow(auth.student, params.weekStart));

    if (responses && Object.keys(responses).length > 0) {
      const foreign = await foreignBehavior(auth.student.class_id, Object.keys(responses));
      if (foreign) return foreign;
      const entries = Object.entries(responses);
      const toSave = entries.filter(([, v]) => v !== null).map(([behaviorId, response]) => ({
        weekly_growth_id: row.id,
        behavior_id: behaviorId,
        response,
        updated_at: new Date().toISOString(),
      }));
      const toClear = entries.filter(([, v]) => v === null).map(([behaviorId]) => behaviorId);
      if (toSave.length > 0) {
        const { error } = await supabaseAdmin
          .from('weekly_behavior_responses')
          .upsert(toSave, { onConflict: 'weekly_growth_id,behavior_id' });
        if (error) return serverError(error);
      }
      if (toClear.length > 0) {
        const { error } = await supabaseAdmin
          .from('weekly_behavior_responses')
          .delete()
          .eq('weekly_growth_id', row.id)
          .in('behavior_id', toClear);
        if (error) return serverError(error);
      }
    }

    if (selfChecks && Object.keys(selfChecks).length > 0) {
      const { data: goals, error } = await supabaseAdmin.from('weekly_goals').select('id').eq('weekly_growth_id', row.id);
      if (error) return serverError(error);
      const mine = new Set((goals ?? []).map((g) => g.id as string));
      if (!Object.keys(selfChecks).every((id) => mine.has(id))) {
        return NextResponse.json({ error: '이번 주 목표가 아니에요.' }, { status: 400 });
      }
      for (const [goalId, value] of Object.entries(selfChecks)) {
        const { error: upError } = await supabaseAdmin
          .from('weekly_goals')
          .update({ self_check: value })
          .eq('id', goalId)
          .eq('weekly_growth_id', row.id);
        if (upError) return serverError(upError);
      }
    }

    if (reflection && Object.keys(reflection).length > 0) {
      const values: Record<string, string> = {};
      if (reflection.best !== undefined) values.best_action = reflection.best;
      if (reflection.improve !== undefined) values.improve_action = reflection.improve;
      if (reflection.next !== undefined) values.next_action = reflection.next;
      const { error } = await supabaseAdmin
        .from('weekly_reflections')
        .upsert([{ weekly_growth_id: row.id, ...values, updated_at: new Date().toISOString() }], { onConflict: 'weekly_growth_id' });
      if (error) return serverError(error);
    }

    const patch: { status?: string; current_step?: number } = {};
    if (row.status === 'goals_set') patch.status = 'reflecting';
    if (step) patch.current_step = step;
    if (Object.keys(patch).length > 0) {
      const { error } = await supabaseAdmin.from('weekly_growth').update(patch).eq('id', row.id).eq('student_id', auth.student.id);
      if (error) return serverError(error);
    }

    return NextResponse.json({
      ok: true,
      status: patch.status ?? row.status,
      currentStep: patch.current_step ?? row.current_step,
      savedAt: new Date().toISOString(),
    });
  } catch (error) {
    return serverError(error as { message?: string });
  }
}
