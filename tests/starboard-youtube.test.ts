import { describe, expect, it } from "vitest";
import { parseYoutube, parseYoutubeTime, youtubeEmbedUrl, youtubeThumbnailUrl } from "@/lib/starboard/youtube";

const ID = "dQw4w9WgXcQ";

describe("유튜브 영상 주소 해석", () => {
  it("보통 주소·짧은 주소·모바일·쇼츠·퍼가기·라이브 주소에서 영상 id를 읽는다", () => {
    for (const url of [
      `https://www.youtube.com/watch?v=${ID}`,
      `https://youtube.com/watch?v=${ID}&list=PL123&index=2`,
      `https://m.youtube.com/watch?v=${ID}`,
      `https://youtu.be/${ID}`,
      `https://youtu.be/${ID}?si=abc`,
      `https://www.youtube.com/shorts/${ID}`,
      `https://www.youtube.com/embed/${ID}`,
      `https://www.youtube-nocookie.com/embed/${ID}`,
      `https://www.youtube.com/live/${ID}?feature=share`,
      `http://www.youtube.com/watch?v=${ID}`,
    ]) {
      expect(parseYoutube(url), url).toEqual({ id: ID, start: null });
    }
  });

  it("시작 위치(t=, start=)를 초로 읽는다", () => {
    expect(parseYoutube(`https://youtu.be/${ID}?t=90`)?.start).toBe(90);
    expect(parseYoutube(`https://www.youtube.com/watch?v=${ID}&t=1m30s`)?.start).toBe(90);
    expect(parseYoutube(`https://www.youtube.com/embed/${ID}?start=42`)?.start).toBe(42);
  });

  it("영상이 아닌 주소는 null — 그대로 새 탭으로 연다", () => {
    for (const url of [
      "https://www.youtube.com/playlist?list=PL123",
      "https://www.youtube.com/@channel",
      "https://www.youtube.com/channel/UC123",
      "https://www.youtube.com/",
      "https://www.youtube.com/watch?v=short",
      `https://www.youtube.com/watch?v=${ID}x`,
      `https://notyoutube.com/watch?v=${ID}`,
      `https://www.youtube.com.evil.example/watch?v=${ID}`,
      `javascript:alert(1)//youtu.be/${ID}`,
      "https://example.com",
      "주소 아님",
      "",
      null,
      undefined,
    ]) {
      expect(parseYoutube(url), String(url)).toBeNull();
    }
  });
});

describe("유튜브 시작 시각", () => {
  it("숫자·h/m/s 표기를 초로 바꾸고, 읽을 수 없으면 null", () => {
    expect(parseYoutubeTime("75")).toBe(75);
    expect(parseYoutubeTime("75s")).toBe(75);
    expect(parseYoutubeTime("2m")).toBe(120);
    expect(parseYoutubeTime("1h2m3s")).toBe(3723);
    expect(parseYoutubeTime("0")).toBeNull();
    expect(parseYoutubeTime("abc")).toBeNull();
    expect(parseYoutubeTime("")).toBeNull();
    expect(parseYoutubeTime(null)).toBeNull();
  });
});

describe("화면 안 플레이어 주소", () => {
  it("youtube-nocookie로 자동 재생하고 시작 위치를 붙인다", () => {
    expect(youtubeEmbedUrl({ id: ID, start: null })).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1&rel=0&playsinline=1`,
    );
    expect(youtubeEmbedUrl({ id: ID, start: 90 })).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1&rel=0&playsinline=1&start=90`,
    );
  });
});

describe("미리보기 없는 유튜브 링크의 썸네일", () => {
  it("영상 id로 유튜브 공개 썸네일 주소를 만든다", () => {
    expect(youtubeThumbnailUrl({ id: ID, start: 90 })).toBe(`https://i.ytimg.com/vi/${ID}/hqdefault.jpg`);
  });
});
