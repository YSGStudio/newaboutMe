import { NextResponse } from 'next/server';
import { serverError } from '@/lib/api-error';
import { saveGoalsSchema } from '@/lib/growth/validation';
import { findWeekRow, getOrCreateWeekRow, loadWeekRecord, replaceGoals, requireGrowthStudent } from '@/lib/growth/server';
import { badWeek, foreignBehavior, lockedWeek } from '@/lib/growth/route-guards';

// 이번 주 목표 저장(R10·R12·R16). 1~3개, 직접 쓴 목표는 1~50자.
// 목표 id가 그 주 목표와 맞으면 그대로 두어 돌아보기 응답이 지워지지 않게 한다.

type Params = { params: { weekStart: string } };

export async function PUT(req: Request, { params }: Params) {
  const auth = await requireGrowthStudent();
  if ('error' in auth) return auth.error;
  const invalid = badWeek(params.weekStart);
  if (invalid) return invalid;

  const parsed = saveGoalsSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? '목표를 다시 확인해 주세요.' }, { status: 400 });
  }

  try {
    const existing = await findWeekRow(auth.student.id, params.weekStart);
    const locked = lockedWeek(params.weekStart, existing?.status ?? null);
    if (locked) return locked;
    const foreign = await foreignBehavior(auth.student.class_id, parsed.data.goals.map((g) => g.behaviorId));
    if (foreign) return foreign;

    const row = existing ?? (await getOrCreateWeekRow(auth.student, params.weekStart));
    await replaceGoals(row.id, parsed.data.goals);
    return NextResponse.json({ record: await loadWeekRecord(auth.student.id, params.weekStart) });
  } catch (error) {
    return serverError(error as { message?: string });
  }
}
