/** 학급 설정 변경 방송의 채널·이벤트 이름. 보내는 쪽(class-signal.ts)과 듣는 쪽(use-class-signal.ts)이 함께 쓴다. */
export const classChannel = (classId: string) => `class:${classId}`;
export const CLASS_SETTINGS_EVENT = 'settings';
