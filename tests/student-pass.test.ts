/**
 * 읽기 요청용 학생 확인증(lib/student-session.ts makeStudentPass·readStudentPass, 2026-12-03)
 * DB 없이 서명만 검사하므로, 위조·다른 세션·만료를 확실히 걸러야 한다.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: () => ({}) }));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));

const { makeStudentPass, readStudentPass } = await import('@/lib/student-session');

const SECRET = 'test-secret';
const HASH = 'a'.repeat(64);
const student = { id: 's1', name: '가나', class_id: 'c1' };
const NOW = 1_000_000;

describe('학생 확인증', () => {
  it('만든 확인증을 같은 세션·유효 시간 안에서 읽는다', () => {
    const pass = makeStudentPass(student, HASH, NOW, SECRET);
    expect(readStudentPass(pass, HASH, NOW + 60_000, SECRET)).toEqual(student);
  });

  it('10분이 지나면 무효', () => {
    const pass = makeStudentPass(student, HASH, NOW, SECRET);
    expect(readStudentPass(pass, HASH, NOW + 10 * 60_000 + 1, SECRET)).toBeNull();
  });

  it('다른 세션 쿠키(다시 로그인·다른 학생)와는 짝이 맞지 않아 무효', () => {
    const pass = makeStudentPass(student, HASH, NOW, SECRET);
    expect(readStudentPass(pass, 'b'.repeat(64), NOW, SECRET)).toBeNull();
  });

  it('내용을 바꾼 확인증은 서명이 맞지 않아 무효', () => {
    const pass = makeStudentPass(student, HASH, NOW, SECRET);
    const [body, sig] = pass.split('.');
    const forged = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    forged.s = 'someone-else';
    const forgedBody = Buffer.from(JSON.stringify(forged)).toString('base64url');
    expect(readStudentPass(`${forgedBody}.${sig}`, HASH, NOW, SECRET)).toBeNull();
  });

  it('다른 비밀값으로 서명한 확인증은 무효', () => {
    const pass = makeStudentPass(student, HASH, NOW, 'other-secret');
    expect(readStudentPass(pass, HASH, NOW, SECRET)).toBeNull();
  });

  it('비었거나 모양이 틀리면 무효', () => {
    expect(readStudentPass(undefined, HASH, NOW, SECRET)).toBeNull();
    expect(readStudentPass('garbage', HASH, NOW, SECRET)).toBeNull();
    expect(readStudentPass('.abc', HASH, NOW, SECRET)).toBeNull();
  });
});
