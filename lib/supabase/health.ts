/**
 * Supabase가 밀리는지 지켜보는 자동 멈춤 장치 (2026-12-24).
 *
 * 별빛보드 때문에 Supabase가 멈추면 로그인·마음일기까지 함께 멈췄다(2026-12-03·12-04).
 * 최근 20초 안에 느리거나(4초 이상) 서버 오류인 데이터 요청이 3건 쌓이면 1분 동안 "바쁨"으로 본다.
 * 그동안 학생 별빛보드 요청은 DB에 닿기 전에 돌려보낸다(lib/starboard/actor.ts). 다른 기능은 막지 않는다.
 * 서버 인스턴스마다 따로 판단한다.
 */
export const SLOW_MS = 4_000;
const WINDOW_MS = 20_000;
const TRIP_COUNT = 3;
const REST_MS = 60_000;

let bad: number[] = [];
let busyUntil = 0;

export function recordSupabaseCall(elapsedMs: number, status: number | null, now = Date.now()) {
  // status가 null이면 응답을 받지 못한 요청이다. 호출한 쪽이 일찍 취소한 것은 느림으로만 가린다.
  if (elapsedMs < SLOW_MS && (status === null || status < 500)) return;
  bad = [...bad.filter((at) => now - at < WINDOW_MS), now];
  if (bad.length < TRIP_COUNT || now < busyUntil) return;
  busyUntil = now + REST_MS;
  bad = [];
  console.warn('[supabase] 응답이 밀려 학생 별빛보드를 1분 쉽니다.');
}

export const isSupabaseBusy = (now = Date.now()) => now < busyUntil;
