/**
 * 이번 주 나의 성장 — 교사 화면용 요약과 "살펴볼 학생" 판정. 순수 함수만 둔다(화면·서버 공용).
 *
 * 학급 전체 요약·살펴볼 학생 판정은 교사 화면에서만 쓴다(학생은 자기 점수만 본다).
 * 점수 규칙은 lib/growth/scoring.ts 한 곳 — 🌟 3 · 🙂 2 · 🌱 1, ➖와 미응답은 빼고 평균.
 */
import { averageScore, categoryAverages } from '@/lib/growth/scoring';
import {
  BEHAVIOR_RESPONSES,
  GOAL_SELF_CHECKS,
  type BehaviorResponse,
  type GoalSelfCheck,
  type GrowthBehavior,
  type GrowthStatus,
  type WeekRecord,
} from '@/lib/growth/types';

/** 판정 기준값 — 대시보드 안내 문구와 계산이 같은 숫자를 쓴다. */
export const GROWTH_WATCH_RULES = {
  /** 가장 최근 자기평가 전체 평균이 이 값 이하이면 "성장 점수 낮음" (3점 만점) */
  lowAverage: 1.5,
} as const;

export const SCORE_MAX = 3;

export type GrowthSummary = {
  status: GrowthStatus | 'none';
  goalCount: number;
  /** 응답한 문항 수 / 그 주에 켜진 문항 수 */
  answered: number;
  total: number;
  counts: Record<BehaviorResponse, number>;
  selfChecks: Record<GoalSelfCheck, number>;
  /** 전체 평균(1~3). 셀 응답이 없으면 null */
  overall: number | null;
  /** categoryId → 평균(1~3) 또는 null */
  categories: Record<number, number | null>;
};

const zero = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;

/** 한 학생의 한 주를 숫자로 요약한다. record가 없으면 아무것도 안 한 주다. */
export function summarizeWeek(record: WeekRecord | null, behaviors: GrowthBehavior[]): GrowthSummary {
  const active = behaviors.filter((b) => b.isActive);
  const counts = zero(BEHAVIOR_RESPONSES);
  const selfChecks = zero(GOAL_SELF_CHECKS);
  if (!record) {
    return { status: 'none', goalCount: 0, answered: 0, total: active.length, counts, selfChecks, overall: null, categories: {} };
  }
  const known = new Set(behaviors.map((b) => b.id));
  const responses = Object.entries(record.responses).filter(([id]) => known.has(id));
  responses.forEach(([, r]) => (counts[r] += 1));
  record.goals.forEach((g) => g.selfCheck && (selfChecks[g.selfCheck] += 1));
  return {
    status: record.goals.length > 0 || record.status !== 'goals_set' ? record.status : 'none',
    goalCount: record.goals.length,
    answered: responses.length,
    total: active.length,
    counts,
    selfChecks,
    overall: averageScore(responses.map(([, r]) => r)),
    categories: categoryAverages(behaviors, record.responses),
  };
}

export type GrowthWatchCode = 'growth_low' | 'growth_missing';

/**
 * 나의 성장에서 살펴볼 이유.
 * - growth_low: 가장 최근 자기평가(이번 주에 응답이 있으면 이번 주, 아니면 지난주) 평균이 기준 이하
 * - growth_missing: 지난주 성찰을 시작해 놓고(목표를 정했거나 체크를 시작함) 끝내지 못함
 *   (처음 켠 주에 모두가 걸리지 않도록, 아예 시작하지 않은 학생은 보지 않는다)
 */
export function growthWatchReasons(current: GrowthSummary, last: GrowthSummary): GrowthWatchCode[] {
  const reasons: GrowthWatchCode[] = [];
  const latest = current.answered > 0 ? current : last;
  if (latest.overall !== null && latest.overall <= GROWTH_WATCH_RULES.lowAverage) reasons.push('growth_low');
  if (last.status !== 'none' && last.status !== 'completed') reasons.push('growth_missing');
  return reasons;
}

/** 평균(1~3)을 막대 폭 %로. 1점이면 0%가 아니라 33% — "거의 안 함"도 응답이라 비어 보이지 않게. */
export const scorePercent = (score: number | null) => (score === null ? 0 : Math.round((score / SCORE_MAX) * 100));

export const formatScore = (score: number | null) => (score === null ? '—' : score.toFixed(1));
