/**
 * 별빛보드 호출 수 줄이기(2026-12-03)
 *   - 별빛보드 라우트는 학생 쓰기도 확인증으로 확인한다(모둠 프로젝트 쓰기는 DB 확인 그대로)
 *   - 미리보기 서명 URL을 서버가 기억해 두고 같이 쓴다
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  identity: vi.fn(),
  session: vi.fn(),
  sign: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth', () => ({ requireTeacher: vi.fn() }));
vi.mock('@/lib/student-session', () => ({
  requireStudentIdentity: h.identity,
  requireStudentSession: h.session,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: { storage: { from: () => ({ createSignedUrls: h.sign }) }, rpc: h.rpc },
}));

import { requireActor } from '@/lib/group-project/actor';
import { signPathsCached } from '@/lib/starboard/storage';
import { loadBoard, loadCard } from '@/lib/starboard/access';

const student = { student: { id: 's1', name: '학생', class_id: 'c1' } };
const req = (path: string, method: string) =>
  new Request(`https://www.starlog.kr${path}`, { method, headers: { 'x-gp-actor': 'student' } });

describe('requireActor — 학생 확인 방법', () => {
  beforeEach(() => {
    h.identity.mockReset().mockResolvedValue(student);
    h.session.mockReset().mockResolvedValue(student);
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('별빛보드 %s는 확인증으로 확인한다', async (method) => {
    const r = await requireActor(req('/api/starboard/boards/b/cards', method));
    expect('actor' in r && r.actor).toMatchObject({ kind: 'student', id: 's1', classId: 'c1' });
    expect(h.identity).toHaveBeenCalledTimes(1);
    expect(h.session).not.toHaveBeenCalled();
  });

  it('모둠 프로젝트 쓰기는 지금처럼 DB에서 확인한다', async () => {
    await requireActor(req('/api/group-projects/rooms/r', 'POST'));
    expect(h.session).toHaveBeenCalledTimes(1);
    expect(h.identity).not.toHaveBeenCalled();
  });

  it('읽기(GET)는 어디서나 확인증', async () => {
    await requireActor(req('/api/group-projects/rooms/r', 'GET'));
    expect(h.identity).toHaveBeenCalledTimes(1);
  });

  it('확인증이 거절하면 그대로 거절한다', async () => {
    const { NextResponse } = await import('next/server');
    h.identity.mockResolvedValue({ error: NextResponse.json({}, { status: 401 }) });
    const r = await requireActor(req('/api/starboard/cards/c/comments', 'POST'));
    expect('error' in r && r.error.status).toBe(401);
  });
});

describe('signPathsCached', () => {
  beforeEach(() => {
    h.sign.mockReset().mockImplementation(async (paths: string[]) => ({
      data: paths.map((p) => ({ path: p, signedUrl: `https://x/${p}?t=${Math.random()}` })),
      error: null,
    }));
  });

  it('같은 경로는 다시 서명하지 않고 같은 주소를 준다', async () => {
    const now = 1_000_000_000;
    const a = await signPathsCached(['b/c/1.thumb.png', 'b/c/2.thumb.png'], now);
    const b = await signPathsCached(['b/c/1.thumb.png'], now + 60_000);
    expect(h.sign).toHaveBeenCalledTimes(1);
    expect(b['b/c/1.thumb.png']).toEqual(a['b/c/1.thumb.png']);
    expect(a['b/c/1.thumb.png'].exp).toBe(now + 600_000);
  });

  it('남은 시간이 4분보다 짧으면 새로 받는다', async () => {
    const now = 2_000_000_000;
    await signPathsCached(['b/c/3.thumb.png'], now);
    await signPathsCached(['b/c/3.thumb.png'], now + 6 * 60_000 + 1);
    expect(h.sign).toHaveBeenCalledTimes(2);
  });

  it('새 경로만 서명한다', async () => {
    const now = 3_000_000_000;
    await signPathsCached(['b/c/4.thumb.png'], now);
    await signPathsCached(['b/c/4.thumb.png', 'b/c/5.thumb.png'], now + 1000);
    expect(h.sign).toHaveBeenLastCalledWith(['b/c/5.thumb.png'], 600);
  });

  it('같은 순간 같은 새 경로를 여러 명이 받으면 서명은 한 번', async () => {
    const now = 5_000_000_000;
    const [a, b] = await Promise.all([signPathsCached(['b/c/7.thumb.png'], now), signPathsCached(['b/c/7.thumb.png'], now)]);
    expect(h.sign).toHaveBeenCalledTimes(1);
    expect(a['b/c/7.thumb.png']).toEqual(b['b/c/7.thumb.png']);
  });

  it('서명에 실패하면 빈 결과(화면이 따로 받는다)', async () => {
    h.sign.mockResolvedValue({ data: null, error: { message: 'down' } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await signPathsCached(['b/c/6.thumb.png'], 4_000_000_000)).toEqual({});
  });
});

describe('loadBoard·loadCard — 권한 확인 한 번(sb_board_context·sb_card_context)', () => {
  const B = '00000000-0000-0000-0004-000000000001';
  const C = '00000000-0000-0000-0006-000000000001';
  const studentActor = { kind: 'student' as const, id: 's1', name: '학생', classId: 'c1' };
  const teacherActor = { kind: 'teacher' as const, id: 't1', name: '교사', profile: {} as never };
  const row = (access: string) => ({ board: { id: B }, project: { id: 'p1' }, access });
  beforeEach(() => h.rpc.mockReset());

  it('DB 함수를 한 번만 부르고 학생 접근 수준을 그대로 쓴다', async () => {
    h.rpc.mockResolvedValue({ data: row('read'), error: null });
    const ctx = await loadBoard(studentActor, B);
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledWith('sb_board_context', { p_board: B, p_teacher: null, p_student: 's1' });
    expect(ctx).toMatchObject({ isTeacher: false, access: 'read', canWrite: false });
  });

  it('교사는 teacher·쓰기 가능', async () => {
    h.rpc.mockResolvedValue({ data: row('teacher'), error: null });
    expect(await loadBoard(teacherActor, B)).toMatchObject({ isTeacher: true, access: 'teacher', canWrite: true });
  });

  it('볼 수 없으면 404, DB가 응답하지 못하면 500', async () => {
    h.rpc.mockResolvedValue({ data: null, error: null });
    expect(((await loadBoard(studentActor, B)) as { error: Response }).error.status).toBe(404);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    h.rpc.mockResolvedValue({ data: null, error: { message: 'upstream request timeout' } });
    expect(((await loadCard(studentActor, C)) as { error: Response }).error.status).toBe(500);
  });

  it('카드: 쓰기 가능 여부와 카드 행을 돌려준다', async () => {
    h.rpc.mockResolvedValue({ data: { ...row('edit'), card: { id: C }, can_write: true }, error: null });
    const ctx = await loadCard(studentActor, C);
    expect(h.rpc).toHaveBeenCalledWith('sb_card_context', { p_card: C, p_teacher: null, p_student: 's1' });
    expect(ctx).toMatchObject({ card: { id: C }, canWriteCard: true, canWrite: true });
  });

  it('잘못된 id는 DB를 부르지 않고 404', async () => {
    expect(((await loadCard(studentActor, 'x')) as { error: Response }).error.status).toBe(404);
    expect(h.rpc).not.toHaveBeenCalled();
  });
});
