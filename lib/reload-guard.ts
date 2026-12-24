/**
 * 새로고침 연타 막기 (2026-12-24).
 *
 * 새로고침을 누르고 있으면 화면이 열릴 때마다 학생 정보·뱃지·마음일기·설문을 다시 불러, 한 명이 1분에 수백 건을 보냈다.
 * 10초 안에 네 번째로 열린 화면부터는 잠깐 기다렸다 불러온다. 기다리는 사이 또 새로고침하면 요청 없이 끝난다.
 * 평소처럼 한두 번 새로고침할 때는 기다리지 않는다.
 */
const KEY = 'starlog:page-loads';
const WINDOW_MS = 10_000;
const FREE_LOADS = 3;
export const RELOAD_WAIT_MS = 2_000;

/** 이번 화면 열기를 적고, 기다려야 하는 시간(ms)을 돌려준다. */
export function noteReload(storage: Pick<Storage, 'getItem' | 'setItem'>, now = Date.now()): number {
  let loads: number[] = [];
  try {
    const saved: unknown = JSON.parse(storage.getItem(KEY) ?? '[]');
    if (Array.isArray(saved)) loads = saved.filter((at): at is number => typeof at === 'number' && at <= now && now - at < WINDOW_MS);
  } catch {
    // 깨진 값은 처음부터 다시 센다.
  }
  loads.push(now);
  storage.setItem(KEY, JSON.stringify(loads.slice(-(FREE_LOADS + 1))));
  return loads.length > FREE_LOADS ? RELOAD_WAIT_MS : 0;
}

export async function waitIfReloading(): Promise<void> {
  try {
    const wait = noteReload(window.sessionStorage);
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  } catch {
    // 저장소를 못 쓰는 브라우저에서는 그냥 불러온다.
  }
}
