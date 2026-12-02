'use client';

/**
 * YoutubePlayer — 카드 창 머리 아래에 붙는 유튜브 플레이어(2026-12-02 사용자 요청)
 * 창 위쪽에 고정(sticky)되어, 아래 내용을 스크롤하는 동안에도 영상이 계속 보인다.
 *
 * 재생할 때만 iframe을 붙이고 멈추면 떼어 낸다. 유튜브 플레이어는 무거워서 카드마다 미리 붙여 두면 크롬북에서 보드가 느려진다.
 * 퍼가기가 막힌 영상·학교 필터링에 대비해 "유튜브에서 보기" 링크를 늘 함께 둔다.
 * iframe에 referrerPolicy="no-referrer"를 쓰지 않는다 — 유튜브는 출처 정보가 없으면 재생 오류(153)를 낸다.
 */
import { useEffect, useRef } from 'react';
import { youtubeEmbedUrl, type YoutubeVideo } from '@/lib/starboard/youtube';

type Props = {
  video: YoutubeVideo;
  title: string;
  /** 원래 링크 — 유튜브에서 직접 보기 */
  url: string;
  onStop: () => void;
};

export default function YoutubePlayer({ video, title, url, onStop }: Props) {
  const box = useRef<HTMLDivElement>(null);
  // 첨부 칸(아래쪽)에서 눌러 재생하므로 카드 창을 맨 위로 올려 영상과 제목을 함께 보여 준다.
  useEffect(() => {
    box.current?.closest('.sb-modal')?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  return (
    <div ref={box} className="sb-video-player" data-testid="youtube-player">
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
      <div className="sb-video-player-foot">
        <span className="sb-video-player-title">{title}</span>
        <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="sb-video-player-link">
          유튜브에서 보기 <span aria-hidden="true">↗</span>
        </a>
        <button type="button" className="sb-text-btn" onClick={onStop}>
          영상 닫기
        </button>
      </div>
    </div>
  );
}
