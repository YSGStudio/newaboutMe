/**
 * 이번 주 성장로그 — 화면·라우트가 함께 쓰는 타입과 고정 문구.
 *
 * 응답 값·돌아보기 값은 DB check 제약(20261129_weekly_growth.sql)과 같은 목록이다.
 * 학생도 자기 점수(3·2·1점, 영역 평균)를 본다 — PRD R29를 사용자 요청으로 바꿈(2026-11-29).
 * 다른 학생의 점수·순위는 여전히 학생 화면에 나오지 않는다. 점수 계산은 lib/growth/scoring.ts 한 곳.
 */

export const BEHAVIOR_RESPONSES = ['often', 'sometimes', 'rarely', 'no_chance'] as const;
export type BehaviorResponse = (typeof BEHAVIOR_RESPONSES)[number];

export const GOAL_SELF_CHECKS = ['well', 'some', 'try_more', 'no_chance'] as const;
export type GoalSelfCheck = (typeof GOAL_SELF_CHECKS)[number];

export const GOAL_SOURCES = ['recommended', 'custom', 'repeat_last_week', 'carried_from_reflection'] as const;
export type GoalSource = (typeof GOAL_SOURCES)[number];

export const GROWTH_STATUSES = ['goals_set', 'reflecting', 'completed'] as const;
export type GrowthStatus = (typeof GROWTH_STATUSES)[number];

/** 완료 라우트가 "다음 주 목표가 이미 있어요"로 멈출 때 돌려주는 code(409). */
export const NEXT_GOALS_EXIST = 'NEXT_GOALS_EXIST';

export const MIN_GOALS = 1;
export const MAX_GOALS = 3;
export const MAX_GOAL_LENGTH = 50;
export const MAX_REFLECTION_LENGTH = 300;
export const MAX_STATEMENT_LENGTH = 80;

/**
 * 행동 자기평가 선택지 — 기획서 문장 그대로.
 * score는 학생 화면에도 보여 준다(2026-11-29 사용자 요청: 학생이 자기 점수를 체크). 계산은 lib/growth/scoring.ts와 같은 값.
 */
export const RESPONSE_OPTIONS: { value: BehaviorResponse; icon: string; label: string; score: number | null }[] = [
  { value: 'often', icon: '🌟', label: '자주 했어요', score: 3 },
  { value: 'sometimes', icon: '🙂', label: '가끔 했어요', score: 2 },
  { value: 'rarely', icon: '🌱', label: '거의 하지 않았어요', score: 1 },
  { value: 'no_chance', icon: '➖', label: '실천할 기회가 없었어요', score: null },
];

/** 목표 돌아보기 선택지 — 기획서 문장 그대로. */
export const SELF_CHECK_OPTIONS: { value: GoalSelfCheck; icon: string; label: string }[] = [
  { value: 'well', icon: '🌟', label: '잘 실천했어요' },
  { value: 'some', icon: '🙂', label: '조금 실천했어요' },
  { value: 'try_more', icon: '🌱', label: '더 노력하고 싶어요' },
  { value: 'no_chance', icon: '➖', label: '실천할 기회가 없었어요' },
];

/** 성찰일기 질문 3개. */
export const REFLECTION_QUESTIONS = [
  { key: 'best', label: '이번 주에 가장 잘한 행동은 무엇인가요?' },
  { key: 'improve', label: '더 노력해야 할 행동은 무엇인가요?' },
  { key: 'next', label: '다음 주에 실천하고 싶은 행동은 무엇인가요?' },
] as const;
export type ReflectionKey = (typeof REFLECTION_QUESTIONS)[number]['key'];

export const STATUS_LABEL: Record<GrowthStatus | 'none', string> = {
  none: '아직 안 했어요',
  goals_set: '아직 안 했어요',
  reflecting: '하는 중이에요',
  completed: '다 했어요',
};

/**
 * 영역 색 — design.md §2.5 감정 팔레트 5쌍을 재사용한다(2026-11-29 승인, 새 색 없음).
 * 카드에 --growth-accent / --growth-soft로 넘긴다.
 */
export const CATEGORY_VISUAL: Record<string, { accent: string; soft: string }> = {
  learning: { accent: '#f59e0b', soft: '#fff7d6' },
  self_management: { accent: '#8b5cf6', soft: '#f3efff' },
  communication: { accent: '#14b8a6', soft: '#eafbf7' },
  challenge: { accent: '#3b82f6', soft: '#edf6ff' },
  mind: { accent: '#ec4899', soft: '#fff0f6' },
};

export type GrowthCategory = { id: number; code: string; name: string; icon: string; sortOrder: number };

export type GrowthBehavior = {
  id: string;
  categoryId: number;
  statement: string;
  goalText: string;
  sortOrder: number;
  isActive: boolean;
  /** 기본 문항에서 복사한 것이면 true. 교사가 추가한 문항은 false. */
  isDefault: boolean;
};

export type WeeklyGoal = {
  id: string;
  behaviorId: string | null;
  goalText: string;
  source: GoalSource;
  sortOrder: number;
  selfCheck: GoalSelfCheck | null;
};

export type WeeklyReflection = { best: string; improve: string; next: string };

export type WeekRecord = {
  id: string;
  weekStart: string;
  status: GrowthStatus;
  currentStep: number;
  completedAt: string | null;
  goals: WeeklyGoal[];
  /** behaviorId → 응답. 미응답 문항은 키가 없다. */
  responses: Record<string, BehaviorResponse>;
  reflection: WeeklyReflection;
};

/** 목표를 새로 고를 때 화면이 보내는 모양(저장 전). */
export type GoalDraft = {
  id?: string;
  behaviorId: string | null;
  goalText: string;
  source: GoalSource;
};

// ── 학생 API 응답 모양 (app/api/growth/**) ──

export const MAX_GROWTH_FEEDBACK_LENGTH = 1000;

export type GrowthMeResponse = {
  weekStart: string;
  weekLabel: string;
  lastWeekStart: string;
  lastWeekLabel: string;
  categories: GrowthCategory[];
  behaviors: GrowthBehavior[];
  current: WeekRecord | null;
  lastWeek: WeekRecord | null;
  currentFeedback: string | null;
  lastWeekFeedback: string | null;
  /** 지난주 성찰을 아직 끝내지 못했고 오늘(월요일)까지 고칠 수 있는지(R28). */
  lastWeekEditable: boolean;
};

export type GrowthWeekResponse = {
  weekStart: string;
  weekLabel: string;
  nextWeekLabel: string;
  editable: boolean;
  categories: GrowthCategory[];
  behaviors: GrowthBehavior[];
  record: WeekRecord | null;
  nextWeekGoals: WeeklyGoal[];
  feedback: string | null;
};

export type GrowthHistoryResponse = {
  weeks: { weekStart: string; label: string; status: GrowthStatus | 'none'; goalCount: number; hasFeedback: boolean }[];
};
