import { NextResponse } from 'next/server';
import { serverError } from '@/lib/api-error';
import { requireTeacher, requireTeacherClass } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { behaviorCreateSchema } from '@/lib/growth/validation';
import { loadCategories, loadClassBehaviorRows, toBehavior } from '@/lib/growth/server';

// 교사 학급설정 > 나의 성장 — 학급 행동 문항 목록과 추가.
// 담당 학급인지 먼저 확인한다(service role이라 RLS가 대신 막아 주지 않는다).

export async function GET(req: Request) {
  const auth = await requireTeacher();
  if ('error' in auth) return auth.error;
  const classId = new URL(req.url).searchParams.get('classId') ?? '';
  if (!classId) return NextResponse.json({ error: 'classId가 필요합니다.' }, { status: 400 });
  const forbidden = await requireTeacherClass(auth.teacher.id, classId);
  if (forbidden) return forbidden;

  try {
    const [categories, rows] = await Promise.all([loadCategories(), loadClassBehaviorRows(classId)]);
    return NextResponse.json({ categories, behaviors: rows.map((r) => ({ ...toBehavior(r), isActive: r.is_active })) });
  } catch (error) {
    return serverError(error as { message?: string });
  }
}

export async function POST(req: Request) {
  const auth = await requireTeacher();
  if ('error' in auth) return auth.error;
  const parsed = behaviorCreateSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? '입력값을 확인해 주세요.' }, { status: 400 });
  }
  const { classId, categoryId, statement, goalText } = parsed.data;
  const forbidden = await requireTeacherClass(auth.teacher.id, classId);
  if (forbidden) return forbidden;

  try {
    const rows = await loadClassBehaviorRows(classId);
    const sortOrder = Math.max(0, ...rows.filter((r) => r.category_id === categoryId).map((r) => r.sort_order)) + 1;
    const { data, error } = await supabaseAdmin
      .from('growth_behaviors')
      .insert({ class_id: classId, template_id: null, category_id: categoryId, statement, goal_text: goalText, sort_order: sortOrder, is_active: true })
      .select('id,class_id,template_id,category_id,statement,goal_text,sort_order,is_active,archived_at')
      .single();
    if (error) return serverError(error);
    return NextResponse.json({ behavior: toBehavior(data) });
  } catch (error) {
    return serverError(error as { message?: string });
  }
}
