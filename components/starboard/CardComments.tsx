'use client';

/**
 * CardComments — 카드 아래 댓글(2026-11-30 사용자 요청, 패들렛 댓글 모양 참고)
 * 오른쪽 위 💬 개수 → 댓글 목록(아바타·이름·몇 분 전·본문, ⋮ 지우기) → 맨 아래 "＋ 댓글 추가".
 * - 칸반 카드에서는 최근 3개만 보이고 "댓글 N개 더 보기"로 펼친다. 카드 창(full)에서는 모두 보인다.
 * - 쓰기와 지우기만 있다(수정 없음). 학생은 자기 댓글, 담임은 모든 댓글을 지운다(서버도 같은 규칙).
 * - 학생 댓글이 꺼진 작업장에서는 학생에게 입력 칸이 없다. 교사는 언제나 쓸 수 있다.
 * - 학생 댓글이 검사에 걸리면(욕설·비방·의미 없는 반복) 안내창을 띄우고 쓴 글은 칸에 남겨 둔다.
 * - 쓰기·지우기는 화면에 먼저 반영하고(낙관적 업데이트) 뒤에서 저장한다. 학생 댓글은 검사 중에 흐리게 보이고,
 *   검사에 걸리면 사라지면서 쓴 글이 입력 칸에 돌아온다.
 * 데이터는 Kanban이 CommentsProvider로 내려준다.
 */
import { createContext, useContext, useState, type ReactNode } from 'react';
import type { BoardView, CommentView } from '@/lib/starboard/types';
import type { Optimistic } from './Kanban';
import { timeAgo } from '@/lib/starboard/datetime';
import { avatarPair, initials } from '@/lib/starboard/visual';
import { COMMENT_MAX } from '@/lib/starboard/comment-check';
import { json, useSb } from './context';

type CommentsEnv = {
  byCard: Record<string, CommentView[]>;
  /** 지금 사람이 댓글을 쓸 수 있는가(교사, 또는 학생 댓글이 켜진 작업장의 학생) */
  canWrite: boolean;
  /** 평가 화면처럼 읽기만 하는 칸반 */
  readOnly: boolean;
  viewerId: string | null;
  /** 화면에 먼저 보이고 저장하는 도구(Kanban) — 쓰기·지우기를 바로 반영한다 */
  optimistic: Optimistic;
};

const CommentsContext = createContext<CommentsEnv | null>(null);

export function CommentsProvider({ value, children }: { value: CommentsEnv; children: ReactNode }) {
  return <CommentsContext.Provider value={value}>{children}</CommentsContext.Provider>;
}

const PREVIEW = 3;

export default function CardComments({ cardId, full }: { cardId: string; full?: boolean }) {
  const env = useContext(CommentsContext);
  const { api, confirm, isTeacher } = useSb();
  const [expanded, setExpanded] = useState(false);
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState('');
  const [notice, setNotice] = useState('');
  const [menuId, setMenuId] = useState<string | null>(null);
  if (!env) return null;
  const list = env.byCard[cardId] ?? [];
  const canWrite = env.canWrite && !env.readOnly;
  if (!list.length && !canWrite) return null;

  const shown = full || expanded ? list : list.slice(-PREVIEW);
  const hidden = list.length - shown.length;

  /** 이 카드의 댓글 목록만 바꾼 화면 */
  const withComments = (v: BoardView, change: (list: CommentView[]) => CommentView[]): BoardView => ({
    ...v,
    comments: { ...(v.comments ?? {}), [cardId]: change(v.comments?.[cardId] ?? []) },
  });

  const submit = () => {
    const body = text.trim();
    if (!body) return;
    const temp: CommentView = {
      id: `pending-${Date.now()}`,
      body,
      created_at: new Date().toISOString(),
      is_mine: true,
      author_role: isTeacher ? 'teacher' : 'student',
      author_id: env.viewerId,
      author_name: null,
      can_delete: false,
      pending: true,
    };
    // 입력 칸을 바로 비우고 댓글을 먼저 보여 준다
    setText('');
    setWriting(false);
    let createdId: string | null = null;
    env
      .optimistic(
        (v) =>
          withComments(v, (list) =>
            createdId && list.some((x) => x.id === createdId)
              ? list
              : // 저장이 끝났으면 진짜 id로, 지울 수 있는 내 댓글로 보여 준다(서버 화면이 오기 전까지)
                [...list, createdId ? { ...temp, id: createdId, pending: false, can_delete: true } : temp],
          ),
        async () => {
          createdId = (await api<{ id: string }>(`/cards/${cardId}/comments`, json('POST', { body }))).id;
        },
      )
      .catch((e: Error) => {
        // 검사에 걸렸거나 저장하지 못했다 — 안내창을 띄우고, 쓴 글은 고칠 수 있게 입력 칸에 되돌린다
        setText(body);
        setWriting(true);
        setNotice(e.message || '댓글을 올리지 못했어요.');
      });
  };

  const remove = async (c: CommentView) => {
    setMenuId(null);
    if (!(await confirm('이 댓글을 지울까요? 지우면 되돌릴 수 없어요.'))) return;
    env
      .optimistic(
        (v) => withComments(v, (list) => list.filter((x) => x.id !== c.id)),
        () => api(`/comments/${c.id}`, json('DELETE')),
      )
      .catch((e: Error) => setNotice(e.message || '댓글을 지우지 못했어요.'));
  };

  return (
    <section className={full ? 'sb-comments is-full' : 'sb-comments'} aria-label="댓글">
      <div className="sb-comments-head">
        <span className="sb-comments-count" aria-label={`댓글 ${list.length}개`}>
          <span aria-hidden="true">💬</span> {list.length}
        </span>
      </div>
      {hidden > 0 && (
        <button type="button" className="sb-comments-more" onClick={() => setExpanded(true)}>
          댓글 {hidden}개 더 보기
        </button>
      )}
      {shown.length > 0 && (
        <ul className="sb-comment-list">
          {shown.map((c) => {
            const pair = c.author_id ? avatarPair(c.author_id) : null;
            const name = c.author_name ?? (c.is_mine ? '나' : '익명');
            const canDelete = c.can_delete && !env.readOnly;
            return (
              <li key={c.id} className={c.pending ? 'sb-comment is-pending' : 'sb-comment'} aria-busy={c.pending || undefined}>
                <span
                  className="sb-avatar is-small"
                  style={pair ? ({ '--avatar-soft': pair.soft, '--avatar-accent': pair.accent } as React.CSSProperties) : undefined}
                  aria-hidden="true"
                >
                  {c.author_name ? initials(c.author_name) : '?'}
                </span>
                <div className="sb-comment-main">
                  <p className="sb-comment-who">
                    <b>{name}</b>
                    {c.author_role === 'teacher' && <span className="badge sb-badge-teacher">선생님</span>}
                  </p>
                  <time className="sb-meta" dateTime={c.created_at}>{c.pending ? (isTeacher ? '올리는 중…' : '확인하는 중…') : timeAgo(c.created_at)}</time>
                  <p className="sb-comment-body">{c.body}</p>
                </div>
                {canDelete && (
                  <div className="sb-menu-wrap">
                    <button
                      type="button"
                      className="sb-comment-menu-btn"
                      aria-label="댓글 메뉴"
                      aria-haspopup="menu"
                      aria-expanded={menuId === c.id}
                      onClick={() => setMenuId((v) => (v === c.id ? null : c.id))}
                    >
                      ⋮
                    </button>
                    {menuId === c.id && (
                      <div role="menu" className="sb-menu sb-comment-menu">
                        <button type="button" role="menuitem" className="is-danger" onClick={() => remove(c)}>
                          <span aria-hidden="true">🗑</span> 지우기
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canWrite &&
        (writing ? (
          <form
            className="sb-comment-form"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <textarea
              autoFocus
              aria-label="댓글 내용"
              placeholder={isTeacher ? '댓글 내용' : '친구 글에 대한 생각을 적어 주세요'}
              maxLength={COMMENT_MAX}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                // Enter는 올리기, Shift+Enter는 줄바꿈(한글 조합 중에는 무시)
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
                if (e.key === 'Escape') setWriting(false);
              }}
            />
            <div className="sb-comment-form-actions">
              <span className="sb-meta">{text.length}/{COMMENT_MAX}</span>
              <button type="button" className="sb-btn ghost is-small" onClick={() => setWriting(false)}>
                취소
              </button>
              <button className="sb-btn is-small" disabled={!text.trim()}>
                올리기
              </button>
            </div>
          </form>
        ) : (
          <button type="button" className="sb-comment-add" onClick={() => setWriting(true)}>
            <span className="sb-comment-add-icon" aria-hidden="true">＋</span> 댓글 추가
          </button>
        ))}
      {notice && (
        <div className="sb-overlay" onClick={() => setNotice('')}>
          <div role="alertdialog" aria-modal="true" aria-labelledby={`comment-notice-${cardId}`} className="sb-modal is-narrow sb-comment-notice" onClick={(e) => e.stopPropagation()}>
            <p className="sb-comment-notice-icon" aria-hidden="true">🙅</p>
            <h2 id={`comment-notice-${cardId}`} className="sb-modal-title">다시 적어 주세요</h2>
            <p>{notice}</p>
            <button type="button" className="sb-btn" autoFocus onClick={() => setNotice('')}>
              확인
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
