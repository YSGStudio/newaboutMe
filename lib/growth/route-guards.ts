/**
 * 나의 성장 쓰기 라우트 공용 확인 — 주차 형식 · 고칠 수 있는 주인지 · 보낸 문항이 내 학급 문항인지.
 * 세 쓰기 라우트(goals · reflection · complete)가 같은 순서로 확인하도록 한 곳에 둔다.
 */
import { NextResponse } from 'next/server';
import { isWeekEditable, isWeekStart } from '@/lib/growth/week';
import { classBehaviorIds } from '@/lib/growth/server';

export const WEEK_LOCKED_MESSAGE = '지난 주 기록은 고칠 수 없어요.';

export function badWeek(weekStart: string): NextResponse | null {
  if (isWeekStart(weekStart)) return null;
  return NextResponse.json({ error: '주차를 찾을 수 없어요.' }, { status: 400 });
}

export function lockedWeek(weekStart: string, status: string | null): NextResponse | null {
  if (isWeekEditable(weekStart, status)) return null;
  return NextResponse.json({ error: WEEK_LOCKED_MESSAGE }, { status: 403 });
}

/** 목표에 붙은 behaviorId가 모두 이 학급 문항인지. 아니면 400. */
export async function foreignBehavior(classId: string, behaviorIds: (string | null | undefined)[]): Promise<NextResponse | null> {
  const ids = behaviorIds.filter((id): id is string => Boolean(id));
  if (ids.length === 0) return null;
  const allowed = await classBehaviorIds(classId);
  if (ids.every((id) => allowed.has(id))) return null;
  return NextResponse.json({ error: '우리 반 행동이 아니에요.' }, { status: 400 });
}
