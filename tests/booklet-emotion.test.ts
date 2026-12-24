/** 기록집 감정 분석 — AI에 무엇이 나가는지와 권한·차감 순서를 본다. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

const h = vi.hoisted(() => ({
  create: vi.fn(), tables: {} as Record<string, unknown[]>, owned: vi.fn(), usage: vi.fn(), log: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const query: Record<string, unknown> = { then: (done: (v: unknown) => void) => done({ data: h.tables[table] ?? [], error: null }) };
      for (const method of ['select', 'eq', 'gte', 'lte', 'order']) query[method] = () => query;
      return query;
    },
  },
}));
vi.mock('@/lib/ai/openaiClient', () => ({ GROWTH_REPORT_MODEL: 'm', getOpenAIClient: () => ({ chat: { completions: { create: h.create } } }) }));
vi.mock('@/lib/auth', () => ({ requireTeacher: async () => ({ teacher: { id: 't1' } }), requireTeacherStudent: h.owned }));
vi.mock('@/lib/ai/usage', () => ({
  getAiUsage: h.usage, logAiUsage: h.log, quotaExceededResponse: () => NextResponse.json({}, { status: 429 }),
}));

import { POST } from '@/app/api/ai/booklet-emotion/[studentId]/route';
import { sampleEvenly } from '@/lib/ai/bookletEmotion';

const call = async (body: unknown = { start: '2026-03-01', end: '2026-12-24' }) =>
  (await POST(new Request('https://x/', { method: 'POST', body: JSON.stringify(body) }), { params: { studentId: 's1' } }))!;
const feed = (content: string, i = 0) => ({ emotion_type: 'joyful', content, created_at: `2026-04-0${(i % 9) + 1}T00:00:00Z` });

beforeEach(() => {
  h.create.mockReset().mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ summary: '요약', pattern: '분석', homeTip: '대화', teacherNotice: '' }) } }] });
  h.owned.mockReset().mockResolvedValue({ student: { id: 's1', name: '홍길동', class_id: 'c1' } });
  h.usage.mockReset().mockResolvedValue({ remaining: 3 });
  h.log.mockReset();
  h.tables = {
    students: [{ name: '홍길동' }, { name: '김철수' }],
    emotion_feeds: ['길동이는 기쁘다', '홍길동 최고', '김철수랑 놀았다', '철수가 웃었다', '급식'].map(feed),
  };
});

describe('POST /api/ai/booklet-emotion', () => {
  it('본인과 반 친구의 이름을 가려서 보내고 1회 차감한다', async () => {
    const res = await call();
    expect(await res.json()).toEqual({ summary: '요약', pattern: '분석', homeTip: '대화', teacherNotice: null });
    const sent = JSON.stringify(h.create.mock.calls[0][0]);
    expect(sent).not.toMatch(/길동|철수/);
    expect(sent).toContain('○○랑 놀았다');
    expect(h.create.mock.calls[0][0].store).toBe(false);
    expect(h.log).toHaveBeenCalledTimes(1);
  });
  it('담임이 아니면 AI를 부르지 않는다', async () => {
    h.owned.mockResolvedValue({ error: NextResponse.json({}, { status: 403 }) });
    expect((await call()).status).toBe(403);
    expect(h.create).not.toHaveBeenCalled();
  });
  it('한도를 다 썼거나 기간이 틀리거나 기록이 적으면 부르지도 차감하지도 않는다', async () => {
    expect((await call({ start: '2026-12-01', end: '2026-01-01' })).status).toBe(400);
    h.usage.mockResolvedValue({ remaining: 0 });
    expect((await call()).status).toBe(429);
    h.usage.mockResolvedValue({ remaining: null });
    h.tables.emotion_feeds = [feed('하나')];
    expect((await call()).status).toBe(422);
    expect(h.create).not.toHaveBeenCalled();
    expect(h.log).not.toHaveBeenCalled();
  });
  it('AI 응답이 깨지면 차감하지 않는다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    h.create.mockResolvedValue({ choices: [{ message: { content: '{"summary":""}' } }] });
    expect((await call()).status).toBe(500);
    expect(h.log).not.toHaveBeenCalled();
  });
});

it('sampleEvenly는 처음과 끝을 포함해 고르게 뽑는다', () => {
  const picked = sampleEvenly(Array.from({ length: 250 }, (_, i) => i), 120);
  expect(picked).toHaveLength(120);
  expect(new Set(picked).size).toBe(120);
  expect([picked[0], picked[119]]).toEqual([0, 249]);
  expect(sampleEvenly([1, 2], 120)).toEqual([1, 2]);
});
