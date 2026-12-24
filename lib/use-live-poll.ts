'use client';

/**
 * useLivePoll — 교사 화면용 자동 갱신(2026-12-24).
 *
 * 학생이 기록을 남기면 방송을 듣고 1초쯤 뒤에 다시 읽는다. 수업 중에 방송이 이어져도 15초에 한 번을 넘지 않는다.
 * 방송을 듣는 동안 주기 확인은 3분마다의 안전장치로만 돌고, 끊기면 예전처럼 15초마다 읽는다.
 * (예전에는 아무도 쓰지 않는 시간에도 화면이 열려 있으면 15초마다 DB를 여러 번 읽었다.)
 */
import usePoll from '@/lib/use-poll';
import useClassSignal from '@/lib/use-class-signal';
import type { WorkSignal } from '@/lib/class-channel';

const OFFLINE_INTERVAL_MS = 15_000;
const LIVE_INTERVAL_MS = 180_000;
const SIGNAL_SPREAD_MS = 1_000;
const SIGNAL_MIN_GAP_MS = 15_000;

export default function useLivePoll(
  refresh: () => Promise<unknown> | unknown,
  { classId, signals, enabled, busy = false }: { classId: string; signals: readonly WorkSignal[]; enabled: boolean; busy?: boolean },
) {
  const live = useClassSignal(enabled ? classId : '', signals, refresh, { spreadMs: SIGNAL_SPREAD_MS, minGapMs: SIGNAL_MIN_GAP_MS, busy, syncOnJoin: true });
  usePoll(refresh, { enabled, busy, intervalMs: live ? LIVE_INTERVAL_MS : OFFLINE_INTERVAL_MS });
}
