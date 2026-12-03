import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  getClaims: vi.fn(),
}));

vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServer: async () => ({ auth: { getClaims: mocks.getClaims } }),
}));
vi.mock('@/lib/ai/usage', () => ({
  monthlyAiLimit: async () => 10,
  seoulMonthStartIso: () => '2026-12-01T00:00:00Z',
}));
vi.mock('@/lib/student-session', () => ({ createStudentSession: vi.fn() }));
vi.mock('@/lib/eval-access', () => ({ isEvalFeedbackClass: vi.fn() }));

import { POST as loginStudent } from '@/app/api/auth/student/login/route';
import { GET as bootstrapTeacher } from '@/app/api/teacher/bootstrap/route';

function query(result: object) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: () => Promise.resolve(result),
    order: () => Promise.resolve(result),
    gte: () => Promise.resolve(result),
    then: (resolve: (value: object) => void) => Promise.resolve(result).then(resolve),
  };
  return chain;
}

beforeEach(() => {
  mocks.from.mockReset();
  mocks.getClaims.mockReset();
});

describe('로그인 초기 요청', () => {
  it('교사 부트스트랩은 학급 선택을 반환하고 대시보드 집계는 실행하지 않는다', async () => {
    mocks.getClaims.mockResolvedValue({ data: { claims: { sub: 'teacher' } } });
    mocks.from
      .mockReturnValueOnce(query({ data: { id: 'teacher', name: '교사', role: 'general' } }))
      .mockReturnValueOnce(query({ data: [{ id: 'first' }, { id: 'selected' }] }))
      .mockReturnValueOnce(query({ count: 1 }));

    const response = await bootstrapTeacher(new Request('https://example.test/api/teacher/bootstrap?classId=selected'));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ selectedClassId: 'selected', usage: { remaining: 9 } });
    expect(mocks.from.mock.calls).toEqual([['teacher_profiles'], ['classes'], ['ai_usage_logs']]);
  });

  it.each(['classes', 'students'])('%s 조회 장애는 잘못된 로그인 정보로 응답하지 않는다', async (table) => {
    const errorResult = query({ data: null, error: { code: 'PGRST003', message: 'pool timeout' } });
    if (table === 'classes') mocks.from.mockReturnValueOnce(errorResult);
    else mocks.from.mockReturnValueOnce(query({ data: { id: 'class' } })).mockReturnValueOnce(errorResult);

    const response = await loginStudent(new Request('https://example.test/api/auth/student/login', {
      method: 'POST',
      body: JSON.stringify({ classCode: '1234', name: '학생', password: '1234' }),
    }));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.' });
  });
});
