/**
 * 유튜브 링크 → 화면 안 재생(2026-12-02 사용자 요청).
 *
 * 별빛보드 링크 첨부가 유튜브 영상이면 새 탭으로 보내지 않고 작업장 위에서 바로 재생한다.
 * 영상과 플레이어는 유튜브 서버에서 학생 기기로 바로 오므로 별빛로그 서버·DB 요청은 늘지 않는다.
 * 주소 해석은 브라우저에서 하고, 저장된 링크(sb_attachments.url)는 그대로 둔다.
 */

/** 유튜브 영상 id는 11자(영문·숫자·-·_). */
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** 영상으로 보는 유튜브 주소의 호스트. 채널·재생목록만 있는 주소는 아래에서 걸러진다. */
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com']);
const SHORT_HOSTS = new Set(['youtu.be', 'www.youtu.be']);

/** 경로가 `/<접두>/<id>` 모양인 유튜브 주소(쇼츠·퍼가기·라이브·예전 /v/). */
const PATH_PREFIXES = ['shorts', 'embed', 'live', 'v'];

export type YoutubeVideo = {
  id: string;
  /** 시작 위치(초). 주소의 t=·start=에서 읽는다. */
  start: number | null;
};

/** `t=90`, `t=90s`, `t=1m30s`, `t=1h2m3s`를 초로 바꾼다. 읽을 수 없으면 null. */
export function parseYoutubeTime(value: string | null): number | null {
  if (!value) return null;
  const text = value.trim().toLowerCase();
  if (/^\d+$/.test(text)) return Number(text) || null;
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(text);
  if (!match || !text) return null;
  const [, h = '0', m = '0', s = '0'] = match;
  const seconds = Number(h) * 3600 + Number(m) * 60 + Number(s);
  return seconds > 0 ? seconds : null;
}

/** 유튜브 영상 주소면 영상 id와 시작 위치를, 아니면(다른 사이트·채널·재생목록만) null을 돌려준다. */
export function parseYoutube(url: string | null | undefined): YoutubeVideo | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname.split('/').filter(Boolean);

  let id: string | undefined;
  if (SHORT_HOSTS.has(host)) {
    id = segments[0];
  } else if (YOUTUBE_HOSTS.has(host)) {
    if (segments[0] === 'watch') id = parsed.searchParams.get('v') ?? undefined;
    else if (PATH_PREFIXES.includes(segments[0])) id = segments[1];
  }
  if (!id || !VIDEO_ID.test(id)) return null;

  const start = parseYoutubeTime(parsed.searchParams.get('t') ?? parsed.searchParams.get('start'));
  return { id, start };
}

/**
 * 화면 안 플레이어 주소. 학생 화면이라 youtube-nocookie(재생 전까지 유튜브 쿠키를 남기지 않음)를 쓴다.
 * 창을 연 것이 곧 재생하겠다는 뜻이라 자동 재생하고, 끝난 뒤 추천 영상은 같은 채널 것만 보인다(rel=0).
 */
export function youtubeEmbedUrl(video: YoutubeVideo): string {
  const params = new URLSearchParams({ autoplay: '1', rel: '0', playsinline: '1' });
  if (video.start) params.set('start', String(video.start));
  return `https://www.youtube-nocookie.com/embed/${video.id}?${params.toString()}`;
}

/**
 * 유튜브가 공개로 주는 영상 대표 이미지(480×360). 링크 미리보기를 못 가져온 유튜브 링크도
 * 주소 글자 대신 썸네일 카드로 보이게 한다 — 유튜브는 서버에서 가져오는 미리보기를 자주 막는다.
 */
export function youtubeThumbnailUrl(video: YoutubeVideo): string {
  return `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`;
}
