'use client';

/**
 * SbProvider — 별빛보드 화면 공용 환경
 * 교사/학생 어느 세션으로 API를 부를지와
 * 삭제 확인 창, 화면 이동(원본의 페이지 링크를 탭 안의 내부 상태로 바꾼 것)을 하위 컴포넌트에 나눠 줍니다.
 */
import { createContext, ReactNode, useCallback, useContext, useMemo } from 'react';
import { useConfirm } from '@/components/ui/useConfirm';
import type { Tab } from './BoardSettings';
import { STARBOARD_ACTOR_HEADER } from '@/lib/starboard/actor-header';
import { api as teacherApi, studentApi } from '@/lib/api-client';
import { STARBOARD_TEACHER_READ_ONLY } from '@/lib/features';

/** 원본 URL 경로에 대응하는 화면 */
export type Screen =
  | { name: 'projects' }
  | { name: 'criteria' }
  | { name: 'home'; projectId: string }
  | { name: 'board'; projectId: string; boardId: string }
  | { name: 'settings'; projectId: string; boardId?: string | null; tab?: Tab };

type Sb = {
  kind: 'teacher' | 'student';
  isTeacher: boolean;
  /** 만들기·고치기·지우기 버튼을 감출지(교사 읽기 전용 플래그, lib/features.ts). 서버도 같은 조건으로 막는다. */
  readOnly: boolean;
  api: <T>(url: string, init?: RequestInit) => Promise<T>;
  confirm: (message: string, confirmText?: string) => Promise<boolean>;
  go: (screen: Screen) => void;
};

const SbContext = createContext<Sb | null>(null);

/** 읽기 요청 제한 시간. 평소 응답은 1초 안팎이다. */
const READ_TIMEOUT_MS = 20_000;
/** 쓰기 요청 제한 시간(AI 댓글 검사·첨부 처리처럼 오래 걸리는 저장이 있어 넉넉히). */
const WRITE_TIMEOUT_MS = 45_000;
const TIMEOUT_TEACHER = '서버 응답이 늦습니다. 잠시 후 다시 시도하십시오.';
const TIMEOUT_STUDENT = '지금 서버가 바빠서 늦어지고 있어요. 잠시 뒤에 다시 해 볼까요?';

export function useSb(): Sb {
  const value = useContext(SbContext);
  if (!value) throw new Error('SbProvider 안에서 써야 합니다.');
  return value;
}

export function SbProvider({ kind, go, children }: { kind: 'teacher' | 'student'; go: (s: Screen) => void; children: ReactNode }) {
  const { confirm, confirmDialog } = useConfirm();

  const api = useCallback(
    async <T,>(url: string, init?: RequestInit) => {
      const base = kind === 'teacher' ? teacherApi : studentApi;
      // 제한 시간: DB가 밀리면 서버가 수십 초~5분까지 붙잡아 화면이 "불러오는 중"에 멈췄다(2026-12-03).
      // 끊고 오류를 보여 주면 화면이 다시 시도할 수 있다. 호출부가 signal을 주면 그것을 따른다.
      const controller = init?.signal ? null : new AbortController();
      const limit = (init?.method ?? 'GET') === 'GET' ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS;
      const timer = controller ? setTimeout(() => controller.abort(), limit) : null;
      try {
        return await base<T>(`/api/starboard${url}`, {
          ...init,
          signal: init?.signal ?? controller?.signal,
          headers: { ...(init?.headers ?? {}), [STARBOARD_ACTOR_HEADER]: kind },
        });
      } catch (e) {
        if (controller?.signal.aborted) throw new Error(kind === 'teacher' ? TIMEOUT_TEACHER : TIMEOUT_STUDENT);
        throw e;
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
    [kind],
  );

  const ask = useCallback(
    (message: string, confirmText = '지우기') =>
      confirm({ title: '확인해 주세요', message, confirmText, cancelText: '취소', defaultFocus: 'cancel' }),
    [confirm],
  );

  const readOnly = kind === 'teacher' && STARBOARD_TEACHER_READ_ONLY;
  const value = useMemo(() => ({ kind, isTeacher: kind === 'teacher', readOnly, api, confirm: ask, go }), [kind, readOnly, api, ask, go]);

  return (
    <SbContext.Provider value={value}>
      {children}
      {confirmDialog}
    </SbContext.Provider>
  );
}

/** JSON 본문 요청 모양 */
export const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});
