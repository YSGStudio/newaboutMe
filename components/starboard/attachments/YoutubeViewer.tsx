'use client';

/**
 * YoutubeViewer — 유튜브 링크를 작업장 위에서 바로 재생하는 창(2026-12-02 사용자 요청)
 *
 * 링크를 눌렀을 때만 플레이어(iframe)를 붙이고, 닫으면 떼어 낸다. 유튜브 플레이어는 무거워서
 * 카드마다 미리 붙여 두면 크롬북에서 보드가 느려지기 때문이다. 재생·전체 화면은 유튜브 플레이어가 한다.
 * 퍼가기가 막힌 영상·학교 필터링에 대비해 "유튜브에서 보기" 링크를 늘 함께 둔다.
 *
 * - 바탕은 이미지 크게 보기와 같은 `.sb-zoom`, 닫기는 학생별 현황 창과 같은 오른쪽 위 원형 버튼
 * - body로 포털한다. 카드 안(드래그 영역)·카드 창 안에서 열려도 위치가 어긋나지 않게 하고,
 *   창 안의 클릭·키 입력이 뒤의 카드 열기·드래그·카드 창 닫기로 번지지 않게 여기서 멈춘다
 * - iframe에 referrerPolicy="no-referrer"를 쓰지 않는다 — 유튜브는 출처 정보가 없으면 재생 오류(153)를 낸다
 */
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { youtubeEmbedUrl, type YoutubeVideo } from '@/lib/starboard/youtube';

type Props = {
  video: YoutubeVideo;
  /** 창 머리에 보일 제목(링크 미리보기 제목, 없으면 주소) */
  title: string;
  /** 원래 링크 — 유튜브에서 직접 보기 */
  url: string;
  onClose: () => void;
};

export default function YoutubeViewer({ video, title, url, onClose }: Props) {
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // 연 버튼으로 초점을 돌려주고, 열려 있는 동안 뒤 페이지 스크롤을 막는다.
    const trigger = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);

  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`영상 보기 · ${title}`}
      className="sb-zoom sb-video-viewer"
      data-testid="youtube-viewer"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onPointerDown={stop}
      onKeyDown={(e) => {
        // 창이 body로 포털돼도 React 이벤트는 카드·카드 창으로 거슬러 올라간다. Esc는 이 창만 닫는다.
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
      }}
    >
      <button ref={closeButton} type="button" className="sb-icon-btn sb-fullscreen-close" onClick={onClose} aria-label="영상 닫기" title="닫기">
        ×
      </button>
      <div className="sb-video-viewer-body" onClick={stop}>
        <div className="sb-video-frame">
          <iframe
            src={youtubeEmbedUrl(video)}
            title={title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            data-testid="youtube-iframe"
          />
        </div>
        <div className="sb-video-viewer-foot">
          <span className="sb-video-viewer-title">{title}</span>
          <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="sb-video-viewer-link">
            유튜브에서 보기 <span aria-hidden="true">↗</span>
          </a>
        </div>
      </div>
    </div>,
    document.body,
  );
}
