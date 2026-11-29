/**
 * 이번 주 성장로그 — 서버 전용 헬퍼(권한 확인 · 문항 · 주간 기록 읽기).
 *
 * DB 접근은 supabaseAdmin(service role)이라 RLS를 우회한다. 새 테이블은 모두 deny-all이고
 * 소유권 확인은 전적으로 여기와 라우트의 책임이다(CLAUDE.md "Supabase RLS 규칙").
 * - 학생: 세션의 student.id로만 weekly_growth를 찾는다. 다른 학생 id를 받는 학생 라우트는 없다.
 * - 문항·목표 id는 반드시 그 학생의 학급 문항 / 그 주의 목표인지 대조한 뒤에 쓴다.
 */
import { NextResponse } from 'next/server';
import { goalKey } from '@/lib/growth/recommend';
import { requireStudentSession } from '@/lib/student-session';
import { supabaseAdmin } from '@/lib/supabase/admin';
import type {
  BehaviorResponse,
  GoalSelfCheck,
  GoalSource,
  GrowthBehavior,
  GrowthCategory,
  GrowthStatus,
  WeekRecord,
} from '@/lib/growth/types';

export const GROWTH_DISABLED_MESSAGE = '선생님이 아직 성장로그를 켜지 않았어요.';

type BehaviorRow = {
  id: string;
  class_id: string | null;
  template_id: string | null;
  category_id: number;
  statement: string;
  goal_text: string;
  sort_order: number;
  is_active: boolean;
  archived_at: string | null;
};

const BEHAVIOR_COLUMNS = 'id,class_id,template_id,category_id,statement,goal_text,sort_order,is_active,archived_at';

export function toBehavior(row: BehaviorRow): GrowthBehavior {
  return {
    id: row.id,
    categoryId: row.category_id,
    statement: row.statement,
    goalText: row.goal_text,
    sortOrder: row.sort_order,
    isActive: row.is_active && !row.archived_at,
    isDefault: Boolean(row.template_id),
  };
}

const byOrder = (a: BehaviorRow, b: BehaviorRow) => a.category_id - b.category_id || a.sort_order - b.sort_order;

/**
 * 학생 세션 + 학급 스위치 확인.
 * 교사가 학급설정에서 끈 학급이면 403 — 화면에서 탭을 감추는 것만으로는 라우트가 막히지 않는다.
 */
type SessionStudent = Extract<Awaited<ReturnType<typeof requireStudentSession>>, { student: unknown }>['student'];

export async function requireGrowthStudent(): Promise<{ error: NextResponse } | { student: SessionStudent }> {
  const auth = await requireStudentSession();
  if (!auth.student) return { error: auth.error ?? NextResponse.json({ error: 'Student session required' }, { status: 401 }) };
  if (!auth.student.classes.growth_enabled) {
    return { error: NextResponse.json({ error: GROWTH_DISABLED_MESSAGE }, { status: 403 }) };
  }
  return { student: auth.student };
}

export async function loadCategories(): Promise<GrowthCategory[]> {
  const { data, error } = await supabaseAdmin.from('growth_categories').select('id,code,name,icon,sort_order').order('sort_order');
  if (error) throw error;
  return (data ?? []).map((r) => ({ id: r.id, code: r.code, name: r.name, icon: r.icon, sortOrder: r.sort_order }));
}

/**
 * 학급 몫 문항이 하나도 없으면 기본 틀(class_id NULL) 20행을 복사한다.
 * 학생·교사가 동시에 처음 열어도 (class_id, template_id) 유일 인덱스 + ignoreDuplicates로 한 번만 들어간다.
 */
export async function ensureClassBehaviors(classId: string) {
  const { data: existing, error } = await supabaseAdmin.from('growth_behaviors').select('id').eq('class_id', classId).limit(1);
  if (error) throw error;
  if ((existing ?? []).length > 0) return;
  await copyMissingTemplates(classId);
}

/** 기본 틀 중 이 학급에 아직 없는 문항을 복사한다(기본값 되돌리기에서도 쓴다). */
export async function copyMissingTemplates(classId: string) {
  const { data: templates, error } = await supabaseAdmin
    .from('growth_behaviors')
    .select(BEHAVIOR_COLUMNS)
    .is('class_id', null)
    .returns<BehaviorRow[]>();
  if (error) throw error;
  if (!templates?.length) return;
  const { error: insertError } = await supabaseAdmin.from('growth_behaviors').upsert(
    templates.map((t) => ({
      class_id: classId,
      template_id: t.id,
      category_id: t.category_id,
      statement: t.statement,
      goal_text: t.goal_text,
      sort_order: t.sort_order,
      is_active: true,
    })),
    { onConflict: 'class_id,template_id', ignoreDuplicates: true },
  );
  if (insertError) throw insertError;
}

/** 학급 문항 행(지운 문항 제외). 문항 순서대로. */
export async function loadClassBehaviorRows(classId: string): Promise<BehaviorRow[]> {
  await ensureClassBehaviors(classId);
  const { data, error } = await supabaseAdmin
    .from('growth_behaviors')
    .select(BEHAVIOR_COLUMNS)
    .eq('class_id', classId)
    .returns<BehaviorRow[]>();
  if (error) throw error;
  return (data ?? []).filter((r) => !r.archived_at).sort(byOrder);
}

/** 학생이 고를 수 있는(켜진) 문항. */
export async function loadActiveBehaviors(classId: string): Promise<GrowthBehavior[]> {
  return (await loadClassBehaviorRows(classId)).filter((r) => r.is_active).map(toBehavior);
}

/**
 * 기록을 읽을 때 쓰는 문항 목록 — 켜진 문항 + 그 주에 답했거나 목표로 삼은 문항(지금은 꺼졌거나 지워졌어도).
 * 지난 기록에서 문항 문장이 사라지지 않게 한다.
 */
export async function loadBehaviorsForRecords(classId: string, records: (WeekRecord | null)[]): Promise<GrowthBehavior[]> {
  const rows = await loadClassBehaviorRows(classId);
  const known = new Set(rows.map((r) => r.id));
  const referenced = new Set<string>();
  records.forEach((rec) => {
    if (!rec) return;
    Object.keys(rec.responses).forEach((id) => referenced.add(id));
    rec.goals.forEach((g) => g.behaviorId && referenced.add(g.behaviorId));
  });
  const missing = Array.from(referenced).filter((id) => !known.has(id));
  let extra: BehaviorRow[] = [];
  if (missing.length > 0) {
    const { data, error } = await supabaseAdmin.from('growth_behaviors').select(BEHAVIOR_COLUMNS).in('id', missing).returns<BehaviorRow[]>();
    if (error) throw error;
    extra = data ?? [];
  }
  return [...rows.filter((r) => r.is_active || referenced.has(r.id)), ...extra].sort(byOrder).map(toBehavior);
}

/** 이 학급의 문항 id 집합(지운 문항 포함) — 학생이 보낸 behaviorId 대조용. */
export async function classBehaviorIds(classId: string): Promise<Set<string>> {
  await ensureClassBehaviors(classId);
  const { data, error } = await supabaseAdmin.from('growth_behaviors').select('id').eq('class_id', classId);
  if (error) throw error;
  return new Set((data ?? []).map((r) => r.id as string));
}

type GrowthRow = {
  id: string;
  week_start: string;
  status: GrowthStatus;
  current_step: number;
  completed_at: string | null;
};

const GROWTH_COLUMNS = 'id,week_start,status,current_step,completed_at';

/** 학생의 그 주 weekly_growth 행. 없으면 null. student_id로 먼저 좁히므로 다른 학생 행은 읽히지 않는다. */
export async function findWeekRow(studentId: string, weekStart: string): Promise<GrowthRow | null> {
  const { data, error } = await supabaseAdmin
    .from('weekly_growth')
    .select(GROWTH_COLUMNS)
    .eq('student_id', studentId)
    .eq('week_start', weekStart)
    .maybeSingle<GrowthRow>();
  if (error) throw error;
  return data ?? null;
}

/**
 * 그 주 행을 찾거나 만든다(PRD R2). 동시에 두 번 와도 unique(student_id, week_start) +
 * ignoreDuplicates로 행은 하나이고, 있던 행의 상태는 덮어쓰지 않는다.
 */
export async function getOrCreateWeekRow(student: { id: string; class_id: string }, weekStart: string): Promise<GrowthRow> {
  const found = await findWeekRow(student.id, weekStart);
  if (found) return found;
  const { error } = await supabaseAdmin
    .from('weekly_growth')
    .upsert([{ student_id: student.id, class_id: student.class_id, week_start: weekStart, status: 'goals_set', current_step: 1 }], {
      onConflict: 'student_id,week_start',
      ignoreDuplicates: true,
    });
  if (error) throw error;
  const row = await findWeekRow(student.id, weekStart);
  if (!row) throw new Error('weekly_growth row missing after upsert');
  return row;
}

/** weekly_growth 행들에 목표·응답·성찰을 붙여 WeekRecord로 만든다. 학생 한 명·학급 전체가 함께 쓴다. */
async function hydrateRecords(rows: (GrowthRow & { student_id: string })[]) {
  if (rows.length === 0) return [] as { studentId: string; record: WeekRecord }[];
  const ids = rows.map((r) => r.id);
  const [goalsRes, responsesRes, reflectionsRes] = await Promise.all([
    supabaseAdmin
      .from('weekly_goals')
      .select('id,weekly_growth_id,behavior_id,goal_text,source,sort_order,self_check')
      .in('weekly_growth_id', ids)
      .order('sort_order'),
    supabaseAdmin.from('weekly_behavior_responses').select('weekly_growth_id,behavior_id,response').in('weekly_growth_id', ids),
    supabaseAdmin
      .from('weekly_reflections')
      .select('weekly_growth_id,best_action,improve_action,next_action')
      .in('weekly_growth_id', ids),
  ]);
  if (goalsRes.error) throw goalsRes.error;
  if (responsesRes.error) throw responsesRes.error;
  if (reflectionsRes.error) throw reflectionsRes.error;

  return rows.map((row) => {
    const reflection = (reflectionsRes.data ?? []).find((r) => r.weekly_growth_id === row.id);
    const record: WeekRecord = {
      id: row.id,
      weekStart: row.week_start,
      status: row.status,
      currentStep: row.current_step,
      completedAt: row.completed_at,
      goals: (goalsRes.data ?? [])
        .filter((g) => g.weekly_growth_id === row.id)
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((g) => ({
          id: g.id,
          behaviorId: g.behavior_id,
          goalText: g.goal_text,
          source: g.source as GoalSource,
          sortOrder: g.sort_order,
          selfCheck: (g.self_check ?? null) as GoalSelfCheck | null,
        })),
      responses: Object.fromEntries(
        (responsesRes.data ?? [])
          .filter((r) => r.weekly_growth_id === row.id)
          .map((r) => [r.behavior_id, r.response as BehaviorResponse]),
      ),
      reflection: {
        best: reflection?.best_action ?? '',
        improve: reflection?.improve_action ?? '',
        next: reflection?.next_action ?? '',
      },
    };
    return { studentId: row.student_id, record };
  });
}

/** 한 학생의 여러 주 기록을 한 번에 읽는다. weekStart → WeekRecord. */
export async function loadWeekRecords(studentId: string, weekStarts: string[]): Promise<Map<string, WeekRecord>> {
  const out = new Map<string, WeekRecord>();
  if (weekStarts.length === 0) return out;
  const { data: rows, error } = await supabaseAdmin
    .from('weekly_growth')
    .select(`${GROWTH_COLUMNS},student_id`)
    .eq('student_id', studentId)
    .in('week_start', weekStarts)
    .returns<(GrowthRow & { student_id: string })[]>();
  if (error) throw error;
  (await hydrateRecords(rows ?? [])).forEach(({ record }) => out.set(record.weekStart, record));
  return out;
}

/**
 * 학급 학생들의 여러 주 기록 — 교사 화면·대시보드용. studentId → (weekStart → WeekRecord).
 * 호출하는 쪽이 담당 학급인지 먼저 확인해야 한다(교사 라우트의 requireTeacherClass).
 * 지금 그 학급 학생인 사람만 본다 — 반을 옮긴 학생의 예전 기록이 섞이지 않게 studentIds로 좁힌다.
 */
export async function loadClassWeekRecords(studentIds: string[], weekStarts: string[]) {
  const out = new Map<string, Map<string, WeekRecord>>();
  if (studentIds.length === 0 || weekStarts.length === 0) return out;
  const { data: rows, error } = await supabaseAdmin
    .from('weekly_growth')
    .select(`${GROWTH_COLUMNS},student_id`)
    .in('student_id', studentIds)
    .in('week_start', weekStarts)
    .returns<(GrowthRow & { student_id: string })[]>();
  if (error) throw error;
  (await hydrateRecords(rows ?? [])).forEach(({ studentId, record }) => {
    const byWeek = out.get(studentId) ?? new Map<string, WeekRecord>();
    byWeek.set(record.weekStart, record);
    out.set(studentId, byWeek);
  });
  return out;
}

export async function loadWeekRecord(studentId: string, weekStart: string) {
  return (await loadWeekRecords(studentId, [weekStart])).get(weekStart) ?? null;
}

/**
 * 그 주의 목표를 drafts로 맞춘다. id가 그 주 목표와 맞으면 남기고(돌아보기 응답 유지),
 * 빠진 목표는 지우고, 새 목표는 넣는다. 3개 제한 트리거에 걸리지 않게 지우기를 먼저 한다.
 */
export async function replaceGoals(
  weeklyGrowthId: string,
  drafts: { id?: string; behaviorId: string | null; goalText: string; source: GoalSource }[],
) {
  const { data: existing, error } = await supabaseAdmin
    .from('weekly_goals')
    .select('id,behavior_id,goal_text')
    .eq('weekly_growth_id', weeklyGrowthId);
  if (error) throw error;
  const existingIds = new Set((existing ?? []).map((g) => g.id as string));
  const before = new Map((existing ?? []).map((g) => [g.id as string, goalKey({ behaviorId: g.behavior_id, goalText: g.goal_text })]));
  const keepIds = new Set(drafts.map((d) => d.id).filter((id): id is string => Boolean(id && existingIds.has(id))));
  const removeIds = Array.from(existingIds).filter((id) => !keepIds.has(id));

  if (removeIds.length > 0) {
    const { error: delError } = await supabaseAdmin.from('weekly_goals').delete().in('id', removeIds);
    if (delError) throw delError;
  }
  for (const [index, d] of drafts.entries()) {
    const values = { behavior_id: d.behaviorId, goal_text: d.goalText, source: d.source, sort_order: index };
    if (d.id && keepIds.has(d.id)) {
      // 같은 id로 다른 행동을 가리키게 바꾸면 예전 목표의 돌아보기가 새 목표에 붙어 버린다 — 그때는 비운다.
      const changed = before.get(d.id) !== goalKey(d);
      const patch = changed ? { ...values, self_check: null } : values;
      const { error: upError } = await supabaseAdmin.from('weekly_goals').update(patch).eq('id', d.id).eq('weekly_growth_id', weeklyGrowthId);
      if (upError) throw upError;
    } else {
      const { error: insError } = await supabaseAdmin.from('weekly_goals').insert({ ...values, weekly_growth_id: weeklyGrowthId });
      if (insError) throw insError;
    }
  }
}

/** 학생 세션으로 확인한 학생·학급의 주차별 피드백을 읽습니다. */
export async function loadStudentFeedback(student: { id: string; class_id: string }, weekStarts: string[]) {
  const { data, error } = await supabaseAdmin.from('weekly_growth_feedback')
    .select('week_start,feedback')
    .eq('student_id', student.id)
    .eq('class_id', student.class_id)
    .in('week_start', weekStarts);
  if (error) throw error;
  return new Map<string, string>((data ?? []).map((row) => [row.week_start, row.feedback]));
}
