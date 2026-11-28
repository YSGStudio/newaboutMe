/**
 * 이번 주 나의 성장 — 추천 계산(PRD R11·R13·R14·R23·R24). 순수 함수만 둔다.
 *
 * 같은 행동이 여러 묶음에 걸리면 한 번만 보이게 한다. 행동에 묶인 목표는 behaviorId로,
 * 직접 쓴 목표는 글자로 같은지 본다(goalKey).
 */
import type { GoalDraft, GrowthBehavior, GrowthCategory, WeekRecord } from '@/lib/growth/types';

export const MAX_LAST_WEEK_RECOMMENDATIONS = 3;
export const MAX_CHIPS_PER_KIND = 3;

export function goalKey(goal: { behaviorId: string | null; goalText: string }) {
  return goal.behaviorId ? `b:${goal.behaviorId}` : `t:${goal.goalText.trim()}`;
}

function dedupe<T>(items: T[], key: (item: T) => string) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const k = key(item);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const activeOnly = (behaviors: GrowthBehavior[]) => behaviors.filter((b) => b.isActive);

/** 응답이 value인 켜진 행동(문항 순서대로). */
function behaviorsWith(record: WeekRecord, behaviors: GrowthBehavior[], value: string) {
  return activeOnly(behaviors).filter((b) => record.responses[b.id] === value);
}

/** 목표를 지금의 문항 문장으로 다시 만든다 — 교사가 목표 문장을 고쳤으면 새 문장을 쓴다. */
function goalFromBehavior(behavior: GrowthBehavior, source: GoalDraft['source']): GoalDraft {
  return { behaviorId: behavior.id, goalText: behavior.goalText, source };
}

/** 영역별 추천 목표(R11). 켜진 문항만, 영역 순서대로. */
export function categoryRecommendations(categories: GrowthCategory[], behaviors: GrowthBehavior[]) {
  return [...categories]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((category) => ({
      category,
      goals: activeOnly(behaviors)
        .filter((b) => b.categoryId === category.id)
        .map((b) => goalFromBehavior(b, 'recommended')),
    }))
    .filter((group) => group.goals.length > 0);
}

/** "지난주를 돌아보고 추천해요"(R13): 더 노력하고 싶어요 목표 → 거의 하지 않았어요 행동, 최대 3개. */
export function lastWeekRecommendations(lastWeek: WeekRecord | null, behaviors: GrowthBehavior[]): GoalDraft[] {
  if (!lastWeek) return [];
  const byId = new Map(behaviors.map((b) => [b.id, b]));
  const fromGoals = lastWeek.goals
    .filter((g) => g.selfCheck === 'try_more')
    .map((g): GoalDraft => {
      const behavior = g.behaviorId ? byId.get(g.behaviorId) : undefined;
      return behavior && behavior.isActive
        ? goalFromBehavior(behavior, 'recommended')
        : { behaviorId: null, goalText: g.goalText, source: 'recommended' };
    });
  const fromResponses = behaviorsWith(lastWeek, behaviors, 'rarely').map((b) => goalFromBehavior(b, 'recommended'));
  return dedupe([...fromGoals, ...fromResponses], goalKey).slice(0, MAX_LAST_WEEK_RECOMMENDATIONS);
}

/** "지난주 목표 다시 하기"(R14). */
export function repeatLastWeekGoals(lastWeek: WeekRecord | null): GoalDraft[] {
  if (!lastWeek) return [];
  return lastWeek.goals.map((g) => ({ behaviorId: g.behaviorId, goalText: g.goalText, source: 'repeat_last_week' as const }));
}

/** 목표를 성찰 칩 문장으로 — 행동에 묶인 목표는 행동 문장 그대로, 직접 쓴 목표는 목표 글 그대로. */
function goalSentence(goal: WeekRecord['goals'][number], byId: Map<string, GrowthBehavior>) {
  const behavior = goal.behaviorId ? byId.get(goal.behaviorId) : undefined;
  return behavior ? behavior.statement : goal.goalText;
}

/** 성찰일기 추천 칩(R23). 후보가 없으면 빈 배열 — 화면은 칩 칸을 그리지 않는다. */
export function reflectionChips(record: WeekRecord, behaviors: GrowthBehavior[]) {
  const byId = new Map(behaviors.map((b) => [b.id, b]));
  const sentences = (behaviorValue: string, goalValue: string) =>
    dedupe(
      [
        ...behaviorsWith(record, behaviors, behaviorValue).slice(0, MAX_CHIPS_PER_KIND).map((b) => b.statement),
        ...record.goals.filter((g) => g.selfCheck === goalValue).map((g) => goalSentence(g, byId)),
      ],
      (s) => s,
    );
  const improve = sentences('rarely', 'try_more');
  return { best: sentences('often', 'well'), improve, next: improve };
}

export type RecommendationGroup = { key: 'try_more' | 'keep'; title: string; goals: GoalDraft[] };

/** 다음 주 목표 추천(R24): 더 노력하고 싶은 행동 → 잘하고 있는 행동 계속하기. 묶음 사이 중복 없음. */
export function nextWeekRecommendations(record: WeekRecord, behaviors: GrowthBehavior[]): RecommendationGroup[] {
  const byId = new Map(behaviors.map((b) => [b.id, b]));
  const fromGoal = (g: WeekRecord['goals'][number]): GoalDraft => {
    const behavior = g.behaviorId ? byId.get(g.behaviorId) : undefined;
    return behavior && behavior.isActive
      ? goalFromBehavior(behavior, 'recommended')
      : { behaviorId: null, goalText: g.goalText, source: 'recommended' };
  };

  const tryMore = [
    ...record.goals.filter((g) => g.selfCheck === 'try_more').map(fromGoal),
    ...behaviorsWith(record, behaviors, 'rarely').map((b) => goalFromBehavior(b, 'recommended')),
  ];
  const keep = [
    ...behaviorsWith(record, behaviors, 'often').map((b) => goalFromBehavior(b, 'recommended')),
    ...record.goals.filter((g) => g.selfCheck === 'well').map(fromGoal),
  ];

  const seen = new Set<string>();
  const take = (goals: GoalDraft[]) =>
    goals.filter((g) => {
      const k = goalKey(g);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });

  const groups: RecommendationGroup[] = [
    { key: 'try_more', title: '더 노력하고 싶은 행동', goals: take(tryMore) },
    { key: 'keep', title: '잘하고 있는 행동 계속하기', goals: take(keep) },
  ];
  return groups.filter((g) => g.goals.length > 0);
}
