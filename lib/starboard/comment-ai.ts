/**
 * 학생 댓글 AI 검사 호출(서버 전용). 판단 규칙과 안내 문구는 comment-check.ts에 있다.
 * 모둠 프로젝트의 OpenAI 호출부(openaiCaller, store: false)를 그대로 쓴다.
 * 5초 안에 답이 없거나 실패하면 null(=AI 판단 없음)을 돌려주고, 라우트는 간단 검사 결과로 저장한다.
 */
import 'server-only';
import { DEFAULT_MODEL, openaiCaller, type CallModel } from '@/lib/group-project/aiTasks';
import { AI_COMMENT_SYSTEM, buildAiCommentPrompt, parseAiVerdict, type CheckResult } from './comment-check';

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
