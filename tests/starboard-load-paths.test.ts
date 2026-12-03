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
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth', () => ({ requireTeacher: vi.fn() }));
vi.mock('@/lib/student-session', () => ({
  requireStudentIdentity: h.identity,
  requireStudentSession: h.session,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: { storage: { from: () => ({ createSignedUrls: h.sign }) } },
}));

import { requireActor } from '@/lib/group-project/actor';
import { signPathsCached } from '@/lib/starboard/storage';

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

  it('서명에 실패하면 빈 결과(화면이 따로 받는다)', async () => {
    h.sign.mockResolvedValue({ data: null, error: { message: 'down' } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await signPathsCached(['b/c/6.thumb.png'], 4_000_000_000)).toEqual({});
  });
});
