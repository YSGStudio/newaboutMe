import { NextResponse } from 'next/server';
import { serverError } from '@/lib/api-error';
import { requireTeacher, requireTeacherClass } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { behaviorPatchSchema } from '@/lib/growth/validation';
import { toBehavior } from '@/lib/growth/server';

// 교사 학급설정 > 나의 성장 — 문항 하나 고치기·켜고 끄기·지우기.
// 문항 → 학급 → 담당 교사로 거슬러 확인한다. 기본 틀(class_id NULL)은 어떤 교사도 고칠 수 없다.
// 지우기는 행을 남기고 archived_at만 채운다 — 지난 기록의 응답이 이 문항을 가리킨다.

type Params = { params: { id: string } };

const COLUMNS = 'id,class_id,template_id,category_id,statement,goal_text,sort_order,is_active,archived_at';

async function requireOwnedBehavior(id: string) {
  const auth = await requireTeacher();
  if ('error' in auth) return { error: auth.error };
  const { data: row, error } = await supabaseAdmin.from('growth_behaviors').select(COLUMNS).eq('id', id).maybeSingle();
  if (error) return { error: serverError(error) };
  if (!row || !row.class_id || row.archived_at) {
    return { error: NextResponse.json({ error: '문항을 찾을 수 없습니다.' }, { status: 404 }) };
  }
  const forbidden = await requireTeacherClass(auth.teacher.id, row.class_id);
  if (forbidden) return { error: forbidden };
  return { row };
}

export async function PATCH(req: Request, { params }: Params) {
  const access = await requireOwnedBehavior(params.id);
  if ('error' in access) return access.error;
  const parsed = behaviorPatchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? '입력값을 확인해 주세요.' }, { status: 400 });
  }
  const patch: Record<string, unknown> = {};
  if (parsed.data.statement !== undefined) patch.statement = parsed.data.statement;
  if (parsed.data.goalText !== undefined) patch.goal_text = parsed.data.goalText;
  if (parsed.data.isActive !== undefined) patch.is_active = parsed.data.isActive;

  const { data, error } = await supabaseAdmin.from('growth_behaviors').update(patch).eq('id', params.id).select(COLUMNS).single();
  if (error) return serverError(error);
  return NextResponse.json({ behavior: { ...toBehavior(data), isActive: data.is_active } });
}

export async function DELETE(_: Request, { params }: Params) {
  const access = await requireOwnedBehavior(params.id);
  if ('error' in access) return access.error;
  if (access.row.template_id) {
    return NextResponse.json({ error: '기본 문항은 끄기만 할 수 있습니다.' }, { status: 400 });
  }
  const { error } = await supabaseAdmin
    .from('growth_behaviors')
    .update({ archived_at: new Date().toISOString(), is_active: false })
    .eq('id', params.id);
  if (error) return serverError(error);
  return NextResponse.json({ ok: true });
}
