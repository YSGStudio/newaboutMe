import { describe, expect, it } from 'vitest';
import { parseAiVerdict, quickCheck } from '@/lib/starboard/comment-check';

const reason = (r: ReturnType<typeof quickCheck>) => (r.ok ? 'ok' : r.reason);

describe('댓글 간단 검사', () => {
  it('짧아도 뜻이 있는 댓글은 통과', () => {
    for (const t of ['좋아요', '멋져!', '나도 그렇게 생각해', '좋아좋아', '그림이 예뻐요 ㅎㅎ', '질문이 있어요?']) expect(reason(quickCheck(t)), t).toBe('ok');
  });
  it('빈 댓글·너무 긴 댓글', () => {
    expect(reason(quickCheck('   '))).toBe('empty');
    expect(reason(quickCheck('가'.repeat(301)))).toBe('too_long');
  });
  it('자음·모음만, 같은 글자 반복, 두 글자 묶음 3번 반복', () => {
    for (const t of ['ㅋㅋㅋ', 'ㅎㅇ', 'ㅠ ㅠ ㅠ', '아아아아', '!!!!!', '하이하이하이']) expect(reason(quickCheck(t)), t).toBe('repeat');
  });
  it('금지어는 띄어쓰기·기호로 쪼개도 잡는다', () => {
    for (const t of ['너 병신이야', '시 발', 'ㅅ.ㅂ', '닥쳐']) expect(reason(quickCheck(t)), t).toBe('profanity');
  });
  it('방금 쓴 댓글과 똑같으면 막는다', () => {
    expect(reason(quickCheck('좋은 생각이야', ['좋은 생각이야!']))).toBe('duplicate');
    expect(reason(quickCheck('좋은 생각이야', ['다른 말']))).toBe('ok');
  });
});

describe('AI 응답 해석', () => {
  it('판정을 읽고, 알아볼 수 없으면 null', () => {
    expect(parseAiVerdict('{"verdict":"ok"}')).toEqual({ ok: true });
    expect(parseAiVerdict('{"verdict":"insult"}')).toMatchObject({ ok: false, reason: 'insult' });
    expect(parseAiVerdict('{"verdict":"weird"}')).toBeNull();
    expect(parseAiVerdict('not json')).toBeNull();
  });
});
