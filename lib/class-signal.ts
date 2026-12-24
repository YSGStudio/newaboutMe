/**
 * 학급에서 무언가 바뀌었다고 열려 있는 화면에 알리는 방송 (2026-12-24, Supabase Realtime Broadcast).
 *
 * 화면들은 바뀐 것이 없어도 15~75초마다 다시 읽었다. 이제 바뀔 때만 알려 주고, 묻는 것은 안전장치로 남긴다.
 * 채널은 누구나 들을 수 있으므로 **내용은 싣지 않는다** — 받은 화면이 자기 세션으로 다시 읽는다(lib/use-class-signal.ts).
 * 방송이 실패해도 저장은 그대로 성공이다. 놓친 화면은 안전장치 확인 때 따라온다.
 */
import 'server-only';
import { serverEnv } from '@/lib/env.server';
import { classChannel, type ClassSignal } from '@/lib/class-channel';

/** 방송이 늦어져도 저장 응답을 이보다 오래 붙잡지 않는다. */
const TIMEOUT_MS = 1_000;

export async function notifyClass(classId: string, signal: ClassSignal): Promise<void> {
  try {
    const res = await fetch(`${serverEnv.supabaseUrl}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: serverEnv.supabaseServiceRoleKey,
        Authorization: `Bearer ${serverEnv.supabaseServiceRoleKey}`,
      },
      body: JSON.stringify({ messages: [{ topic: classChannel(classId, signal), event: signal, payload: {}, private: false }] }),
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) console.warn('[class-signal] 방송 실패:', res.status);
  } catch (e) {
    console.warn('[class-signal] 방송 실패:', (e as Error).name);
  }
}
