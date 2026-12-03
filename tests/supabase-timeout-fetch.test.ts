/** 서버 Supabase 요청 제한 시간(lib/supabase/timeout-fetch.ts) */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { timeoutFetch } from '@/lib/supabase/timeout-fetch';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** 응답하지 않는 서버: signal이 끊길 때까지 기다린다 */
function hangingFetch() {
  return vi.fn((_input: unknown, init?: RequestInit) => new Promise<Response>((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
  }));
}

describe('timeoutFetch', () => {
  it('데이터 요청은 15초에 끊는다', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', hangingFetch());
    const p = timeoutFetch('https://x.supabase.co/rest/v1/sb_boards');
    const caught = p.catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(14_999);
    await vi.advanceTimersByTimeAsync(2);
    expect(((await caught) as Error).name).toBe('TimeoutError');
  });

  it('Storage 요청은 15초에는 끊지 않는다(60초)', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', hangingFetch());
    let settled = false;
    const p = timeoutFetch('https://x.supabase.co/storage/v1/object/b/p').catch(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(41_000);
    await p;
    expect(settled).toBe(true);
  });

  it('호출부 signal로 먼저 끊을 수 있다', async () => {
    vi.stubGlobal('fetch', hangingFetch());
    const ctrl = new AbortController();
    const p = timeoutFetch('https://x.supabase.co/rest/v1/a', { signal: ctrl.signal }).catch((e: Error) => e);
    ctrl.abort();
    expect(((await p) as Error).name).toBe('AbortError');
  });

  it('정상 응답은 그대로 돌려준다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('ok')));
    const r = await timeoutFetch('https://x.supabase.co/rest/v1/a');
    expect(await r.text()).toBe('ok');
  });
});
