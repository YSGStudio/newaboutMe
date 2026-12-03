/**
 * 학생 댓글 AI 검사 호출(서버 전용). 판단 규칙과 안내 문구는 comment-check.ts에 있다.
 * 5초 안에 답이 없거나 실패하면 null(=AI 판단 없음)을 돌려주고, 라우트는 간단 검사 결과로 저장한다.
 */
import 'server-only';
import type OpenAI from 'openai';
import { getOpenAIClient } from '@/lib/ai/openaiClient';
import { AI_COMMENT_SYSTEM, buildAiCommentPrompt, parseAiVerdict, type CheckResult } from './comment-check';

const DEFAULT_MODEL = 'gpt-5.4-mini';

type ModelRequest = { model: string; system: string; user: string };
export type CallModel = (req: ModelRequest) => Promise<string>;

// 추론 모델(gpt-5 계열, o 계열)에만 추론 강도를 낮춰 보낸다
function supportsReasoningEffort(model: string) {
  return /^(gpt-5|gpt-6|o\d)/.test(model);
}

function openaiCaller(client: Pick<OpenAI, 'chat'> = getOpenAIClient()): CallModel {
  return async ({ model, system, user }) => {
    const completion = await client.chat.completions.create({
      model,
      store: false,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      response_format: { type: 'json_object' },
      max_completion_tokens: 4000,
      ...(supportsReasoningEffort(model) ? { reasoning_effort: 'low' as const } : {}),
    });
    const choice = completion.choices[0];
    if (!choice || choice.message.refusal) throw new Error('refusal');
    return choice.message.content ?? '';
  };
}

const TIMEOUT_MS = 5000;

export async function aiCheckComment(comment: string, cardTitle: string, callModel?: CallModel): Promise<CheckResult | null> {
  try {
    const call = callModel ?? openaiCaller();
    const text = await Promise.race([
      call({ model: process.env.OPENAI_MODEL || DEFAULT_MODEL, system: AI_COMMENT_SYSTEM, user: buildAiCommentPrompt(comment, cardTitle) }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS)),
    ]);
    return parseAiVerdict(text);
  } catch (e) {
    console.warn('[starboard] 댓글 AI 검사 건너뜀:', e instanceof Error ? e.message : e);
    return null;
  }
}
