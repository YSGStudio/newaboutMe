/**
 * 이번 주 성장로그 라우트 통합 테스트 — 실제 라우트 핸들러를 인메모리 DB로 호출한다.
 *
 * PRD AC17~AC20은 "학생 토큰으로 RLS 거부"를 가정했지만, 이 프로젝트의 학생은 Auth 사용자가 아니고
 * 앱은 service role로만 DB에 붙는다(CLAUDE.md). 새 테이블은 deny-all이고 권한은 라우트가 지키므로,
 * 같은 규칙을 라우트 단에서 확인한다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeDb } from './helpers/fake-supabase';

const h = vi.hoisted(() => ({
  db: null as unknown as FakeDb,
  session: null as null | { kind: 'teacher' | 'student'; id: string },
  /** 주간 목표 플래그 — 기존 흐름 테스트는 켜고, '목표 없이' 블록에서 끈다. */
  goalsEnabled: true,
}));

vi.mock('@/lib/features', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/features')>();
  return {
    ...actual,
    get GROWTH_GOALS_ENABLED() {
      return h.goalsEnabled;
    },
  };
});

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({
  get supabaseAdmin() {
    return h.db;
  },
}));
vi.mock('@/lib/auth', async (importOriginal) => {
  const { requireTeacherStudent } = await importOriginal<typeof import('@/lib/auth')>();
  const { NextResponse } = await import('next/server');
  return {
    requireTeacherStudent,
    requireTeacher: async () =>
      h.session?.kind === 'teacher'
        ? { teacher: { id: h.session.id, name: '교사', role: 'general', paidUntil: null } }
        : { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) },
    requireTeacherClass: async (teacherId: string, classId: string) =>
      h.db.rows('classes').some((c) => c.id === classId && c.teacher_id === teacherId)
        ? null
        : NextResponse.json({ error: '학급 접근 권한이 없습니다.' }, { status: 403 }),
  };
});
vi.mock('@/lib/student-session', async () => {
  const { NextResponse } = await import('next/server');
  return {
    requireStudentSession: async () => {
      if (h.session?.kind !== 'student') return { error: NextResponse.json({ error: 'Student session required' }, { status: 401 }) };
      const s = h.db.rows('students').find((r) => r.id === h.session!.id)!;
      const c = h.db.rows('classes').find((r) => r.id === s.class_id)!;
      return { student: { ...s, classes: c } };
    },
  };
});

import * as me from '@/app/api/growth/me/route';
import * as history from '@/app/api/growth/history/route';
import * as week from '@/app/api/growth/weeks/[weekStart]/route';
import * as goals from '@/app/api/growth/weeks/[weekStart]/goals/route';
import * as reflection from '@/app/api/growth/weeks/[weekStart]/reflection/route';
import * as complete from '@/app/api/growth/weeks/[weekStart]/complete/route';
import * as tBehaviors from '@/app/api/teacher/growth-behaviors/route';
import * as tBehavior from '@/app/api/teacher/growth-behaviors/[id]/route';
import * as tReset from '@/app/api/teacher/growth-behaviors/reset/route';
import * as tClass from '@/app/api/teacher/growth/[classId]/route';

import { PUT as saveFeedback } from '@/app/api/teacher/growth/student/[studentId]/feedback/[weekStart]/route';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TEACHER_X = id(1);
const TEACHER_Y = id(2);
const CLASS_1 = id(11); // 교사 X, 켜짐
const CLASS_2 = id(12); // 교사 Y, 켜짐
const CLASS_OFF = id(13); // 교사 X, 꺼짐
const STUDENT_A = id(21);
const STUDENT_B = id(22);
const STUDENT_C = id(23); // CLASS_2
const STUDENT_OFF = id(24);

const THIS_WEEK = '2026-11-23';
const LAST_WEEK = '2026-11-16';
const NEXT_WEEK = '2026-11-30';

const asStudent = (sid: string) => (h.session = { kind: 'student', id: sid });
const asTeacher = (tid: string) => (h.session = { kind: 'teacher', id: tid });

const json = (body: unknown) => new Request('http://test/api', { method: 'PUT', body: JSON.stringify(body) });
const p = (weekStart: string) => ({ params: { weekStart } });

async function call(res: Response | undefined | Promise<Response | undefined>) {
  const r = await res;
  if (!r) throw new Error('route returned nothing');
  return { status: r.status, body: await r.json() };
}

function seed() {
  h.db = new FakeDb();
  h.db.tables.classes = [
    { id: CLASS_1, teacher_id: TEACHER_X, growth_enabled: true },
    { id: CLASS_2, teacher_id: TEACHER_Y, growth_enabled: true },
    { id: CLASS_OFF, teacher_id: TEACHER_X, growth_enabled: false },
  ];
  h.db.tables.students = [
    { id: STUDENT_A, class_id: CLASS_1, name: 'A', student_number: 1 },
    { id: STUDENT_B, class_id: CLASS_1, name: 'B', student_number: 2 },
    { id: STUDENT_C, class_id: CLASS_2, name: 'C', student_number: 1 },
    { id: STUDENT_OFF, class_id: CLASS_OFF, name: 'D', student_number: 1 },
  ];
  h.db.tables.growth_categories = [1, 2, 3, 4, 5].map((n) => ({ id: n, code: `c${n}`, name: `영역${n}`, icon: '✦', sort_order: n }));
  // 기본 틀 20행 (class_id NULL)
  h.db.tables.growth_behaviors = Array.from({ length: 20 }, (_, i) => ({
    id: id(100 + i),
    class_id: null,
    template_id: null,
    category_id: Math.floor(i / 4) + 1,
    statement: `행동${i}을 했어요.`,
    goal_text: `행동${i} 하기`,
    sort_order: (i % 4) + 1,
    is_active: true,
    archived_at: null,
  }));
}

/** 학급 몫 문항 id 목록(처음 열 때 복사된다). */
async function classBehaviorIds(sid: string) {
  asStudent(sid);
  const res = await call(me.GET());
  return (res.body.behaviors as { id: string }[]).map((b) => b.id);
}

beforeEach(() => {
  seed();
  h.goalsEnabled = true;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-27T10:00:00+09:00')); // 금요일
});
afterEach(() => vi.useRealTimers());

describe('학급 문항 복사', () => {
  it('처음 열면 기본 20문항을 학급 몫으로 복사하고, 다시 열어도 늘지 않는다', async () => {
    const first = await classBehaviorIds(STUDENT_A);
    expect(first).toHaveLength(20);
    // 기본 틀(id(100)~id(119))이 아니라 학급 몫 행이다
    const templateIds = new Set(Array.from({ length: 20 }, (_, i) => id(100 + i)));
    expect(first.some((bid) => templateIds.has(bid))).toBe(false);
    await classBehaviorIds(STUDENT_B);
    expect(h.db.rows('growth_behaviors').filter((r) => r.class_id === CLASS_1)).toHaveLength(20);
  });
});

describe('학생 권한', () => {
  it('학급 스위치가 꺼져 있으면 모든 학생 라우트가 403', async () => {
    asStudent(STUDENT_OFF);
    expect((await call(me.GET())).status).toBe(403);
    expect((await call(history.GET())).status).toBe(403);
    expect((await call(goals.PUT(json({ goals: [] }), p(THIS_WEEK)))).status).toBe(403);
  });

  it('비로그인은 401', async () => {
    h.session = null;
    expect((await call(me.GET())).status).toBe(401);
  });

  it('목표 0개·4개 거부, 2개 저장 (AC4)', async () => {
    const [b1, b2] = await classBehaviorIds(STUDENT_A);
    const g = (behaviorId: string | null, goalText: string) => ({ behaviorId, goalText, source: behaviorId ? 'recommended' : 'custom' });
    expect((await call(goals.PUT(json({ goals: [] }), p(THIS_WEEK)))).status).toBe(400);
    const four = [g(null, '가'), g(null, '나'), g(null, '다'), g(null, '라')];
    expect((await call(goals.PUT(json({ goals: four }), p(THIS_WEEK)))).body.error).toBe('목표는 3개까지 정할 수 있어요.');
    const ok = await call(goals.PUT(json({ goals: [g(b1, '행동0 하기'), g(null, '  물 마시기 ')] }), p(THIS_WEEK)));
    expect(ok.status).toBe(200);
    expect(ok.body.record.goals.map((x: { goalText: string }) => x.goalText)).toEqual(['행동0 하기', '물 마시기']);
    expect(ok.body.record.status).toBe('goals_set');
    void b2;
  });

  it('다른 학급 문항으로 목표·응답을 저장할 수 없다', async () => {
    const [cBehavior] = await classBehaviorIds(STUDENT_C);
    await classBehaviorIds(STUDENT_A);
    const res = await call(goals.PUT(json({ goals: [{ behaviorId: cBehavior, goalText: 'x', source: 'recommended' }] }), p(THIS_WEEK)));
    expect(res.status).toBe(400);
  });

  it('학생 A는 학생 B의 기록을 읽거나 고칠 수 없다 (AC18 대응)', async () => {
    await classBehaviorIds(STUDENT_B);
    const saved = await call(goals.PUT(json({ goals: [{ behaviorId: null, goalText: 'B의 목표', source: 'custom' }] }), p(THIS_WEEK)));
    const bGoalId = saved.body.record.goals[0].id;

    asStudent(STUDENT_A);
    const read = await call(week.GET(new Request('http://test'), p(THIS_WEEK)));
    expect(read.body.record).toBeNull();
    // A에게는 이 주 행이 없어 404, A가 행을 만든 뒤에도 B의 목표 id는 거부
    expect((await call(reflection.PUT(json({ selfChecks: { [bGoalId]: 'well' } }), p(THIS_WEEK)))).status).toBe(404);
    await call(goals.PUT(json({ goals: [{ behaviorId: null, goalText: 'A의 목표', source: 'custom' }] }), p(THIS_WEEK)));
    expect((await call(reflection.PUT(json({ selfChecks: { [bGoalId]: 'well' } }), p(THIS_WEEK)))).status).toBe(400);
    expect(h.db.rows('weekly_goals').find((g) => g.id === bGoalId)?.self_check ?? null).toBeNull();
  });
});

describe('지난 주 잠금 (AC17 대응)', () => {
  async function seedLastWeek(status: string) {
    await classBehaviorIds(STUDENT_A);
    const growthId = id(500);
    h.db.tables.weekly_growth = [
      { id: growthId, student_id: STUDENT_A, class_id: CLASS_1, week_start: LAST_WEEK, status, current_step: 2, completed_at: null },
    ];
    h.db.tables.weekly_goals = [{ id: id(501), weekly_growth_id: growthId, behavior_id: null, goal_text: '지난 목표', source: 'custom', sort_order: 0, self_check: null }];
  }

  it('지난주는 금요일에 고칠 수 없다', async () => {
    await seedLastWeek('reflecting');
    vi.setSystemTime(new Date('2026-11-27T10:00:00+09:00'));
    // 금요일 기준 지난주 = 11-16 주
    const res = await call(reflection.PUT(json({ reflection: { best: 'x' } }), p(LAST_WEEK)));
    expect(res.status).toBe(403);
  });

  it('지난주 미완료는 다음 주 월요일 23:59까지 고칠 수 있고, 화요일에는 거부', async () => {
    await seedLastWeek('reflecting');
    // 11-16 주의 다음 주 월요일 = 11-23
    vi.setSystemTime(new Date('2026-11-23T23:59:00+09:00'));
    expect((await call(reflection.PUT(json({ reflection: { best: '다시 썼어요' } }), p(LAST_WEEK)))).status).toBe(200);
    vi.setSystemTime(new Date('2026-11-24T00:00:00+09:00'));
    expect((await call(reflection.PUT(json({ reflection: { best: '또' } }), p(LAST_WEEK)))).status).toBe(403);
  });

  it('지난주 완료한 기록은 월요일에도 잠김', async () => {
    await seedLastWeek('completed');
    vi.setSystemTime(new Date('2026-11-23T09:00:00+09:00'));
    expect((await call(reflection.PUT(json({ reflection: { best: 'x' } }), p(LAST_WEEK)))).status).toBe(403);
  });
});

describe('성찰 흐름', () => {
  async function startWeek() {
    const ids = await classBehaviorIds(STUDENT_A);
    const res = await call(goals.PUT(json({ goals: [{ behaviorId: ids[0], goalText: '행동0 하기', source: 'recommended' }] }), p(THIS_WEEK)));
    return { ids, goalId: res.body.record.goals[0].id as string };
  }

  it('응답 4종 저장, 미응답은 행 없음, null은 응답 지우기, 첫 저장에서 reflecting (AC8·R25)', async () => {
    const { ids, goalId } = await startWeek();
    const res = await call(
      reflection.PUT(
        json({ step: 2, responses: { [ids[0]]: 'often', [ids[1]]: 'sometimes', [ids[2]]: 'rarely', [ids[3]]: 'no_chance' }, selfChecks: { [goalId]: 'try_more' } }),
        p(THIS_WEEK),
      ),
    );
    expect(res.body).toMatchObject({ ok: true, status: 'reflecting', currentStep: 2 });
    expect(h.db.rows('weekly_behavior_responses')).toHaveLength(4);
    await call(reflection.PUT(json({ responses: { [ids[3]]: null } }), p(THIS_WEEK)));
    expect(h.db.rows('weekly_behavior_responses').map((r) => r.response).sort()).toEqual(['often', 'rarely', 'sometimes']);
    expect((await call(reflection.PUT(json({ responses: { [ids[0]]: 'bad' } }), p(THIS_WEEK)))).status).toBe(400);
  });

  it('성찰일기 301자 거부, 이어서 하기용 단계 저장 (AC12·AC14)', async () => {
    await startWeek();
    expect((await call(reflection.PUT(json({ reflection: { best: '가'.repeat(301) } }), p(THIS_WEEK)))).status).toBe(400);
    await call(reflection.PUT(json({ step: 3, reflection: { best: '잘했어요', improve: '' } }), p(THIS_WEEK)));
    const after = await call(me.GET());
    expect(after.body.current).toMatchObject({ status: 'reflecting', currentStep: 3, reflection: { best: '잘했어요', improve: '', next: '' } });
  });

  it('완료하면 다음 주 목표가 carried_from_reflection으로 들어가고 completed (AC6·AC16)', async () => {
    const { ids } = await startWeek();
    const next = [
      { behaviorId: ids[1], goalText: '행동1 하기', source: 'recommended' },
      { behaviorId: null, goalText: '일찍 자기', source: 'custom' },
    ];
    const res = await call(complete.POST(json({ nextGoals: next }), p(THIS_WEEK)));
    expect(res.status).toBe(200);
    expect(res.body.record.status).toBe('completed');
    expect(res.body.record.completedAt).toBeTruthy();
    const nextRow = h.db.rows('weekly_growth').find((r) => r.week_start === NEXT_WEEK && r.student_id === STUDENT_A)!;
    const carried = h.db.rows('weekly_goals').filter((g) => g.weekly_growth_id === nextRow.id);
    expect(carried.map((g) => [g.goal_text, g.source])).toEqual([
      ['행동1 하기', 'carried_from_reflection'],
      ['일찍 자기', 'carried_from_reflection'],
    ]);
    // 완료 뒤에도 1단계 응답을 고칠 수 있고 상태는 completed로 남는다
    const edit = await call(reflection.PUT(json({ responses: { [ids[0]]: 'often' } }), p(THIS_WEEK)));
    expect(edit.body).toMatchObject({ ok: true, status: 'completed' });
    // 다음 주로 넘어가면 이번 주 목표로 이미 보인다
    vi.setSystemTime(new Date('2026-11-30T08:00:00+09:00'));
    const monday = await call(me.GET());
    expect(monday.body.current.goals.map((g: { goalText: string }) => g.goalText)).toEqual(['행동1 하기', '일찍 자기']);
    // 아직 오지 않은 주는 기록 목록에 없었다가, 그 주가 되면 보인다
    expect((await call(history.GET())).body.weeks.map((w: { weekStart: string }) => w.weekStart)).toEqual([NEXT_WEEK, THIS_WEEK]);
  });

  it('다음 주 목표가 이미 있으면 409로 묻고, 취소하면 그대로, replace면 바꾼다 (AC15)', async () => {
    await startWeek();
    await call(complete.POST(json({ nextGoals: [{ behaviorId: null, goalText: '원래 목표', source: 'custom' }] }), p(THIS_WEEK)));
    const conflict = await call(complete.POST(json({ nextGoals: [{ behaviorId: null, goalText: '새 목표', source: 'custom' }] }), p(THIS_WEEK)));
    expect(conflict.status).toBe(409);
    expect(conflict.body.code).toBe('NEXT_GOALS_EXIST');
    const nextRow = h.db.rows('weekly_growth').find((r) => r.week_start === NEXT_WEEK)!;
    const texts = () => h.db.rows('weekly_goals').filter((g) => g.weekly_growth_id === nextRow.id).map((g) => g.goal_text);
    expect(texts()).toEqual(['원래 목표']);
    // 같은 목표로 다시 저장하면 묻지 않는다
    expect((await call(complete.POST(json({ nextGoals: [{ behaviorId: null, goalText: '원래 목표', source: 'custom' }] }), p(THIS_WEEK)))).status).toBe(200);
    const replaced = await call(complete.POST(json({ nextGoals: [{ behaviorId: null, goalText: '새 목표', source: 'custom' }], replace: true }), p(THIS_WEEK)));
    expect(replaced.status).toBe(200);
    expect(texts()).toEqual(['새 목표']);
  });

  it('월요일에 지난주를 끝내며 이번 주 목표를 바꿔도, 남긴 목표의 돌아보기는 지켜진다 (R28 + R26)', async () => {
    const ids = await classBehaviorIds(STUDENT_A);
    // 지난주(11-16) 미완료 + 이번 주(11-23) 목표 2개, 그중 하나는 이미 돌아보기 함
    h.db.tables.weekly_growth = [
      { id: id(600), student_id: STUDENT_A, class_id: CLASS_1, week_start: LAST_WEEK, status: 'reflecting', current_step: 4, completed_at: null },
      { id: id(601), student_id: STUDENT_A, class_id: CLASS_1, week_start: THIS_WEEK, status: 'reflecting', current_step: 2, completed_at: null },
    ];
    h.db.tables.weekly_goals = [
      { id: id(610), weekly_growth_id: id(600), behavior_id: null, goal_text: '지난 목표', source: 'custom', sort_order: 0, self_check: 'well' },
      { id: id(611), weekly_growth_id: id(601), behavior_id: ids[0], goal_text: '행동0 하기', source: 'carried_from_reflection', sort_order: 0, self_check: 'well' },
      { id: id(612), weekly_growth_id: id(601), behavior_id: null, goal_text: '뺄 목표', source: 'custom', sort_order: 1, self_check: 'some' },
    ];
    vi.setSystemTime(new Date('2026-11-23T20:00:00+09:00'));
    const next = [
      { behaviorId: ids[0], goalText: '행동0 하기', source: 'recommended' },
      { behaviorId: null, goalText: '새 목표', source: 'custom' },
    ];
    expect((await call(complete.POST(json({ nextGoals: next }), p(LAST_WEEK)))).status).toBe(409);
    expect((await call(complete.POST(json({ nextGoals: next, replace: true }), p(LAST_WEEK)))).status).toBe(200);
    const thisWeek = h.db.rows('weekly_goals').filter((g) => g.weekly_growth_id === id(601));
    expect(thisWeek.map((g) => [g.goal_text, g.self_check ?? null])).toEqual([
      ['행동0 하기', 'well'],
      ['새 목표', null],
    ]);
  });

  it('남긴 목표 id로 다른 목표를 보내면 예전 돌아보기를 비운다', async () => {
    const { goalId } = await startWeek();
    await call(reflection.PUT(json({ selfChecks: { [goalId]: 'well' } }), p(THIS_WEEK)));
    const res = await call(goals.PUT(json({ goals: [{ id: goalId, behaviorId: null, goalText: '전혀 다른 목표', source: 'custom' }] }), p(THIS_WEEK)));
    expect(res.body.record.goals[0]).toMatchObject({ id: goalId, goalText: '전혀 다른 목표', selfCheck: null });
  });

  it('목표를 다시 저장해도 남긴 목표의 돌아보기 응답은 유지된다 (R16)', async () => {
    const { ids, goalId } = await startWeek();
    await call(reflection.PUT(json({ selfChecks: { [goalId]: 'well' } }), p(THIS_WEEK)));
    const res = await call(
      goals.PUT(json({ goals: [{ behaviorId: null, goalText: '새 목표', source: 'custom' }, { id: goalId, behaviorId: ids[0], goalText: '행동0 하기', source: 'recommended' }] }), p(THIS_WEEK)),
    );
    expect(res.body.record.goals.map((g: { id: string; selfCheck: string | null }) => [g.id === goalId, g.selfCheck])).toEqual([
      [false, null],
      [true, 'well'],
    ]);
  });
});

describe('교사 문항 설정', () => {
  const req = (method: string, body?: unknown, url = 'http://test/api') =>
    new Request(url, { method, body: body === undefined ? undefined : JSON.stringify(body) });

  it('담당 학급만 읽고 고칠 수 있다', async () => {
    asTeacher(TEACHER_Y);
    expect((await call(tBehaviors.GET(req('GET', undefined, `http://test/api?classId=${CLASS_1}`)))).status).toBe(403);
    asTeacher(TEACHER_X);
    const list = await call(tBehaviors.GET(req('GET', undefined, `http://test/api?classId=${CLASS_1}`)));
    expect(list.status).toBe(200);
    expect(list.body.behaviors).toHaveLength(20);
    const target = list.body.behaviors[0].id;

    asTeacher(TEACHER_Y);
    expect((await call(tBehavior.PATCH(req('PATCH', { isActive: false }), { params: { id: target } }))).status).toBe(403);
    // 기본 틀은 아무도 못 고친다
    expect((await call(tBehavior.PATCH(req('PATCH', { statement: 'x' }), { params: { id: id(100) } }))).status).toBe(404);
    // 학생 세션은 교사 라우트에 못 들어온다
    asStudent(STUDENT_A);
    expect((await call(tBehaviors.GET(req('GET', undefined, `http://test/api?classId=${CLASS_1}`)))).status).toBe(401);
  });

  it('고치기·끄기·추가·지우기·기본값 되돌리기가 학생 화면에 반영된다', async () => {
    asTeacher(TEACHER_X);
    const list = await call(tBehaviors.GET(req('GET', undefined, `http://test/api?classId=${CLASS_1}`)));
    const [first, second] = list.body.behaviors;

    const edited = await call(tBehavior.PATCH(req('PATCH', { statement: '  바꾼 문장이에요. ', goalText: '바꾼 목표' }), { params: { id: first.id } }));
    expect(edited.body.behavior).toMatchObject({ statement: '바꾼 문장이에요.', goalText: '바꾼 목표' });
    await call(tBehavior.PATCH(req('PATCH', { isActive: false }), { params: { id: second.id } }));
    const added = await call(tBehaviors.POST(req('POST', { classId: CLASS_1, categoryId: 1, statement: '책을 읽었어요.', goalText: '책 읽기' })));
    expect(added.status).toBe(200);
    expect((await call(tBehaviors.POST(req('POST', { classId: CLASS_1, categoryId: 1, statement: ' ', goalText: 'x' })))).status).toBe(400);
    expect((await call(tBehavior.DELETE(req('DELETE'), { params: { id: first.id } }))).status).toBe(400);

    asStudent(STUDENT_A);
    let student = await call(me.GET());
    const statements = student.body.behaviors.map((b: { statement: string }) => b.statement);
    expect(statements).toContain('바꾼 문장이에요.');
    expect(statements).toContain('책을 읽었어요.');
    expect(student.body.behaviors.find((b: { id: string }) => b.id === second.id)).toBeUndefined();
    expect(student.body.behaviors).toHaveLength(20);

    asTeacher(TEACHER_X);
    expect((await call(tBehavior.DELETE(req('DELETE'), { params: { id: added.body.behavior.id } }))).status).toBe(200);
    const reset = await call(tReset.POST(req('POST', { classId: CLASS_1 })));
    expect(reset.body.behaviors).toHaveLength(20);
    expect(reset.body.behaviors.every((b: { isActive: boolean; isDefault: boolean }) => b.isActive && b.isDefault)).toBe(true);
    expect(reset.body.behaviors.find((b: { id: string }) => b.id === first.id).statement).toBe('행동0을 했어요.');

    asStudent(STUDENT_A);
    student = await call(me.GET());
    expect(student.body.behaviors).toHaveLength(20);
  });
});

describe('교사 성장로그 탭 (학급 체크·점수)', () => {
  const get = (classId: string, week?: string) =>
    tClass.GET(new Request(`http://test/api${week ? `?week=${week}` : ''}`), { params: { classId } });

  it('담당 교사만 읽는다 — 다른 교사 403, 학생 401', async () => {
    asTeacher(TEACHER_Y);
    expect((await call(get(CLASS_1))).status).toBe(403);
    asStudent(STUDENT_A);
    expect((await call(get(CLASS_1))).status).toBe(401);
  });

  it('학생 전원의 이번 주 체크·점수, 다른 반 학생은 없음, 미래 주는 이번 주로', async () => {
    const ids = await classBehaviorIds(STUDENT_A);
    await call(goals.PUT(json({ goals: [{ behaviorId: null, goalText: '목표', source: 'custom' }] }), p(THIS_WEEK)));
    await call(reflection.PUT(json({ responses: { [ids[0]]: 'often', [ids[1]]: 'rarely', [ids[4]]: 'sometimes' } }), p(THIS_WEEK)));

    asTeacher(TEACHER_X);
    const res = await call(get(CLASS_1, '2026-12-07'));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ enabled: true, weekStart: THIS_WEEK, isCurrentWeek: true, nextWeek: null, prevWeek: LAST_WEEK });
    expect(res.body.students.map((r: { student: { name: string } }) => r.student.name)).toEqual(['A', 'B']);
    const a = res.body.students[0];
    expect(a.summary).toMatchObject({ status: 'reflecting', answered: 3, total: 20, overall: 2 });
    expect(a.summary.categories).toMatchObject({ 1: 2, 2: 2 });
    expect(res.body.students[1].summary).toMatchObject({ status: 'none', answered: 0, overall: null });
  });

  it('꺼진 학급은 enabled: false', async () => {
    asTeacher(TEACHER_X);
    const res = await call(get(CLASS_OFF));
    expect(res.body.enabled).toBe(false);
  });
});

describe('주간 목표를 내렸을 때 (GROWTH_GOALS_ENABLED = false)', () => {
  beforeEach(() => {
    h.goalsEnabled = false;
  });

  it('목표 없이 첫 성찰 저장에서 그 주 기록이 생기고, nextGoals 없이 완료된다', async () => {
    const ids = await classBehaviorIds(STUDENT_A);
    const saved = await call(reflection.PUT(json({ step: 1, responses: { [ids[0]]: 'often' } }), p(THIS_WEEK)));
    expect(saved.body).toMatchObject({ ok: true, status: 'reflecting' });
    await call(reflection.PUT(json({ step: 3, reflection: { best: '잘했어요' } }), p(THIS_WEEK)));
    const done = await call(complete.POST(json({}), p(THIS_WEEK)));
    expect(done.status).toBe(200);
    expect(done.body.record).toMatchObject({ status: 'completed', goals: [], reflection: { best: '잘했어요' } });
    // 다음 주 행을 만들지 않는다
    expect(h.db.rows('weekly_growth').filter((r) => r.week_start === NEXT_WEEK)).toHaveLength(0);
  });

  it('nextGoals를 보내도 무시하고 완료만 한다', async () => {
    await classBehaviorIds(STUDENT_A);
    const done = await call(complete.POST(json({ nextGoals: [{ behaviorId: null, goalText: '목표', source: 'custom' }] }), p(THIS_WEEK)));
    expect(done.status).toBe(200);
    expect(h.db.rows('weekly_goals')).toHaveLength(0);
  });

  it('지난주에 시작만 하고 못 끝낸 성찰은 월요일에 마저 할 수 있다(목표 없어도)', async () => {
    await classBehaviorIds(STUDENT_A);
    h.db.tables.weekly_growth = [
      { id: id(700), student_id: STUDENT_A, class_id: CLASS_1, week_start: LAST_WEEK, status: 'reflecting', current_step: 1, completed_at: null },
    ];
    vi.setSystemTime(new Date('2026-11-23T10:00:00+09:00'));
    const me1 = await call(me.GET());
    expect(me1.body.lastWeekEditable).toBe(true);
    expect((await call(complete.POST(json({}), p(LAST_WEEK)))).status).toBe(200);
  });

  it('잠긴 주는 목표가 없어도 새로 만들지 않고 403', async () => {
    await classBehaviorIds(STUDENT_A);
    const res = await call(reflection.PUT(json({ reflection: { best: 'x' } }), p('2026-11-09')));
    expect(res.status).toBe(403);
    expect(h.db.rows('weekly_growth')).toHaveLength(0);
  });
});

describe('주차별 교사 피드백', () => {
  const feedbackParams = (studentId: string, weekStart = THIS_WEEK) => ({ params: { studentId, weekStart } });

  it('기록이 없는 학생에게 피드백을 저장·수정하고 해당 학생의 첫 화면과 기록에 표시한다', async () => {
    asTeacher(TEACHER_X);
    expect(await call(saveFeedback(json({ feedback: '  잘했어요!  ' }), feedbackParams(STUDENT_A))))
      .toEqual({ status: 200, body: { feedback: '잘했어요!' } });
    expect((await call(saveFeedback(json({ feedback: '친구를 도와주었네요.' }), feedbackParams(STUDENT_A)))).status).toBe(200);
    expect(h.db.rows('weekly_growth_feedback')).toHaveLength(1);
    const board = await call(tClass.GET(new Request('http://test/api'), { params: { classId: CLASS_1 } }));
    expect(board.body.students[0].feedback).toBe('친구를 도와주었네요.');

    asStudent(STUDENT_A);
    expect((await call(me.GET())).body.currentFeedback).toBe('친구를 도와주었네요.');
    expect((await call(history.GET())).body.weeks).toEqual([
      expect.objectContaining({ weekStart: THIS_WEEK, status: 'none', hasFeedback: true }),
    ]);
    expect((await call(week.GET(new Request('http://test/api'), p(THIS_WEEK)))).body.feedback).toBe('친구를 도와주었네요.');
    asStudent(STUDENT_B);
    expect((await call(me.GET())).body.currentFeedback).toBeNull();
    expect((await call(history.GET())).body.weeks).toEqual([]);
  });

  it('다른 반, 비활성 학급, 미래 주차, 빈 문장 및 학생 계정의 저장을 거부한다', async () => {
    asTeacher(TEACHER_X);
    const request = () => json({ feedback: '잘했어요!' });
    expect((await call(saveFeedback(request(), feedbackParams(STUDENT_C)))).status).toBe(403);
    expect((await call(saveFeedback(request(), feedbackParams(STUDENT_OFF)))).status).toBe(403);
    expect((await call(saveFeedback(request(), feedbackParams(STUDENT_A, NEXT_WEEK)))).status).toBe(400);
    expect((await call(saveFeedback(json({ feedback: '   ' }), feedbackParams(STUDENT_A)))).status).toBe(400);
    asStudent(STUDENT_A);
    expect((await call(saveFeedback(request(), feedbackParams(STUDENT_A)))).status).toBe(401);
    expect(h.db.rows('weekly_growth_feedback')).toHaveLength(0);
  });
});
