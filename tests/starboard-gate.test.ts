/**
 * 별빛보드 기능 플래그 차단(2026-12-06, lib/features.ts)
 *   - STARBOARD_STUDENT_ENABLED=false → 학생은 읽기·쓰기 모두 403
 *   - STARBOARD_TEACHER_READ_ONLY=true → 교사는 읽기와 읽기용 POST(counts·signed-urls)만, 나머지 쓰기는 403
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  teacher: vi.fn(),
  identity: vi.fn(),
  busy: vi.fn(() => false),
  flags: { STARBOARD_STUDENT_ENABLED: false, STARBOARD_TEACHER_READ_ONLY: true },
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/health', () => ({ isSupabaseBusy: h.busy }));
vi.mock('@/lib/auth', () => ({ requireTeacher: h.teacher }));
vi.mock('@/lib/student-session', () => ({ requireStudentIdentity: h.identity, requireStudentSession: vi.fn() }));
vi.mock('@/lib/features', () => ({
  get STARBOARD_STUDENT_ENABLED() { return h.flags.STARBOARD_STUDENT_ENABLED; },
  get STARBOARD_TEACHER_READ_ONLY() { return h.flags.STARBOARD_TEACHER_READ_ONLY; },
}));

import { isStarboardWrite, requireActor } from '@/lib/starboard/actor';

const req = (path: string, method: string, actor: 'teacher' | 'student') =>
  new Request(`https://www.starlog.kr/api/starboard${path}`, { method, headers: { 'x-starboard-actor': actor } });
const status = (r: Awaited<ReturnType<typeof requireActor>>) => ('error' in r ? r.error.status : 200);

beforeEach(() => {
  h.flags.STARBOARD_STUDENT_ENABLED = false;
  h.flags.STARBOARD_TEACHER_READ_ONLY = true;
  h.busy.mockReturnValue(false);
  h.teacher.mockReset().mockResolvedValue({ teacher: { id: 't1', name: '교사' } });
  h.identity.mockReset().mockResolvedValue({ student: { id: 's1', name: '학생', class_id: 'c1' } });
});

describe('학생 — 별빛보드를 내렸을 때', () => {
  it.each(['GET', 'POST', 'PATCH', 'DELETE'])('%s 요청을 403으로 막는다', async (method) => {
    expect(status(await requireActor(req('/boards/b', method, 'student')))).toBe(403);
  });

  it('플래그를 켜면 다시 들어온다', async () => {
    h.flags.STARBOARD_STUDENT_ENABLED = true;
    expect(status(await requireActor(req('/boards/b', 'GET', 'student')))).toBe(200);
  });
});

it('DB가 밀리면 학생은 세션 확인 전에 503, 교사는 그대로', async () => {
  h.flags.STARBOARD_STUDENT_ENABLED = true;
  h.busy.mockReturnValue(true);
  expect(status(await requireActor(req('/boards/b', 'GET', 'student')))).toBe(503);
  expect(h.identity).not.toHaveBeenCalled();
  expect(status(await requireActor(req('/boards/b', 'GET', 'teacher')))).toBe(200);
});

describe('교사 — 읽기 전용일 때', () => {
  it.each([
    ['/projects/p', 'GET'],
    ['/projects/p/tree?open=1', 'GET'],
    ['/projects/p/counts', 'POST'],
    ['/boards/b/signed-urls', 'POST'],
  ])('읽기 %s %s는 통과한다', async (path, method) => {
    expect(status(await requireActor(req(path, method, 'teacher')))).toBe(200);
  });

  it.each([
    ['/boards/b/cards', 'POST'],
    ['/cards/c', 'PATCH'],
    ['/cards/c', 'DELETE'],
    ['/cards/c/move', 'POST'],
    ['/cards/c/comments', 'POST'],
    ['/boards/b/evaluations/s', 'PUT'],
    ['/projects/p/boards', 'POST'],
    ['/criteria', 'POST'],
  ])('쓰기 %s %s는 403', async (path, method) => {
    expect(status(await requireActor(req(path, method, 'teacher')))).toBe(403);
  });

  it('플래그를 끄면 쓰기도 통과한다', async () => {
    h.flags.STARBOARD_TEACHER_READ_ONLY = false;
    expect(status(await requireActor(req('/boards/b/cards', 'POST', 'teacher')))).toBe(200);
  });
});

describe('isStarboardWrite', () => {
  it('counts·signed-urls와 이름이 비슷한 다른 경로는 쓰기로 본다', () => {
    expect(isStarboardWrite(new Request('https://x/api/starboard/projects/p/counts/extra', { method: 'POST' }))).toBe(true);
    expect(isStarboardWrite(new Request('https://x/api/starboard/boards/b/signed-urls', { method: 'POST' }))).toBe(false);
  });
});
