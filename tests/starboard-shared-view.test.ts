/** 별빛보드 부하 줄이기(2026-12-24): 나눠 쓰는 읽기 · 학생 화면 계산 · 자동 멈춤 · 새로고침 연타 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSharedLoader } from '@/lib/starboard/shared-loader';
import { studentView, type BoardSnapshot } from '@/lib/starboard/student-view';
import type { BoardView } from '@/lib/starboard/types';
import { noteReload, RELOAD_WAIT_MS } from '@/lib/reload-guard';

describe('createSharedLoader', () => {
  const setup = () => {
    let clock = 1000;
    const pending: ((v: number) => void)[] = [];
    const load = vi.fn(() => new Promise<number>((resolve) => pending.push(resolve)));
    return { get: createSharedLoader(load, 100, () => clock), load, finish: (v: number) => pending.shift()!(v), tick: (ms: number) => { clock += ms; } };
  };
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it('20명이 함께 받아도 한 번만 읽고, 시간이 지나면 다시 읽는다', async () => {
    const t = setup();
    const all = Promise.all(Array.from({ length: 20 }, () => t.get('b')));
    t.finish(1);
    expect((await all).every((r) => r.value === 1 && r.at === 1000)).toBe(true);
    await t.get('b');
    expect(t.load).toHaveBeenCalledTimes(1);
    t.tick(100);
    const later = t.get('b');
    t.finish(2);
    expect((await later).value).toBe(2);
  });

  it('fresh는 이미 시작한 읽기를 쓰지 않고, fresh끼리는 다음 읽기 하나를 나눠 쓴다', async () => {
    const t = setup();
    const old = t.get('b');
    const fresh = Promise.all([t.get('b', { fresh: true }), t.get('b', { fresh: true })]);
    t.finish(1);
    expect((await old).value).toBe(1);
    await settle();
    t.finish(2);
    expect((await fresh).map((r) => r.value)).toEqual([2, 2]);
    expect(t.load).toHaveBeenCalledTimes(2);
  });

  it('accept가 거절한 값은 쓰지 않고, 실패는 기억하지 않는다', async () => {
    const t = setup();
    const first = t.get('b');
    t.finish(1);
    await first;
    const next = t.get('b', { accept: (v) => v >= 2 });
    t.finish(2);
    expect((await next).value).toBe(2);
    const load = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(3);
    const get = createSharedLoader<number>(load, 100);
    await expect(get('x')).rejects.toThrow('down');
    expect((await get('x')).value).toBe(3);
  });
});

describe('studentView', () => {
  const snapshot = (patch: Partial<BoardSnapshot> = {}, hide = 'off'): BoardSnapshot => ({
    board: { kind: 'shared', owner_student_id: null, default_access: 'edit' },
    project: { class_id: 'c1', archived_at: null },
    members: new Set(['s1', 's2', 's3']),
    permissions: new Map(),
    evaluations: new Map<string, { levels: Record<string, number>; feedback: string; updated_at: string }>([
      ['s1', { levels: { k1: 3 }, feedback: 's1만 볼 글', updated_at: 'u' }],
      ['s3', { levels: { gone: 1 }, feedback: '', updated_at: 'u' }],
    ]),
    view: {
      board: { id: 'b', default_access: 'edit', viewer_id: 't1', access: 'teacher', can_write: true },
      columns: [{ id: 'col', effective_hide: hide }],
      cards: ['s1', 's2'].map((id) => ({ id: `card-${id}`, column_id: 'col', author_id: id, author_role: 'student', is_mine: false, can_edit: true })),
      comments: { 'card-s1': [{ id: 'm', author_id: 's2', author_role: 'student', is_mine: false, can_delete: true }] },
      criteria: [{ id: 'k1' }, { id: 'k2' }],
      my_evaluation: null,
    } as unknown as BoardView,
    ...patch,
  });
  const see = (s: BoardSnapshot, id: string, classId = 'c1') => studentView(s, { id, classId });

  it('내 카드·댓글만 내 것으로, 남의 평가는 넣지 않는다', () => {
    const v = see(snapshot(), 's2') as BoardView;
    expect(v.cards.map((c) => [c.is_mine, c.can_edit])).toEqual([[false, false], [true, true]]);
    expect(v.comments!['card-s1'][0]).toMatchObject({ is_mine: true, can_delete: true });
    expect(v.board).toMatchObject({ viewer_id: 's2', access: 'edit', can_write: true, default_access: null });
    expect(v.my_evaluation).toBeNull();
    expect(JSON.stringify(v)).not.toContain('s1만 볼 글');
    expect((see(snapshot(), 's1') as BoardView).my_evaluation).toMatchObject({ feedback: 's1만 볼 글', criteria: [{ id: 'k1' }] });
  });

  it.each(['hidden', 'count', 'anonymous'])('가리기 %s가 걸리면 나눠 쓰지 않는다', (hide) => {
    expect(see(snapshot({}, hide), 's1')).toBe('personal');
  });

  it('다른 반·보관된 프로젝트·권한 없음은 볼 수 없다', () => {
    expect(see(snapshot(), 's1', 'c2')).toBeNull();
    expect(see(snapshot({ project: { class_id: 'c1', archived_at: 'x' } }), 's1')).toBeNull();
    expect(see(snapshot({ permissions: new Map([['s1', 'none']]) }), 's1')).toBeNull();
    expect(see(snapshot({ members: new Set(['s2']) }), 's1')).toBeNull(); // 지워진 학생
    const read = see(snapshot({ permissions: new Map([['s1', 'read']]) }), 's1') as BoardView;
    expect([read.board.can_write, read.cards[0].can_edit]).toEqual([false, false]);
  });

  it('작업장에서 뗀 기준으로 받은 평가는 DB에 맡긴다', () => {
    expect(see(snapshot(), 's3')).toBe('personal');
  });
});

describe('Supabase가 밀리면 잠깐 쉰다', () => {
  beforeEach(() => { vi.resetModules(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });

  it('20초 안에 느린 요청 3건이면 1분 바쁨, 평소 요청은 세지 않는다', async () => {
    const { recordSupabaseCall, isSupabaseBusy } = await import('@/lib/supabase/health');
    for (let i = 0; i < 50; i++) recordSupabaseCall(30, 200, 1000);
    recordSupabaseCall(30, 400, 1000);
    recordSupabaseCall(5000, 200, 1000);
    recordSupabaseCall(5000, null, 30_000);
    recordSupabaseCall(30, 522, 31_000);
    expect(isSupabaseBusy(31_000)).toBe(false);
    recordSupabaseCall(4000, 200, 32_000);
    expect(isSupabaseBusy(32_000)).toBe(true);
    expect(isSupabaseBusy(92_000)).toBe(false);
  });
});

it('10초 안에 네 번째로 연 화면부터 기다린다', () => {
  const store = new Map<string, string>();
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  expect([0, 500, 1000, 1500, 2000].map((at) => noteReload(storage, 100_000 + at))).toEqual([0, 0, 0, RELOAD_WAIT_MS, RELOAD_WAIT_MS]);
  expect(noteReload(storage, 120_000)).toBe(0);
});
