import { NextResponse } from 'next/server';
import { z } from 'zod';
import { serverError } from '@/lib/api-error';
import { requireTeacher, requireTeacherClass } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { copyMissingTemplates, loadCategories, loadClassBehaviorRows, toBehavior } from '@/lib/growth/server';

// 교사 학급설정 > 나의 성장 — 기본값으로 되돌리기.
// 기본 문항은 원래 문장·순서로 돌리고 다시 켠다. 교사가 추가한 문항은 지운 것으로 표시한다(행은 남김).

const schema = z.object({ classId: z.string().uuid() });

type TemplateRow = { id: string; statement: string; goal_text: string; sort_order: number };

export async function POST(req: Request) {
  const auth = await requireTeacher();
  if ('error' in auth) return auth.error;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'classId가 필요합니다.' }, { status: 400 });
  const { classId } = parsed.data;
  const forbidden = await requireTeacherClass(auth.teacher.id, classId);
  if (forbidden) return forbidden;

  try {
    await copyMissingTemplates(classId);
    const { data: templates, error } = await supabaseAdmin
      .from('growth_behaviors')
      .select('id,statement,goal_text,sort_order')
      .is('class_id', null)
      .returns<TemplateRow[]>();
    if (error) return serverError(error);
    for (const t of templates ?? []) {
      const { error: upError } = await supabaseAdmin
        .from('growth_behaviors')
        .update({ statement: t.statement, goal_text: t.goal_text, sort_order: t.sort_order, is_active: true, archived_at: null })
        .eq('class_id', classId)
        .eq('template_id', t.id);
      if (upError) return serverError(upError);
    }
    const { error: archiveError } = await supabaseAdmin
      .from('growth_behaviors')
      .update({ archived_at: new Date().toISOString(), is_active: false })
      .eq('class_id', classId)
      .is('template_id', null)
      .is('archived_at', null);
    if (archiveError) return serverError(archiveError);

    const [categories, rows] = await Promise.all([loadCategories(), loadClassBehaviorRows(classId)]);
    return NextResponse.json({ categories, behaviors: rows.map((r) => ({ ...toBehavior(r), isActive: r.is_active })) });
  } catch (error) {
    return serverError(error as { message?: string });
  }
}
