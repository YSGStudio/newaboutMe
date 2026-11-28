/**
 * 주차 계산 — Asia/Seoul 기준 월요일 00:00 ~ 일요일 23:59:59를 한 주로 본다(PRD R1).
 * 주차 키는 그 주 월요일 날짜(YYYY-MM-DD)다. 서버와 화면이 이 파일 하나를 같이 쓴다.
 */
import { formatDateInSeoul } from '@/lib/date';

const pad = (n: number) => String(n).padStart(2, '0');

function toUtcDate(ymd: string) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fromUtcDate(date: Date) {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** YYYY-MM-DD에 n일을 더한다(달력 날짜 계산, 시간대 무관). */
export function addDays(ymd: string, days: number) {
  const date = toUtcDate(ymd);
  date.setUTCDate(date.getUTCDate() + days);
  return fromUtcDate(date);
}

/** 그 시각이 속한 주의 월요일(서울 날짜). */
export function getWeekStart(input: Date | string = new Date()) {
  const seoulDay = formatDateInSeoul(typeof input === 'string' ? new Date(input) : input);
  const dow = toUtcDate(seoulDay).getUTCDay(); // 0=일 … 6=토
  return addDays(seoulDay, -((dow + 6) % 7));
}

export function isWeekStart(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && fromUtcDate(toUtcDate(value)) === value && toUtcDate(value).getUTCDay() === 1;
}

/**
 * "11월 4주차 (11.23 ~ 11.29)".
 * 몇 월 몇 주차인지는 그 주 목요일이 속한 달로 센다 — 월말·월초에 걸친 주가 두 달에 겹치지 않게.
 */
export function formatWeekLabel(weekStart: string) {
  const thursday = toUtcDate(addDays(weekStart, 3));
  const month = thursday.getUTCMonth() + 1;
  const nth = Math.ceil(thursday.getUTCDate() / 7);
  const [, sm, sd] = weekStart.split('-');
  const [, em, ed] = addDays(weekStart, 6).split('-');
  return `${month}월 ${nth}주차 (${sm}.${sd} ~ ${em}.${ed})`;
}

/**
 * 학생이 이 주의 기록을 고칠 수 있는지(PRD R27·R28).
 * - 이번 주: 언제든(완료 뒤에도 일요일까지).
 * - 지난주: 성찰을 끝내지 못했으면 다음 주 월요일 하루(23:59까지)만.
 * - 그 밖의 주(더 지난 주, 다음 주): 읽기 전용.
 */
export function isWeekEditable(weekStart: string, status: string | null, now: Date = new Date()) {
  const current = getWeekStart(now);
  if (weekStart === current) return true;
  if (weekStart !== addDays(current, -7)) return false;
  if (status === 'completed') return false;
  return formatDateInSeoul(now) === current;
}
