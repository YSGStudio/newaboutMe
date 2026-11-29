/**
 * 성장로그 — 한 학생의 기간 요약(성장리포트 상세 창 · PDF · AI 성장 리포트가 함께 쓴다).
 *
 * 기간 안의 주차(월요일 기준) 기록을 모아
 * - 주차별: 상태, 체크 수, 전체·영역 평균, 성찰일기
 * - 기간 전체: 참여 주 수, 완료 주 수, 전체·영역 평균
 * - 기간 동안 평균이 높았던 행동(강점) / 낮았던 행동(노력할 점)
 * 을 만든다. 점수 규칙은 lib/growth/scoring.ts 한 곳(🌟3 · 🙂2 · 🌱1, ➖·미응답 제외).
 *
 * 서버 전용 — 호출하는 쪽이 교사의 담당 학생인지 먼저 확인해야 한다(requireTeacherStudent).
 */
import 'server-only';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { addDays, formatWeekLabel, getWeekStart } from '@/lib/growth/week';
import { averageScore } from '@/lib/growth/scoring';
import { summarizeWeek } from '@/lib/growth/insights';
import { loadBehaviorsForRecords, loadCategories, loadWeekRecords } from '@/lib/growth/server';
import type { BehaviorResponse, GrowthCategory, GrowthStatus, WeeklyReflection } from '@/lib/growth/types';

/** 강점·노력할 점으로 뽑는 기준과 개수 */
const STRENGTH_MIN = 2.5;
const STRUGGLE_MAX = 1.5;
const MAX_HIGHLIGHTS = 3;

export type GrowthLogWeek = {
  weekStart: string;
  label: string;
  status: GrowthStatus | 'none';
  answered: number;
  total: number;
  overall: number | null;
  categories: Record<number, number | null>;
  reflection: WeeklyReflection;
};

export type GrowthLogReport = {
  /** 학급에서 성장로그를 켰는지 — 꺼져 있어도 예전 기록이 있으면 보여 준다. */
  enabled: boolean;
  categories: GrowthCategory[];
  /** 기록이 있는 주만, 오래된 주부터 */
  weeks: GrowthLogWeek[];
  summary: {
    weekCount: number;
    completedCount: number;
    overall: number | null;
    categories: Record<number, number | null>;
  };
  /** 기간 평균이 높았던 행동 문장(최대 3개) */
  strengths: string[];
  /** 기간 평균이 낮았던 행동 문장(최대 3개) */
  struggles: string[];
};

/** startDate~endDate(YYYY-MM-DD)에 걸친 월요일들. 아직 오지 않은 주는 뺀다. */
export function weekStartsBetween(startDate: string, endDate: string): string[] {
  const out: string[] = [];
  const current = getWeekStart();
  const last = getWeekStart(`${endDate}T12:00:00+09:00`);
  for (let w = getWeekStart(`${startDate}T12:00:00+09:00`); w <= last && w <= current; w = addDays(w, 7)) out.push(w);
  return out;
}

export async function buildStudentGrowthLog(
  studentId: string,
  classId: string,
  startDate: string,
  endDate: string,
): Promise<GrowthLogReport> {
  const [classRes, categories, recordsByWeek] = await Promise.all([
    supabaseAdmin.from('classes').select('growth_enabled').eq('id', classId).maybeSingle(),
    loadCategories(),
    loadWeekRecords(studentId, weekStartsBetween(startDate, endDate)),
  ]);
  if (classRes.error) throw classRes.error;
  const records = [...recordsByWeek.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  const behaviors = records.length ? await loadBehaviorsForRecords(classId, records) : [];
  const known = new Set(behaviors.map((b) => b.id));

  const weeks: GrowthLogWeek[] = records
    .map((record) => {
      const s = summarizeWeek(record, behaviors);
      return {
        weekStart: record.weekStart,
        label: formatWeekLabel(record.weekStart),
        status: s.status,
        answered: s.answered,
        total: s.total,
        overall: s.overall,
        categories: s.categories,
        reflection: record.reflection,
      };
    })
    // 목표만 미리 만들어 둔 빈 행처럼 아무것도 하지 않은 주는 뺀다.
    .filter((w) => w.answered > 0 || Object.values(w.reflection).some((t) => t.trim()));

  // 기간 전체 — 모든 주의 응답을 한데 모아 평균을 낸다(주 평균의 평균이 아니라 응답 기준).
  const allResponses: { behaviorId: string; response: BehaviorResponse }[] = records.flatMap((r) =>
    Object.entries(r.responses)
      .filter(([id]) => known.has(id))
      .map(([behaviorId, response]) => ({ behaviorId, response })),
  );
  const byBehavior = new Map<string, BehaviorResponse[]>();
  allResponses.forEach(({ behaviorId, response }) => byBehavior.set(behaviorId, [...(byBehavior.get(behaviorId) ?? []), response]));

  const categoryOfBehavior = new Map(behaviors.map((b) => [b.id, b.categoryId]));
  const summaryCategories: Record<number, number | null> = {};
  categories.forEach((c) => {
    const list = allResponses.filter((r) => categoryOfBehavior.get(r.behaviorId) === c.id).map((r) => r.response);
    summaryCategories[c.id] = averageScore(list);
  });

  const behaviorAverages = behaviors
    .map((b) => ({ statement: b.statement, avg: averageScore(byBehavior.get(b.id) ?? []) }))
    .filter((x): x is { statement: string; avg: number } => x.avg !== null);
  const strengths = behaviorAverages
    .filter((x) => x.avg >= STRENGTH_MIN)
    .sort((a, b) => b.avg - a.avg)
    .slice(0, MAX_HIGHLIGHTS)
    .map((x) => x.statement);
  const struggles = behaviorAverages
    .filter((x) => x.avg <= STRUGGLE_MAX)
    .sort((a, b) => a.avg - b.avg)
    .slice(0, MAX_HIGHLIGHTS)
    .map((x) => x.statement);

  return {
    enabled: classRes.data?.growth_enabled === true,
    categories,
    weeks,
    summary: {
      weekCount: weeks.length,
      completedCount: weeks.filter((w) => w.status === 'completed').length,
      overall: averageScore(allResponses.map((r) => r.response)),
      categories: summaryCategories,
    },
    strengths,
    struggles,
  };
}
