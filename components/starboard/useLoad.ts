'use client';

import { type DependencyList, useCallback, useEffect, useRef, useState } from 'react';

/**
 * 화면이 바뀌는 동안 늦게 도착한 이전 응답은 버린다.
 * mutate는 저장 응답으로 화면을 바로 고칠 때 쓴다 — 전체를 다시 불러오는 왕복을 아낀다.
 */
export function useLoad<T>(loader: () => Promise<T>, deps: DependencyList) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(async () => {
    const id = ++seq.current;
    setLoading(true);
    try {
      const next = await loader();
      if (id !== seq.current) return;
      setData(next);
      setError('');
    } catch (e) {
      if (id === seq.current) setError(e instanceof Error ? e.message : '불러오지 못했어요.');
    } finally {
      if (id === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    reload();
  }, [reload]);

  return { data, error, loading, reload, mutate: setData };
}
