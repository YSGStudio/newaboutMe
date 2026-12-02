'use client';

/**
 * LinkCard — 링크 첨부 카드(원본 attachments/LinkCard.tsx)
 * 서버가 가져온 미리보기(제목·설명·대표 이미지·사이트)가 있으면 카드로, 없으면 URL만 보여 줍니다.
 *
 * 유튜브 영상 링크는 새 탭으로 보내지 않고 작업장 위 재생 창(YoutubeViewer)으로 엽니다(2026-12-02).
 * 대표 이미지에 ▶ 표시를 얹어 영상인 것을 알립니다. Ctrl·⌘·Shift·가운데 버튼으로 누르면 예전처럼 새 탭으로 엽니다.
 * 유튜브는 서버의 미리보기 가져오기를 자주 막아서, 미리보기가 없으면 유튜브 공개 썸네일로 카드를 만듭니다.
 */
import { useState, type MouseEvent } from 'react';
import type { AttachmentView } from '@/lib/starboard/types';
import { parseYoutube, youtubeThumbnailUrl } from '@/lib/starboard/youtube';
import YoutubeViewer from './YoutubeViewer';

export default function LinkCard({ a, compact }: { a: AttachmentView; compact?: boolean }) {
  const url = a.url ?? '';
  const video = parseYoutube(url);
  const [playing, setPlaying] = useState(false);
  let domain = '';
  try {
    domain = new URL(url).hostname;
  } catch {}
  // 미리보기가 없는 유튜브 링크는 영상 id로 만든 썸네일 카드로 보여 준다.
  const p = a.preview?.ok
    ? a.preview
    : video
      ? { ok: true, title: null, description: null, image_url: youtubeThumbnailUrl(video), site_name: 'YouTube' }
      : a.preview;
  const fallbackTitle = video ? '유튜브 영상' : url;
  const title = (p?.ok && p.title) || fallbackTitle;

  /** 유튜브 영상이면 새 탭 대신 재생 창을 연다. 새 탭을 바라는 보조 키 클릭은 그대로 둔다. */
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    // 링크 클릭이 뒤의 카드·카드 창 클릭 처리로 번지지 않게 한다(영상이 아닐 때는 지금처럼 새 탭만 연다).
    e.stopPropagation();
    if (!video || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    setPlaying(true);
  };
  const viewer = playing && video && (
    <YoutubeViewer video={video} title={title} url={url} onClose={() => setPlaying(false)} />
  );
  const linkProps = {
    href: url,
    target: '_blank',
    rel: 'noopener noreferrer nofollow',
    onClick,
    ...(video ? { 'aria-haspopup': 'dialog' as const, title: '눌러서 바로 보기' } : {}),
  };

  if (!p?.ok) {
    return (
      <>
        <a {...linkProps} className="sb-link-url" data-testid="link-url-only">
          {url}
        </a>
        {viewer}
      </>
    );
  }
  return (
    <>
      <a {...linkProps} className={compact ? 'sb-link-card is-compact' : 'sb-link-card'} data-testid="link-card" data-youtube={video ? 'true' : undefined}>
        {p.image_url &&
          (video ? (
            // 영상 썸네일과 같은 ▶ 표시(.sb-thumb-wrap.is-video)
            <span className="sb-thumb-wrap is-video">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.image_url} alt="" referrerPolicy="no-referrer" loading="lazy" />
            </span>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.image_url} alt="" referrerPolicy="no-referrer" loading="lazy" />
          ))}
        <span className="sb-link-card-text">
          <span className="sb-link-card-title">{p.title ?? fallbackTitle}</span>
          {!compact && p.description && <span className="sb-link-card-desc">{p.description}</span>}
          <span className="sb-meta sb-truncate">{p.site_name ?? domain}</span>
        </span>
      </a>
      {viewer}
    </>
  );
}
