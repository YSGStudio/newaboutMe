/**
 * 학급 방송의 신호와 채널 이름. 보내는 쪽(class-signal.ts)과 듣는 쪽(use-class-signal.ts)이 함께 쓴다.
 *
 * 채널을 둘로 나눈다 — 학생이 글을 쓸 때마다 반 전체 화면에 방송이 가지 않게 하려는 것이다.
 *   - class:<id>       선생님이 바꾼 학급 설정 → 학생 화면이 듣는다
 *   - class-work:<id>  학생이 쓴 기록 → 교사 화면이 듣는다
 */
export type SettingSignal = 'settings' | 'badges';
export type WorkSignal = 'feed' | 'letters' | 'learning' | 'survey';
export type ClassSignal = SettingSignal | WorkSignal;

const SETTING_SIGNALS: readonly ClassSignal[] = ['settings', 'badges'];

/** 학급 대시보드처럼 모든 학생 기록을 함께 보여 주는 화면이 듣는 신호 */
export const WORK_SIGNALS: readonly WorkSignal[] = ['feed', 'letters', 'learning', 'survey'];

export const classChannel = (classId: string, signal: ClassSignal) =>
  `${SETTING_SIGNALS.includes(signal) ? 'class' : 'class-work'}:${classId}`;
