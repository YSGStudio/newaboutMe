'use client';

/**
 * useClassSignal — 학급에서 무언가 바뀌었다는 방송을 듣고 refresh를 부른다(2026-12-24, 보내는 쪽은 lib/class-signal.ts).
 *
 * 돌려주는 값은 지금 듣고 있는지다. 끊겨 있으면(false) 쓰는 쪽이 예전처럼 자주 물어야 한다.
 *   - 여러 화면이 같은 순간 받으므로 spreadMs 안에서 흩어서 부르고, minGapMs 안에는 한 번만 부른다(남이 방송을 흉내 내도 요청이 쏟아지지 않게)
 *   - busy면 버리지 않고 끝난 뒤에 부른다
 *   - 끊겼다 다시 이어지면 그사이 놓친 변경이 있을 수 있어 한 번 부른다
 *   - 탭이 뒤에 있으면 읽지 않고 기억해 두었다가 돌아오면 한 번 부른다
 *
 * 한 화면에서 여러 번 써도 채널 연결은 하나다(rooms). signals는 모두 같은 채널의 것이어야 한다(lib/class-channel.ts).
 */
import { useEffect, useRef, useState } from 'react';
import { createSupabaseBrowser } from '@/lib/supabase/browser';
import { classChannel, type ClassSignal, type SettingSignal, type WorkSignal } from '@/lib/class-channel';

const BUSY_RETRY_MS = 2_000;
/** 듣는 화면이 없어져도 이만큼은 연결을 남긴다 — 탭을 옮길 때마다 끊었다 잇지 않게 */
const CLOSE_DELAY_MS = 3_000;

type Listener = { onSignal: (signal: string) => void; onLive: (live: boolean) => void; onResync: () => void };
type Room = { live: boolean; listeners: Set<Listener>; closeTimer: number | null; close: () => void };

const rooms = new Map<string, Room>();

function openRoom(name: string): Room {
  const supabase = createSupabaseBrowser();
  const channel = supabase.channel(name);
  const room: Room = {
    live: false,
    listeners: new Set(),
    closeTimer: null,
    close: () => {
      rooms.delete(name);
      void supabase.removeChannel(channel);
    },
  };
  let dropped = false;
  channel
    .on('broadcast', { event: '*' }, ({ event }) => room.listeners.forEach((l) => l.onSignal(event)))
    .subscribe((status) => {
      room.live = status === 'SUBSCRIBED';
      room.listeners.forEach((l) => l.onLive(room.live));
      if (room.live && dropped) room.listeners.forEach((l) => l.onResync());
      dropped = !room.live;
    });
  rooms.set(name, room);
  return room;
}

function joinRoom(name: string, listener: Listener): () => void {
  const room = rooms.get(name) ?? openRoom(name);
  if (room.closeTimer !== null) window.clearTimeout(room.closeTimer);
  room.closeTimer = null;
  room.listeners.add(listener);
  listener.onLive(room.live);
  return () => {
    room.listeners.delete(listener);
    if (room.listeners.size === 0) room.closeTimer = window.setTimeout(room.close, CLOSE_DELAY_MS);
  };
}

type Options = {
  spreadMs: number;
  minGapMs: number;
  busy?: boolean;
  /** 듣기 시작할 때도 한 번 부른다 — 처음 읽은 뒤 연결되기 전, 또는 다른 탭에 있던 사이의 변경을 놓치지 않게 */
  syncOnJoin?: boolean;
};

export default function useClassSignal(
  classId: string,
  signals: readonly SettingSignal[] | readonly WorkSignal[],
  refresh: () => Promise<unknown> | unknown,
  { spreadMs, minGapMs, busy = false, syncOnJoin = false }: Options,
): boolean {
  const [live, setLive] = useState(false);
  // 방송은 연결할 때의 값을 붙잡으므로 매 렌더의 최신 값을 ref로 건네준다.
  const latest = useRef({ signals: signals as readonly ClassSignal[], refresh, busy });
  latest.current = { signals, refresh, busy };
  const channelName = classId ? classChannel(classId, signals[0]) : '';

  useEffect(() => {
    if (!channelName) return;
    let timer: number | null = null;
    let lastAt = 0;
    let missedWhileHidden = false;
    const run = async () => {
      if (latest.current.busy) {
        timer = window.setTimeout(run, BUSY_RETRY_MS);
        return;
      }
      timer = null;
      lastAt = Date.now();
      try {
        await latest.current.refresh();
      } catch {
        // 배경 갱신 실패는 조용히 넘긴다. 안전장치 확인 때 다시 읽는다.
      }
    };
    const schedule = () => {
      if (timer !== null) return;
      if (document.hidden) {
        missedWhileHidden = true;
        return;
      }
      timer = window.setTimeout(run, Math.max(0, lastAt + minGapMs - Date.now()) + Math.random() * spreadMs);
    };
    const onVisibilityChange = () => {
      if (document.hidden || !missedWhileHidden) return;
      missedWhileHidden = false;
      schedule();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    const leave = joinRoom(channelName, {
      onSignal: (signal) => {
        if (latest.current.signals.some((s) => s === signal)) schedule();
      },
      onLive: (next) => {
        setLive(next);
        if (next && syncOnJoin) schedule();
      },
      onResync: schedule,
    });
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      setLive(false);
      leave();
    };
  }, [channelName, spreadMs, minGapMs, syncOnJoin]);

  return live;
}
