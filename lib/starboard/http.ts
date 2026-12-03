import { NextResponse } from 'next/server';
import { friendlyDbError } from './errors';

export const jsonError = (error: string, status: number) => NextResponse.json({ error }, { status });

/** 대상을 볼 수 없거나 없는 경우. 존재 여부를 드러내지 않도록 문구를 하나로 쓴다. */
export const notFoundResponse = () => jsonError('찾을 수 없어요', 404);

export const forbiddenResponse = (message = '권한이 없어요') => jsonError(message, 403);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string) => UUID_RE.test(s);

/** 본문 JSON. 깨진 본문은 빈 객체로 본다(각 라우트가 필드를 검증한다). */
export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const body = await req.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

/** DB 오류 → 사용자 문구(원본 friendlyDbError). 알아보지 못한 오류는 원문을 숨기고 로그에만 남긴다. */
export function dbFail(error: { message: string; code?: string }, status = 400) {
  const text = friendlyDbError(error.message);
  if (text.startsWith('저장하지 못했습니다')) {
    console.error('[starboard] DB 오류:', error.code, error.message);
    return jsonError(text, 500);
  }
  return jsonError(text, status);
}
