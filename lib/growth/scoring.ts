/**
 * 영역 평균(PRD R20) — 학생 화면에는 보이지 않고, 추천 순서와 2단계 그래프에만 쓴다.
 * often=3 · sometimes=2 · rarely=1. no_chance와 미응답은 분자·분모에서 모두 뺀다. 대상이 없으면 null.
 */
import type { BehaviorResponse } from '@/lib/growth/types';

const SCORE: Record<BehaviorResponse, number | null> = { often: 3, sometimes: 2, rarely: 1, no_chance: null };

/** 응답 목록의 평균. 미응답은 undefined/null로 넘긴다. */
export function averageScore(responses: (BehaviorResponse | null | undefined)[]): number | null {
  const scores = responses.map((r) => (r ? SCORE[r] : null)).filter((s): s is number => s !== null);
  if (scores.length === 0) return null;
  return scores.reduce((a, b) => a + b, 0) / scores.length;
}

/** 영역별 평균. behaviors는 그 학급의 (켜진) 문항, responses는 behaviorId → 응답. */
export function categoryAverages(
  behaviors: { id: string; categoryId: number }[],
  responses: Record<string, BehaviorResponse>,
): Record<number, number | null> {
  const byCategory = new Map<number, (BehaviorResponse | undefined)[]>();
  behaviors.forEach((b) => {
    const list = byCategory.get(b.categoryId) ?? [];
    list.push(responses[b.id]);
    byCategory.set(b.categoryId, list);
  });
  return Object.fromEntries(Array.from(byCategory, ([id, list]) => [id, averageScore(list)]));
}
