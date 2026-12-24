'use client';

/**
 * useClassSignal — 학급 설정이 바뀌었다는 방송을 듣고 refresh를 부른다(2026-12-24, 보내는 쪽은 lib/class-signal.ts).
 *
 * 돌려주는 값은 지금 듣고 있는지다. 끊겨 있으면(false) 쓰는 쪽이 예전처럼 자주 물어야 한다.
 *   - 반 전체가 같은 순간 받으므로 최대 5초 안에서 흩어서 부르고, 30초 안에는 한 번만 부른다(남이 방송을 흉내 내도 요청이 쏟아지지 않게)
 *   - 끊겼다 다시 이어지면 그사이 놓친 변경이 있을 수 있어 한 번 부른다
 *   - 탭이 뒤에 있으면 흘려보낸다 — 돌아오면 usePoll이 바로 맞춘다
 */
import { useEffect, useRef, useState } from 'react';
import { createSupabaseBrowser } from '@/lib/supabase/browser';
import { CLASS_SETTINGS_EVENT, classChannel } from '@/lib/class-channel';

const SPREAD_MS = 5_000;
const MIN_GAP_MS = 30_000;

export default function useClassSignal(classId: string, refresh: () => Promise<unknown>): boolean {
  const [live, setLive] = useState(false);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    if (!classId) return;
    let timer: number | null = null;
    let lastAt = 0;
    let dropped = false;
    const schedule = () => {
      if (timer !== null || document.hidden) return;
      const wait = Math.max(0, lastAt + MIN_GAP_MS - Date.now());
      timer = window.setTimeout(() => {
        timer = null;
        lastAt = Date.now();
        refreshRef.current().catch(() => {});
      }, wait + Math.random() * SPREAD_MS);
    };
    const supabase = createSupabaseBrowser();
    const channel = supabase
      .channel(classChannel(classId))
      .on('broadcast', { event: CLASS_SETTINGS_EVENT }, schedule)
      .subscribe((status) => {
        const on = status === 'SUBSCRIBED';
        setLive(on);
        if (on && dropped) schedule();
        dropped = !on;
      });
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      setLive(false);
      void supabase.removeChannel(channel);
    };
  }, [classId]);

  return live;
}
