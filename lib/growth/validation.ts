/**
 * 이번 주 나의 성장 — 입력 검증. 라우트와 화면이 같은 규칙을 쓴다.
 * 문구는 학생이 보는 해요체다. 교사 설정 검증은 교사 화면 문체(명사형)로 따로 둔다.
 */
import { z } from 'zod';
import {
  BEHAVIOR_RESPONSES,
  GOAL_SELF_CHECKS,
  GOAL_SOURCES,
  MAX_GOAL_LENGTH,
  MAX_GOALS,
  MAX_REFLECTION_LENGTH,
  MAX_STATEMENT_LENGTH,
  MIN_GOALS,
  type GoalDraft,
} from '@/lib/growth/types';
import { goalKey } from '@/lib/growth/recommend';

const uuid = z.string().uuid();

export const goalDraftSchema = z.object({
  id: uuid.optional(),
  behaviorId: uuid.nullable(),
  goalText: z
    .string()
    .transform((s) => s.trim())
    .pipe(
      z
        .string()
        .min(1, '목표를 써 주세요.')
        .max(MAX_GOAL_LENGTH, `목표는 ${MAX_GOAL_LENGTH}자까지 쓸 수 있어요.`),
    ),
  source: z.enum(GOAL_SOURCES),
});

export const goalListSchema = z
  .array(goalDraftSchema)
  .min(MIN_GOALS, '목표를 1개 이상 정해 주세요.')
  .max(MAX_GOALS, `목표는 ${MAX_GOALS}개까지 정할 수 있어요.`)
  .refine((goals) => new Set(goals.map(goalKey)).size === goals.length, '같은 목표가 두 번 들어 있어요.');

/** 화면에서 저장 전에 부른다. 통과하면 다듬은(앞뒤 공백 뺀) 목표를 돌려준다. */
export function validateGoals(goals: GoalDraft[]): { ok: true; goals: GoalDraft[] } | { ok: false; error: string } {
  const parsed = goalListSchema.safeParse(goals);
  if (parsed.success) return { ok: true, goals: parsed.data };
  return { ok: false, error: parsed.error.issues[0]?.message ?? '목표를 다시 확인해 주세요.' };
}

export const saveGoalsSchema = z.object({ goals: goalListSchema });

const reflectionText = z.string().max(MAX_REFLECTION_LENGTH, `${MAX_REFLECTION_LENGTH}자까지 쓸 수 있어요.`);

/** 성찰 임시 저장 — 바뀐 칸만 보낸다. 값이 null이면 그 응답을 지운다(미응답으로 되돌림). */
export const saveReflectionSchema = z.object({
  step: z.number().int().min(1).max(4).optional(),
  responses: z.record(uuid, z.enum(BEHAVIOR_RESPONSES).nullable()).optional(),
  selfChecks: z.record(uuid, z.enum(GOAL_SELF_CHECKS).nullable()).optional(),
  reflection: z
    .object({ best: reflectionText.optional(), improve: reflectionText.optional(), next: reflectionText.optional() })
    .optional(),
});

export const completeSchema = z.object({
  /** 주간 목표를 쓰지 않으면(GROWTH_GOALS_ENABLED = false) 보내지 않는다. */
  nextGoals: goalListSchema.optional(),
  /** 다음 주 목표가 이미 있을 때 바꿔도 된다고 학생이 확인했는지(R26). */
  replace: z.boolean().default(false),
});

// ── 교사 설정 ──

const teacherText = (label: string, max: number) =>
  z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().min(1, `${label}을 입력해 주세요.`).max(max, `${label}은 ${max}자 이내로 입력해 주세요.`));

export const behaviorCreateSchema = z.object({
  classId: uuid,
  categoryId: z.number().int().min(1).max(5),
  statement: teacherText('행동 문장', MAX_STATEMENT_LENGTH),
  goalText: teacherText('목표 문장', MAX_GOAL_LENGTH),
});

export const behaviorPatchSchema = z
  .object({
    statement: teacherText('행동 문장', MAX_STATEMENT_LENGTH).optional(),
    goalText: teacherText('목표 문장', MAX_GOAL_LENGTH).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, '바꿀 내용이 없습니다.');
