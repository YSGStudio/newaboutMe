import { NextResponse } from 'next/server';
import { serverError } from '@/lib/api-error';
import { requireTeacher, requireTeacherClass } from '@/lib/auth';
import { notifyClass } from '@/lib/class-signal';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { z } from 'zod';

const schema = z.object({
  classId: z.string().uuid(),
  titles: z.array(z.object({
    tier: z.number().int().min(1).max(5),
    name: z.string().min(1).max(30),
    threshold: z.number().int().min(0),
  })).length(5),
});

export async function PUT(req: Request) {
  const auth = await requireTeacher();
  if ('error' in auth) return auth.error;

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const { classId, titles } = parsed.data;

  const forbidden = await requireTeacherClass(auth.teacher.id, classId);
  if (forbidden) return forbidden;

  const rows = titles.map((t) => ({
    class_id: classId,
    tier: t.tier,
    name: t.name,
    threshold: t.threshold,
  }));

  await supabaseAdmin.from('class_title_settings').delete().eq('class_id', classId);
  const { error } = await supabaseAdmin.from('class_title_settings').insert(rows);

  if (error) return serverError(error);
  // 별빛 단계도 학생 화면에서는 뱃지 정보와 함께 읽는다(/api/badges/me).
  await notifyClass(classId, 'badges');
  return NextResponse.json({ ok: true });
}
