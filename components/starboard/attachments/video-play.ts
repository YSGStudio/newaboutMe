'use client';

/**
 * 유튜브 영상을 카드 창 안에서 재생하는 상태(2026-12-02 사용자 요청: 화면 전체를 가리는 창 대신 카드 창을 넓혀 재생).
 *
 * 보드(Kanban)가 "지금 재생 중인 링크 첨부 id"를 들고 있고, 카드 창이 이 값을 보고 플레이어를 붙인다.
 * 보드 위 카드의 유튜브 링크를 누르면 카드 창만 연다(제목·내용부터 보이게, 2026-12-02 사용자 요청).
 * 재생은 카드 창 안의 첨부 영상을 눌렀을 때만 하고, 카드 창을 닫으면 멈춘다.
 * 제공자가 없는 곳에서는 링크 카드가 예전처럼 새 탭으로 연다.
 */
import { createContext, useContext } from 'react';

export type VideoPlay = {
  /** 재생 중인 링크 첨부 id */
  playingId: string | null;
  /** 카드 창 안에서 이 첨부 영상을 재생한다 */
  play: (attachmentId: string) => void;
  /** 이 첨부가 달린 카드 창을 연다(재생하지 않음) — 보드 위 카드의 링크용 */
  openCardOf: (attachmentId: string) => void;
  stop: () => void;
};

export const VideoPlayContext = createContext<VideoPlay | null>(null);

export const useVideoPlay = () => useContext(VideoPlayContext);
