/**
 * 학급 설정이 바뀌었다고 그 학급 학생 화면에 알리는 방송 (2026-12-24, Supabase Realtime Broadcast).
 *
 * 학생 화면은 설정이 바뀌었는지 60~75초마다(별빛메일 탭은 10초마다) 물었다. 이제 바뀔 때만 알려 주고, 묻는 것은 안전장치로 남긴다.
 * 채널은 누구나 들을 수 있으므로 **내용은 싣지 않는다** — 받은 화면이 자기 세션으로 다시 읽는다(lib/use-class-signal.ts).
 * 방송이 실패해도 설정 저장은 그대로 성공이다. 놓친 화면은 안전장치 확인 때 따라온다.
 */
import 'server-only';
import { serverEnv } from '@/lib/env.server';
import { CLASS_SETTINGS_EVENT, classChannel } from '@/lib/class-channel';

export async function notifyClassSettings(classId: string): Promise<void> {
  try {
    const res = await fetch(`${serverEnv.supabaseUrl}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: serverEnv.supabaseServiceRoleKey,
        Authorization: `Bearer ${serverEnv.supabaseServiceRoleKey}`,
      },
      body: JSON.stringify({ messages: [{ topic: classChannel(classId), event: CLASS_SETTINGS_EVENT, payload: {}, private: false }] }),
      cache: 'no-store',
      signal: AbortSignal.timeout(2_000),
    });
    if (!res.ok) console.warn('[class-signal] 방송 실패:', res.status);
  } catch (e) {
    console.warn('[class-signal] 방송 실패:', (e as Error).name);
  }
}
