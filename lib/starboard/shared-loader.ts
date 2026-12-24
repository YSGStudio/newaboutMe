/**
 * 한 번 읽어 여럿이 나눠 쓰기 (2026-12-24).
 *
 * 반 전체가 같은 작업장을 거의 같은 순간 받으므로, 서버 인스턴스마다 짧게 기억해 두고 DB는 한 번만 읽는다.
 *   - 기억한 값이 ttlMs보다 젊으면 그대로 준다. 읽는 중이면 그 결과를 함께 기다린다.
 *   - fresh(방금 바뀐 내용이 꼭 들어 있어야 함)는 기억한 값도, 이미 시작한 읽기도 쓰지 않는다.
 *     대신 fresh끼리는 "다음 읽기" 하나를 함께 쓴다 — 20명이 동시에 저장해도 읽기는 겹치지 않고 이어서 돈다.
 * 실패는 기억하지 않는다. 인스턴스가 여럿이면 각자 한 번씩 읽는다.
 */
export type Loaded<T> = { value: T; /** 읽기를 시작한 시각(ms). 이 시각 전의 변경은 모두 들어 있다. */ at: number };

const MAX_ENTRIES = 200;

export function createSharedLoader<T>(load: (key: string) => Promise<T>, ttlMs: number, now: () => number = Date.now) {
  const cache = new Map<string, Loaded<T>>();
  const running = new Map<string, Promise<Loaded<T>>>();
  const queued = new Map<string, Promise<Loaded<T>>>();

  const start = (key: string): Promise<Loaded<T>> => {
    const at = now();
    const run = load(key)
      .then((value) => {
        if (cache.size >= MAX_ENTRIES && !cache.has(key)) cache.clear();
        const loaded = { value, at };
        cache.set(key, loaded);
        return loaded;
      })
      .finally(() => running.delete(key));
    running.set(key, run);
    return run;
  };

  return async function get(key: string, opts: { fresh?: boolean; accept?: (value: T) => boolean } = {}): Promise<Loaded<T>> {
    const hit = cache.get(key);
    const fresh = opts.fresh || Boolean(hit && opts.accept && !opts.accept(hit.value));
    if (!fresh && hit && now() - hit.at < ttlMs) return hit;
    const current = running.get(key);
    if (!current) return start(key);
    if (!fresh) return current;
    const waiting = queued.get(key);
    if (waiting) return waiting;
    const next = current.then(() => {}, () => {}).then(() => {
      queued.delete(key);
      return start(key);
    });
    queued.set(key, next);
    return next;
  };
}
