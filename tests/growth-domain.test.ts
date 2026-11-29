/**
 * 이번 주 나의 성장 — 순수 함수 단위 테스트(PRD AC1 · AC4 · AC9 · AC13, R23).
 */
import { describe, expect, it } from 'vitest';
import { addDays, formatWeekLabel, getWeekStart, isWeekEditable, isWeekStart } from '@/lib/growth/week';
import { averageScore, categoryAverages } from '@/lib/growth/scoring';
import {
  categoryRecommendations,
  lastWeekRecommendations,
  nextWeekRecommendations,
  reflectionChips,
  repeatLastWeekGoals,
} from '@/lib/growth/recommend';
import { validateGoals } from '@/lib/growth/validation';
import type { GrowthBehavior, WeekRecord } from '@/lib/growth/types';

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const behavior = (n: number, categoryId: number, isActive = true): GrowthBehavior => ({
  id: uid(n),
  categoryId,
  statement: `행동${n}을 했어요.`,
  goalText: `행동${n} 하기`,
  sortOrder: n,
  isActive,
  isDefault: true,
});

const record = (over: Partial<WeekRecord> = {}): WeekRecord => ({
  id: uid(900),
  weekStart: '2026-11-23',
  status: 'reflecting',
  currentStep: 1,
  completedAt: null,
  goals: [],
  responses: {},
  reflection: { best: '', improve: '', next: '' },
  ...over,
});

describe('주차 계산 (AC1)', () => {
  it('서울 일요일 23:30은 그 주 월요일', () => {
    expect(getWeekStart('2026-11-29T23:30:00+09:00')).toBe('2026-11-23');
  });
  it('서울 월요일 00:00은 새 주', () => {
    expect(getWeekStart('2026-11-30T00:00:00+09:00')).toBe('2026-11-30');
  });
  it('UTC 입력(서울 11-30 00:30)도 서울 기준으로 계산', () => {
    expect(getWeekStart('2026-11-29T15:30:00Z')).toBe('2026-11-30');
  });
  it('월요일 판정과 날짜 더하기', () => {
    expect(isWeekStart('2026-11-23')).toBe(true);
    expect(isWeekStart('2026-11-24')).toBe(false);
    expect(isWeekStart('2026-02-30')).toBe(false);
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04');
  });
  it('주차 표시는 목요일이 속한 달로 센다', () => {
    expect(formatWeekLabel('2026-11-23')).toBe('11월 4주차 (11.23 ~ 11.29)');
    expect(formatWeekLabel('2026-11-30')).toBe('12월 1주차 (11.30 ~ 12.06)');
  });
});

describe('고칠 수 있는 주 (R27·R28 / AC17 규칙)', () => {
  const sunday = new Date('2026-11-29T20:00:00+09:00');
  const monday = new Date('2026-11-30T23:59:00+09:00');
  const tuesday = new Date('2026-12-01T00:00:00+09:00');
  it('이번 주는 완료 뒤에도 고칠 수 있다', () => {
    expect(isWeekEditable('2026-11-23', 'completed', sunday)).toBe(true);
  });
  it('지난주 미완료는 다음 주 월요일 23:59까지만', () => {
    expect(isWeekEditable('2026-11-23', 'reflecting', monday)).toBe(true);
    expect(isWeekEditable('2026-11-23', 'reflecting', tuesday)).toBe(false);
  });
  it('지난주 완료, 더 지난 주, 다음 주는 잠김', () => {
    expect(isWeekEditable('2026-11-23', 'completed', monday)).toBe(false);
    expect(isWeekEditable('2026-11-16', 'reflecting', monday)).toBe(false);
    expect(isWeekEditable('2026-12-07', null, monday)).toBe(false);
  });
});

describe('영역 평균 (AC9)', () => {
  it('[often, rarely, no_chance, 미응답] → 2.0', () => {
    expect(averageScore(['often', 'rarely', 'no_chance', undefined])).toBe(2);
  });
  it('[no_chance ×4] → null', () => {
    expect(averageScore(['no_chance', 'no_chance', 'no_chance', 'no_chance'])).toBeNull();
  });
  it('[sometimes ×4] → 2.0', () => {
    expect(averageScore(['sometimes', 'sometimes', 'sometimes', 'sometimes'])).toBe(2);
  });
  it('영역별로 나눠 계산', () => {
    const bs = [behavior(1, 1), behavior(2, 1), behavior(3, 2)];
    expect(categoryAverages(bs, { [uid(1)]: 'often', [uid(2)]: 'sometimes' })).toEqual({ 1: 2.5, 2: null });
  });
});

describe('목표 검증 (AC4)', () => {
  const g = (goalText: string) => ({ behaviorId: null, goalText, source: 'custom' as const });
  it('0개·4개 거부', () => {
    expect(validateGoals([])).toEqual({ ok: false, error: '목표를 1개 이상 정해 주세요.' });
    expect(validateGoals([g('가'), g('나'), g('다'), g('라')])).toEqual({ ok: false, error: '목표는 3개까지 정할 수 있어요.' });
  });
  it('51자·공백만 있는 목표 거부', () => {
    expect(validateGoals([g('가'.repeat(51))])).toMatchObject({ ok: false, error: '목표는 50자까지 쓸 수 있어요.' });
    expect(validateGoals([g('   ')])).toMatchObject({ ok: false, error: '목표를 써 주세요.' });
  });
  it('1~3개 통과, 앞뒤 공백 제거, 50자 허용', () => {
    expect(validateGoals([g('  책 읽기  ')])).toEqual({ ok: true, goals: [g('책 읽기')] });
    expect(validateGoals([g('가'.repeat(50)), g('나'), g('다')]).ok).toBe(true);
  });
  it('같은 목표 두 번은 거부', () => {
    expect(validateGoals([g('책 읽기'), g('책 읽기 ')]).ok).toBe(false);
  });
});

describe('추천', () => {
  const bs = [behavior(1, 1), behavior(2, 1), behavior(3, 2), behavior(4, 2), behavior(5, 3, false)];

  it('영역별 추천은 켜진 문항만', () => {
    const groups = categoryRecommendations(
      [
        { id: 1, code: 'learning', name: '학습', icon: '📚', sortOrder: 1 },
        { id: 3, code: 'communication', name: '소통', icon: '🤝', sortOrder: 3 },
      ],
      bs,
    );
    expect(groups.map((g) => g.category.id)).toEqual([1]);
    expect(groups[0].goals.map((g) => g.goalText)).toEqual(['행동1 하기', '행동2 하기']);
  });

  it('지난주 추천 (AC5): try_more 목표 1개 + rarely 행동 2개, 최대 3개', () => {
    const last = record({
      goals: [
        { id: uid(10), behaviorId: null, goalText: '물 마시기', source: 'custom', sortOrder: 0, selfCheck: 'try_more' },
        { id: uid(11), behaviorId: uid(1), goalText: '행동1 하기', source: 'recommended', sortOrder: 1, selfCheck: 'well' },
      ],
      responses: { [uid(2)]: 'rarely', [uid(3)]: 'rarely', [uid(4)]: 'rarely', [uid(1)]: 'often' },
    });
    const recs = lastWeekRecommendations(last, bs);
    expect(recs.map((r) => r.goalText)).toEqual(['물 마시기', '행동2 하기', '행동3 하기']);
    expect(repeatLastWeekGoals(last).map((r) => [r.goalText, r.source])).toEqual([
      ['물 마시기', 'repeat_last_week'],
      ['행동1 하기', 'repeat_last_week'],
    ]);
    expect(lastWeekRecommendations(null, bs)).toEqual([]);
  });

  it('성찰 칩 (R23): often → 질문1, rarely → 질문2·3, 후보 없으면 빈 배열', () => {
    const rec = record({
      goals: [{ id: uid(10), behaviorId: uid(3), goalText: '행동3 하기', source: 'recommended', sortOrder: 0, selfCheck: 'well' }],
      responses: { [uid(1)]: 'often', [uid(2)]: 'rarely' },
    });
    const chips = reflectionChips(rec, bs);
    expect(chips.best).toEqual(['행동1을 했어요.', '행동3을 했어요.']);
    expect(chips.improve).toEqual(['행동2을 했어요.']);
    expect(chips.next).toEqual(chips.improve);
    expect(reflectionChips(record(), bs)).toEqual({ best: [], improve: [], next: [] });
  });

  it('다음 주 추천 (AC13): 노력 묶음이 먼저, 중복 없음', () => {
    const rec = record({
      goals: [
        { id: uid(10), behaviorId: uid(1), goalText: '행동1 하기', source: 'recommended', sortOrder: 0, selfCheck: 'try_more' },
        { id: uid(11), behaviorId: uid(3), goalText: '행동3 하기', source: 'recommended', sortOrder: 1, selfCheck: 'well' },
      ],
      // uid(1)은 목표(try_more)와 응답(often)에 함께 걸린다 → 노력 묶음에만
      responses: { [uid(1)]: 'often', [uid(2)]: 'rarely', [uid(3)]: 'often', [uid(4)]: 'often' },
    });
    const groups = nextWeekRecommendations(rec, bs);
    expect(groups.map((g) => g.key)).toEqual(['try_more', 'keep']);
    expect(groups[0].goals.map((g) => g.behaviorId)).toEqual([uid(1), uid(2)]);
    expect(groups[1].goals.map((g) => g.behaviorId)).toEqual([uid(3), uid(4)]);
    const all = groups.flatMap((g) => g.goals.map((x) => x.behaviorId));
    expect(new Set(all).size).toBe(all.length);
  });
});

import { growthWatchReasons, scorePercent, summarizeWeek, GROWTH_WATCH_RULES } from '@/lib/growth/insights';

describe('교사 요약 · 살펴볼 학생 (insights)', () => {
  const bs = [behavior(1, 1), behavior(2, 1), behavior(3, 2), behavior(4, 2, false)];

  it('요약: 응답 수·분포·전체/영역 평균, 기록 없음은 none', () => {
    const rec = record({
      goals: [{ id: uid(10), behaviorId: null, goalText: 'x', source: 'custom', sortOrder: 0, selfCheck: 'well' }],
      responses: { [uid(1)]: 'often', [uid(2)]: 'rarely', [uid(3)]: 'no_chance' },
    });
    const s = summarizeWeek(rec, bs);
    expect(s).toMatchObject({ status: 'reflecting', goalCount: 1, answered: 3, total: 3, overall: 2 });
    expect(s.counts).toEqual({ often: 1, sometimes: 0, rarely: 1, no_chance: 1 });
    expect(s.categories).toEqual({ 1: 2, 2: null });
    expect(s.selfChecks.well).toBe(1);
    expect(summarizeWeek(null, bs)).toMatchObject({ status: 'none', answered: 0, overall: null });
  });

  it('점수 낮음: 이번 주 응답이 있으면 이번 주, 없으면 지난주 평균으로', () => {
    // 지난주 자리에 쓰는 기록은 완료 상태로 둔다 — 미완료면 '성찰 못 끝냄'도 함께 걸린다.
    const low = summarizeWeek(record({ status: 'completed', responses: { [uid(1)]: 'rarely', [uid(2)]: 'sometimes' } }), bs); // 1.5
    const high = summarizeWeek(record({ status: 'completed', responses: { [uid(1)]: 'often' } }), bs);
    const none = summarizeWeek(null, bs);
    expect(low.overall).toBe(GROWTH_WATCH_RULES.lowAverage);
    expect(growthWatchReasons(low, high)).toEqual(['growth_low']);
    expect(growthWatchReasons(none, low)).toEqual(['growth_low']);
    expect(growthWatchReasons(high, low)).toEqual([]);
  });

  it('성찰 못 끝냄: 지난주에 시작하고 완료하지 않은 학생만 (처음 켠 주에는 아무도 안 걸림)', () => {
    const goal = { id: uid(10), behaviorId: null, goalText: 'x', source: 'custom' as const, sortOrder: 0, selfCheck: null };
    const none = summarizeWeek(null, bs);
    const lastOpen = summarizeWeek(record({ status: 'goals_set', goals: [goal] }), bs);
    const lastDone = summarizeWeek(record({ status: 'completed', goals: [goal] }), bs);
    expect(growthWatchReasons(none, lastOpen)).toEqual(['growth_missing']);
    expect(growthWatchReasons(none, lastDone)).toEqual([]);
    expect(growthWatchReasons(none, none)).toEqual([]);
    // 목표 없이 체크만 시작한 지난주도 '못 끝냄'
    const lastStarted = summarizeWeek(record({ status: 'reflecting', responses: { [uid(1)]: 'often' } }), bs);
    expect(growthWatchReasons(none, lastStarted)).toEqual(['growth_missing']);
  });

  it('막대 폭', () => {
    expect([scorePercent(3), scorePercent(1.5), scorePercent(null)]).toEqual([100, 50, 0]);
  });
});
