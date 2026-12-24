import { recordSupabaseCall } from './health';

/**
 * 서버에서 Supabase를 부를 때 쓰는 제한 시간 있는 fetch (2026-12-03).
 *
 * Supabase 앞단(PostgREST·Auth)이 멈추면 Vercel 함수가 응답을 최대 300초까지 기다렸다. 학생 화면은 20초에
 * 요청을 끊어도 서버 쪽 함수는 계속 붙잡고 있어, 부하가 끝난 뒤에도 Supabase가 5분 넘게 회복하지 못했다
 * (학생 20명 부하 시험). 그래서 서버 쪽에서도 끊는다.
 *   - 데이터·로그인 요청: 15초
 *   - Storage(서버가 파일을 직접 올리는 라우트가 있다): 60초
 * 호출부가 signal을 넘기면 둘 중 먼저 끝나는 쪽을 따른다.
 */
const DATA_TIMEOUT_MS = 15_000;
const STORAGE_TIMEOUT_MS = 60_000;

export const timeoutFetch: typeof fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const isStorage = url.includes('/storage/v1/');
  const limit = isStorage ? STORAGE_TIMEOUT_MS : DATA_TIMEOUT_MS;
  const started = Date.now();
  let status: number | null = null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException(`Supabase 요청이 ${limit / 1000}초를 넘었습니다.`, 'TimeoutError')), limit);
  const signal = init?.signal ? AbortSignal.any([init.signal, ctrl.signal]) : ctrl.signal;
  try {
    const res = await fetch(input, { ...init, signal });
    status = res.status;
    return res;
  } finally {
    // 응답 머리를 받으면 타이머를 푼다(본문은 곧바로 읽는다)
    clearTimeout(timer);
    // 파일 전송은 원래 오래 걸리므로 세지 않는다
    if (!isStorage) recordSupabaseCall(Date.now() - started, status);
  }
};
