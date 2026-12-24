/**
 * 학부모용 성장 기록집 — 자료 모양, 고르기 규칙, 인쇄용 HTML.
 *
 * 화면(components/teacher/BookletModal.tsx)의 미리보기와 PDF가 같은 HTML을 쓴다.
 * 학부모에게 나가는 문서라 다음을 지킨다.
 *  - 아이의 글은 요약하지 않고 원문 그대로 싣는다.
 *  - 감정 패턴 분석은 AI 초안을 교사가 확인했을 때만 싣는다(lib/ai/bookletEmotion.ts).
 *  - 마음피드·별빛메일은 교사가 고른 것만 싣는다. 편지를 보낸 친구의 이름은 싣지 않는다.
 *  - 링크는 주소 없이 사이트 이름만 적는다(패들렛 등은 다른 아이 작품까지 보인다).
 */
import { EMOTION_META, type EmotionCategoryType, type EmotionType } from '@/types/domain';
import { DEFAULT_SUBJECT_COLOR, SUBJECT_COLOR, SUBJECT_LIST } from '@/lib/subjects';
import { GRADE_COLOR, GRADE_LABEL, type Grade } from '@/lib/learning';
import { formatDateInSeoul } from '@/lib/date';

export type BookletFile = { id: string; isPdf: boolean; url: string | null };
export type BookletCriterion = { title: string; grade: Grade | null };

/** 1학기 포트폴리오(평가피드백)와 배움성찰을 같은 모양으로 맞춘 활동 한 개 */
export type BookletActivity = {
  id: string;
  subject: string;
  title: string;
  unit: string | null;
  date: string;
  criteria: BookletCriterion[];
  answers: { question: string; answer: string }[];
  feedback: string[];
  parentComment: string | null;
  /** 온라인 작품의 사이트 이름 — 주소는 내려주지 않는다 */
  linkHosts: string[];
  files: BookletFile[];
};

export type BookletFeed = { id: string; emotionType: EmotionType; content: string; createdAt: string };
export type BookletLetter = { id: string; senderName: string; content: string; createdAt: string };

export type BookletData = {
  student: { id: string; name: string; studentNumber: number };
  className: string;
  range: { start: string; end: string };
  /** 평가피드백을 볼 수 없는 계정이면 빈 배열 */
  portfolio: BookletActivity[];
  learning: BookletActivity[];
  feeds: BookletFeed[];
  letters: BookletLetter[];
};

/** 학부모에게 보일 감정 패턴 분석 — 교사가 고칠 수 있다 */
export type BookletEmotion = { summary: string; pattern: string; homeTip: string };
/** AI 초안. teacherNotice는 교사만 보고 기록집에는 싣지 않는다. */
export type BookletEmotionDraft = BookletEmotion & { teacherNotice: string | null };

export type BookletOptions = {
  teacherNote: string;
  /** 교사가 확인한 감정 패턴 분석. 아직 확인하지 않았으면 null */
  emotion: BookletEmotion | null;
  showGrades: boolean;
  feedIds: ReadonlySet<string>;
  letterIds: ReadonlySet<string>;
  /** 실을 파일 id → 화면에서 만든 이미지 주소 */
  images: ReadonlyMap<string, string>;
};

/** 과목이 없는 포트폴리오(계획 실천·생활점검 등)를 묶는 이름 */
export const LIFE_SUBJECT = '생활';

/** 감정 카테고리 색 — design.md 2.5의 accent */
const CATEGORY: { key: EmotionCategoryType; label: string; color: string }[] = [
  { key: 'joy_vitality', label: '기쁨·활력', color: '#f59e0b' },
  { key: 'affection_bond', label: '애정·유대', color: '#ec4899' },
  { key: 'anxiety_tension', label: '불안·긴장', color: '#8b5cf6' },
  { key: 'sadness_lethargy', label: '슬픔·무기력', color: '#3b82f6' },
  { key: 'anger_rejection', label: '분노·거부', color: '#ef4444' },
  { key: 'social_emotions', label: '사회적 감정', color: '#14b8a6' },
];

/** 학년도(3월~이듬해 2월)의 첫날부터 오늘까지 */
export function schoolYearRange(today: string): { start: string; end: string } {
  const [year, month] = today.split('-').map(Number);
  return { start: `${month >= 3 ? year : year - 1}-03-01`, end: today };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: unknown): value is string =>
  typeof value === 'string' && DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

export function isBookletRange(range: { start: unknown; end: unknown }): range is { start: string; end: string } {
  return isDate(range.start) && isDate(range.end) && range.start <= range.end;
}

export function linkHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '온라인 자료';
  }
}

// ── 별빛메일 고르기 ──

/** "...", "그래", "괜찮아"처럼 실을 내용이 없는 짧은 글인지 */
export function isTrivialLetter(content: string): boolean {
  return content.replace(/[^\p{L}\p{N}]/gu, '').length < 10;
}

const WARM = /고마|고맙|감사|좋은|친절|착하|착한|잘하|잘해|최고|멋지|멋져|멋진|응원|파이팅|화이팅|행복|건강|축하|친하게|웃게|도와/;
const CAREFUL = /미안|싫|짜증|화나|화났|싸우|싸웠|싸움|때리|때려|때렸|욕|바보|멍청|죽|왕따|놀리|놀려/;

/** 고마움·칭찬·응원이 담기고 다툼·사과 이야기가 없는 편지 — 추천 표시일 뿐, 싣는 것은 교사가 고른다 */
export function isRecommendedLetter(content: string): boolean {
  return !isTrivialLetter(content) && WARM.test(content) && !CAREFUL.test(content);
}

/**
 * 편지 본문에서 다른 아이의 이름을 ○○으로 가린다.
 * 반 친구들은 성까지 붙은 이름을, 보낸 아이는 "세진이가"처럼 이름만 쓴 서명도 가린다.
 * 받는 아이 자신의 이름은 그대로 둔다.
 */
export function maskNames(content: string, params: { recipient: string; sender: string; classmates: string[] }): string {
  const names = new Set(params.classmates.filter((name) => name.length >= 2));
  if (params.sender.length >= 2) names.add(params.sender);
  if (params.sender.length >= 3) names.add(params.sender.slice(1));

  return [...names]
    .filter((name) => !params.recipient.includes(name))
    .sort((a, b) => b.length - a.length)
    .reduce((text, name) => text.replaceAll(name, '○○'), content);
}

// ── HTML ──

const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const text = (value: string) => escapeHtml(value.trim()).replace(/\r?\n/g, '<br>');

const dayLabel = (ymd: string) => {
  const [, month, day] = ymd.split('-').map(Number);
  return `${month}월 ${day}일`;
};
const dayOf = (iso: string) => dayLabel(formatDateInSeoul(new Date(iso)));

const subjectColor = (subject: string) =>
  subject === LIFE_SUBJECT ? '#6366f1' : SUBJECT_COLOR[subject] ?? DEFAULT_SUBJECT_COLOR;

/** 정해진 과목 순서 → 그 밖의 과목 → 생활 */
function groupBySubject(activities: BookletActivity[]): [string, BookletActivity[]][] {
  const groups = new Map<string, BookletActivity[]>();
  activities.forEach((item) => groups.set(item.subject, [...(groups.get(item.subject) ?? []), item]));
  const rank = (subject: string) => {
    if (subject === LIFE_SUBJECT) return 1000;
    const index = (SUBJECT_LIST as readonly string[]).indexOf(subject);
    return index < 0 ? 999 : index;
  };
  return [...groups].sort(([a], [b]) => rank(a) - rank(b));
}

export const BOOKLET_STYLES = `
@page { size: A4; margin: 12mm 13mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Pretendard, 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', sans-serif; color: #1e1b4b; font-size: 12.5px; line-height: 1.5; word-break: keep-all; overflow-wrap: anywhere; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
@media screen { body { max-width: 760px; margin: 0 auto; padding: 20px; background: #fff; } }
p, h1, h2, h3, h4, ul { margin: 0; padding: 0; }
small { color: #6b7280; font-size: 11.5px; }
.hero { margin-bottom: 14px; padding: 22px 26px; border-radius: 18px; background: linear-gradient(155deg, #30246d, #504294 60%, #7466b7); color: #fff; }
.hero h1 { font-size: 27px; }
.hero p { color: #dcd4ff; }
.hero .kicker { color: #ffe47b; font-weight: 700; }
.tiles { display: flex; gap: 10px; margin-bottom: 12px; }
.tile { flex: 1; padding: 10px 14px; border: 1px solid #e0e7ff; border-radius: 14px; }
.tile b { display: block; font-size: 20px; line-height: 1.3; }
.tile span { color: #6b7280; font-size: 12px; }
.two { display: flex; gap: 12px; }
.two .box { flex: 1; min-width: 0; }
.box { margin-bottom: 12px; padding: 14px 16px; border: 1px solid #e0e7ff; border-radius: 14px; break-inside: avoid; }
.box h2 { margin-bottom: 8px; color: #312e81; font-size: 15px; }
.donut { display: flex; align-items: center; gap: 14px; }
.donut svg { flex-shrink: 0; }
.legend { flex: 1; list-style: none; }
.legend li { display: flex; align-items: center; gap: 7px; }
.legend i { width: 10px; height: 10px; border-radius: 3px; }
.legend b { margin-left: auto; }
.bar { display: flex; align-items: center; gap: 8px; margin: 3px 0; }
.bar span { width: 34px; white-space: nowrap; }
.bar div { flex: 1; height: 9px; border-radius: 9px; background: #f0ebff; }
.bar i { display: block; height: 9px; border-radius: 9px; }
.bar b { width: 30px; text-align: right; font-size: 12px; }
.months { display: flex; align-items: flex-end; gap: 12px; }
.month { flex: 1; max-width: 70px; text-align: center; font-size: 11.5px; }
.month em { color: #6b7280; font-style: normal; }
.stack { overflow: hidden; border-radius: 5px 5px 0 0; }
.memo { border-color: #e8dcb9; background: #fffdf5; }
.section { break-before: page; }
.section.is-following { margin-top: 22px; break-before: auto; }
.section > h2 { margin-bottom: 6px; padding-bottom: 6px; border-bottom: 2px solid #e0e7ff; color: #30276d; font-size: 20px; break-after: avoid; }
.section > .lead { margin-bottom: 10px; color: #6b7280; break-after: avoid; }
h4 { margin: 14px 0 6px; font-size: 15px; break-after: avoid; }
.columns { columns: 2; column-gap: 10px; }
article { margin-bottom: 8px; padding: 9px 13px; border: 1px solid #e0e7ff; border-left: 4px solid; border-radius: 12px; break-inside: avoid; }
h3 { font-size: 14px; line-height: 1.4; }
.criteria { margin-top: 5px; color: #6b7280; font-size: 12px; list-style: none; }
.grade { display: inline-block; margin-left: 4px; padding: 0 7px; border-radius: 99px; font-size: 11px; font-weight: 700; }
.pics { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin: 8px 0; }
.pics img { max-width: 100%; max-height: 190px; border-radius: 8px; }
.pics img.is-doc { max-width: 48%; max-height: 300px; border: 1px solid #e0e7ff; }
.qa { margin-top: 7px; }
.qa .q { color: #6b7280; font-size: 12px; }
.qa .a { font-weight: 600; }
.link { margin-top: 6px; color: #6b7280; font-size: 12px; }
.comment { margin-top: 7px; padding: 6px 10px; border-radius: 9px; background: #f5f3ff; }
.comment b { display: block; color: #4f46e5; font-size: 11.5px; }
.comment.is-parent { border: 1px solid #e8dcb9; background: #fffdf5; }
.comment.is-parent b { color: #a16207; }
.note { margin-bottom: 10px; padding: 9px 13px; border: 1px solid #e8dcb9; border-radius: 12px; background: #fffdf5; break-inside: avoid; }
.insight { margin-bottom: 10px; padding: 11px 15px; border: 1px solid #e0e7ff; border-left: 4px solid #8b5cf6; border-radius: 12px; break-inside: avoid; }
.insight b { display: block; margin-bottom: 3px; color: #4f46e5; font-size: 13px; }
.note.is-letter { border-color: #e0e7ff; background: #f5f3ff; }
`;

function donutHtml(counts: Map<EmotionCategoryType, number>, total: number): string {
  const radius = 54;
  const length = 2 * Math.PI * radius;
  let offset = 0;
  const arcs = CATEGORY.map(({ key, color }) => {
    const count = counts.get(key) ?? 0;
    if (count === 0) return '';
    const arc = (length * count) / total;
    // 조각 사이를 2px 띄운다. 한 가지 감정뿐이면 띄우지 않는다.
    const drawn = count === total ? length : Math.max(arc - 2, 1);
    const html = `<circle cx="70" cy="70" r="${radius}" fill="none" stroke="${color}" stroke-width="22" stroke-dasharray="${drawn} ${length}" stroke-dashoffset="${-offset}" transform="rotate(-90 70 70)"/>`;
    offset += arc;
    return html;
  }).join('');
  const legend = CATEGORY.filter(({ key }) => counts.get(key))
    .map(({ key, label, color }) => `<li><i style="background:${color}"></i>${label}<b>${counts.get(key)}번</b></li>`)
    .join('');
  return `<div class="donut"><svg width="130" height="130" viewBox="0 0 140 140">${arcs}<text x="70" y="68" text-anchor="middle" font-size="24" font-weight="800" fill="#1e1b4b">${total}번</text><text x="70" y="86" text-anchor="middle" font-size="11" fill="#6b7280">마음 기록</text></svg><ul class="legend">${legend}</ul></div>`;
}

function monthsHtml(feeds: BookletFeed[]): string {
  const months = new Map<string, Map<EmotionCategoryType, number>>();
  [...feeds].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).forEach((feed) => {
    const key = formatDateInSeoul(new Date(feed.createdAt)).slice(0, 7);
    const counts = months.get(key) ?? new Map<EmotionCategoryType, number>();
    const category = EMOTION_META[feed.emotionType].category;
    counts.set(category, (counts.get(category) ?? 0) + 1);
    months.set(key, counts);
  });
  const totalOf = (counts: Map<EmotionCategoryType, number>) => [...counts.values()].reduce((a, b) => a + b, 0);
  const max = Math.max(...[...months.values()].map(totalOf));
  return `<div class="months">${[...months].map(([key, counts]) => `<div class="month"><span>${totalOf(counts)}</span><div class="stack">${[...CATEGORY].reverse()
    .filter((c) => counts.get(c.key))
    .map((c) => `<div style="height:${((counts.get(c.key)! / max) * 110).toFixed(1)}px;background:${c.color}"></div>`)
    .join('')}</div><em>${Number(key.slice(5))}월</em></div>`).join('')}</div>`;
}

function activityHtml(item: BookletActivity, options: BookletOptions, showSubject: boolean): string {
  const color = subjectColor(item.subject);
  const meta = [
    showSubject ? `<b style="color:${color}">${escapeHtml(item.subject)}</b>` : '',
    item.unit ? escapeHtml(item.unit) : '',
    dayOf(item.date),
  ].filter(Boolean).join(' · ');

  // 배움성찰은 질문이 곧 평가요소라, 등급을 켰을 때만 평가요소 줄을 따로 보여준다.
  const criteria = item.criteria.filter((c) => showSubject || (options.showGrades && c.grade));
  const criteriaHtml = criteria.map((c) => {
    const grade = options.showGrades && c.grade
      ? `<span class="grade" style="background:${GRADE_COLOR[c.grade].bg};color:${GRADE_COLOR[c.grade].text}">${GRADE_LABEL[c.grade]}</span>`
      : '';
    return `<li>· ${escapeHtml(c.title)}${grade}</li>`;
  }).join('');

  const pics = item.files
    .filter((file) => options.images.has(file.id))
    .map((file) => `<img alt="" class="${file.isPdf ? 'is-doc' : ''}" src="${escapeHtml(options.images.get(file.id)!)}">`)
    .join('');

  return `<article style="border-left-color:${color}"><h3>${escapeHtml(item.title)}</h3><small>${meta}</small>${
    criteriaHtml ? `<ul class="criteria">${criteriaHtml}</ul>` : ''}${
    pics ? `<div class="pics">${pics}</div>` : ''}${
    item.answers.map((qa) => `<div class="qa"><p class="q">${escapeHtml(qa.question)}</p><p class="a">${text(qa.answer)}</p></div>`).join('')}${
    item.linkHosts.map((host) => `<p class="link">🔗 온라인 작품이 있어요 (${escapeHtml(host)})</p>`).join('')}${
    item.feedback.length > 0 ? `<div class="comment"><b>선생님 피드백</b>${item.feedback.map(text).join('<br>')}</div>` : ''}${
    item.parentComment ? `<div class="comment is-parent"><b>부모님 한마디</b>${text(item.parentComment)}</div>` : ''}</article>`;
}

function subjectBarsHtml(activities: BookletActivity[]): string {
  const groups = groupBySubject(activities);
  const max = Math.max(...groups.map(([, items]) => items.length));
  return groups.map(([subject, items]) =>
    `<div class="bar"><span>${escapeHtml(subject)}</span><div><i style="width:${(items.length / max) * 100}%;background:${subjectColor(subject)}"></i></div><b>${items.length}개</b></div>`,
  ).join('');
}

/** 기록집 전체 HTML. 자료가 없는 칸은 그리지 않는다. */
export function buildBookletHtml(data: BookletData, options: BookletOptions): string {
  const { portfolio, learning, feeds } = data;
  const all = [...portfolio, ...learning];

  const byCategory = new Map<EmotionCategoryType, number>();
  const byEmotion = new Map<EmotionType, number>();
  feeds.forEach((feed) => {
    const { category } = EMOTION_META[feed.emotionType];
    byCategory.set(category, (byCategory.get(category) ?? 0) + 1);
    byEmotion.set(feed.emotionType, (byEmotion.get(feed.emotionType) ?? 0) + 1);
  });
  const topEmotion = [...byEmotion].sort((a, b) => b[1] - a[1])[0];

  const tile = (value: string, label: string) => `<div class="tile"><b>${value}</b><span>${label}</span></div>`;
  const tiles = [
    portfolio.length > 0 ? tile(`${portfolio.length}개`, '📁 1학기 포트폴리오') : '',
    learning.length > 0 ? tile(`${learning.length}개`, '📚 배움성찰') : '',
    feeds.length > 0 ? tile(`${feeds.length}번`, '💭 마음 기록') : '',
    topEmotion ? tile(EMOTION_META[topEmotion[0]].label, '⭐ 가장 자주 고른 감정') : '',
  ].join('');

  const overview = [
    feeds.length > 0 ? `<div class="box"><h2>마음 한눈에 보기</h2>${donutHtml(byCategory, feeds.length)}</div>` : '',
    all.length > 0 ? `<div class="box"><h2>과목별 활동</h2>${subjectBarsHtml(all)}</div>` : '',
  ].join('');

  const pickedFeeds = feeds.filter((feed) => options.feedIds.has(feed.id));
  const pickedLetters = data.letters.filter((letter) => options.letterIds.has(letter.id));

  const insights = options.emotion
    ? ([['한눈에 보는 마음', options.emotion.summary], ['반복된 감정과 변화', options.emotion.pattern], ['가정에서 함께해 주세요', options.emotion.homeTip]] as const)
      .filter(([, body]) => body.trim())
      .map(([label, body]) => `<div class="insight"><b>${label}</b>${text(body)}</div>`)
      .join('')
    : '';

  const section = (title: string, lead: string, body: string, following = false) =>
    `<section class="section${following ? ' is-following' : ''}"><h2>${title}</h2><p class="lead">${lead}</p>${body}</section>`;

  const sections = [
    portfolio.length > 0
      ? section('📁 1학기 포트폴리오', '활동마다 아이의 성찰과 선생님 피드백, 부모님이 남겨 주신 말씀을 함께 실었습니다.',
        `<div class="columns">${groupBySubject(portfolio).flatMap(([, items]) => items).map((item) => activityHtml(item, options, true)).join('')}</div>`)
      : '',
    learning.length > 0
      ? section('📚 배움성찰', '아이가 쓴 글은 고치지 않고 그대로 실었습니다.',
        groupBySubject(learning).map(([subject, items]) =>
          `<h4 style="color:${subjectColor(subject)}">${escapeHtml(subject)}</h4>${items.map((item) => activityHtml(item, options, false)).join('')}`).join(''))
      : '',
    insights
      ? section('💜 감정 패턴 분석', '마음피드 기록을 바탕으로 AI가 정리하고 선생님이 확인한 내용입니다. 심리 검사나 진단이 아닙니다.', insights)
      : '',
    pickedFeeds.length > 0
      ? section('💭 마음피드', '그동안 남긴 마음 가운데 선생님이 고른 글입니다.',
        `<div class="columns">${pickedFeeds.map((feed) => `<div class="note"><small>${dayOf(feed.createdAt)} · ${EMOTION_META[feed.emotionType].label}</small><p>${text(feed.content)}</p></div>`).join('')}</div>`,
        insights !== '')
      : '',
    pickedLetters.length > 0
      ? section('💌 친구들이 보낸 별빛메일', '친구들에게 받은 편지 가운데 선생님이 고른 글입니다.',
        `<div class="columns">${pickedLetters.map((letter) => `<div class="note is-letter"><small>${dayOf(letter.createdAt)} · 같은 반 친구가</small><p>${text(letter.content)}</p></div>`).join('')}</div>`,
        insights !== '' || pickedFeeds.length > 0)
      : '',
  ].join('');

  const note = options.teacherNote.trim();
  const name = escapeHtml(data.student.name);
  const [startYear] = data.range.start.split('-');
  const [endYear] = data.range.end.split('-');
  const rangeLabel = `${startYear}년 ${dayLabel(data.range.start)} ~ ${endYear === startYear ? '' : `${endYear}년 `}${dayLabel(data.range.end)}`;

  return `<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><title>${name} 성장 기록집</title><style>${BOOKLET_STYLES}</style></head>
<body>
<div class="hero"><p class="kicker">✦ 별빛로그 성장 기록집</p><h1>${name}</h1><p>${escapeHtml(data.className)} · ${rangeLabel}</p></div>
${tiles ? `<div class="tiles">${tiles}</div>` : '<p>이 기간에 남긴 기록이 없습니다.</p>'}
${overview ? `<div class="two">${overview}</div>` : ''}
${feeds.length > 0 ? `<div class="box"><h2>월별 마음 기록</h2>${monthsHtml(feeds)}</div>` : ''}
${note ? `<div class="box memo"><h2>선생님 한마디</h2><p>${text(note)}</p></div>` : ''}
${sections}
</body>
</html>`;
}
