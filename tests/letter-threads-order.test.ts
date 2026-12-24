/** 교사 별빛메일 대화 — 최근 편지가 맨 위, "더 보기"는 맨 아래. */
import { expect, it, vi } from 'vitest';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import LetterThreads from '@/components/teacher/LetterThreads';

// 테스트 변환기는 JSX를 React.createElement로 바꾸므로 전역에 있어야 한다.
vi.stubGlobal('React', React);

it('펼친 대화는 최근 편지부터 보여준다', () => {
  const person = (id: string, n: number) => ({ id, name: id, student_number: n });
  const letters = [2, 1, 3].map((n) => ({
    id: `l${n}`, title: `제목${n}`, content: `내용${n}`, created_at: `2026-12-0${n}T00:00:00Z`, teacher_archived_at: null,
    sender_id: 'a', recipient_id: 'b', sender: person('a', 1), recipient: person('b', 2),
  }));
  const html = renderToStaticMarkup(React.createElement(LetterThreads, {
    letters, visibleIds: new Set(['l1']), searching: true, deletingId: '', onOpen: () => {}, onDelete: () => {},
  }));
  expect(html.match(/내용\d/g)).toEqual(['내용3', '내용2', '내용1']);
});
