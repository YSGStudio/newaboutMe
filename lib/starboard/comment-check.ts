/**
 * 별빛보드 학생 댓글 검사 (2026-11-30 사용자 요청)
 * 의미 없는 반복 댓글, 욕설, 비방이 들어간 댓글이면 저장하지 않고 다시 쓰라고 안내한다.
 *
 * 1) 간단 검사(quickCheck) — AI 없이 바로 거른다: 같은 글자만 반복("ㅋㅋㅋㅋ"), 자음·모음만("ㅎㅎ"),
 *    방금 쓴 댓글과 똑같은 글, 금지어. 비용이 없고 빠르다.
 * 2) AI 검사(aiCheck) — 돌려 말하는 비방·욕설, 뜻 없는 글을 본다. 댓글 글과 카드 제목만 보내고
 *    학생 이름은 보내지 않는다(store: false). 교사의 월 AI 한도에는 세지 않는다(사용자 결정).
 *    AI가 응답하지 않거나 형식이 틀리면 간단 검사 결과만 믿고 저장한다(수업 흐름을 막지 않기 위해).
 * 교사 댓글은 검사하지 않는다.
 */
export const COMMENT_MAX = 300;

export type CheckReason = 'empty' | 'too_long' | 'repeat' | 'duplicate' | 'profanity' | 'insult' | 'meaningless';
export type CheckResult = { ok: true } | { ok: false; reason: CheckReason; message: string };

/** 학생에게 보여 줄 안내 문구(해요체, 쉬운 말) */
export const CHECK_MESSAGE: Record<CheckReason, string> = {
  empty: '댓글 내용을 적어 주세요.',
  too_long: `댓글은 ${COMMENT_MAX}자까지 쓸 수 있어요.`,
  repeat: '같은 글자만 반복한 댓글은 올릴 수 없어요. 친구 글에 대한 생각을 문장으로 적어 볼까요?',
  duplicate: '방금 쓴 댓글과 똑같아요. 다른 생각을 적어 주세요.',
  profanity: '나쁜 말이 들어 있어요. 고운 말로 다시 적어 주세요.',
  insult: '친구를 놀리거나 깎아내리는 말이 들어 있어요. 친구가 기분 좋게 읽을 수 있게 다시 적어 주세요.',
  meaningless: '뜻을 알기 어려운 댓글이에요. 친구 글에 대한 내 생각을 문장으로 적어 주세요.',
};

const fail = (reason: CheckReason): CheckResult => ({ ok: false, reason, message: CHECK_MESSAGE[reason] });

/** 대표적인 욕설·비하 표현. 띄어쓰기·특수문자로 쪼갠 것도 잡도록 공백과 기호를 지운 뒤 비교한다. */
const BANNED = [
  '시발', '씨발', '씨빨', '시바', '씨바', 'ㅅㅂ', 'ㅆㅂ', '병신', 'ㅂㅅ', '븅신', '좆', 'ㅈ같', '존나', 'ㅈㄴ',
  '개새끼', '개새', '새끼', '지랄', 'ㅈㄹ', '미친놈', '미친년', '미친새', '닥쳐', '꺼져', '등신', '찐따', '애미', '느금',
];

/** 비교용: 공백·기호·숫자를 빼고 소문자로 */
function squash(text: string): string {
  return text.toLowerCase().replace(/[\s\d.,!?~^*_\-+=/\\|'"`()[\]{}<>@#$%&:;]+/g, '');
}

/**
 * AI 없이 거르는 검사.
 * @param recent 같은 학생이 이 카드에 남긴 최근 댓글들(똑같은 글 반복 막기)
 */
export function quickCheck(raw: string, recent: string[] = []): CheckResult {
  const text = raw.trim();
  if (!text) return fail('empty');
  if (text.length > COMMENT_MAX) return fail('too_long');
  const flat = squash(text);
  if (BANNED.some((w) => flat.includes(w))) return fail('profanity');
  // 한글 자음·모음만으로 된 글("ㅋㅋㅋ", "ㅎㅇ", "ㅠㅠ")
  if (flat.length > 0 && /^[ㄱ-ㅎㅏ-ㅣ]+$/.test(flat)) return fail('repeat');
  // 같은 글자만 4번 이상("ㅋㅋㅋㅋ", "아아아아", "!!!!!") 또는 두 글자 묶음만 3번 이상("하이하이하이")
  // "좋아좋아"처럼 두 번 반복한 말은 막지 않는다.
  const compact = [...text.replace(/\s+/g, '')];
  if (compact.length >= 4 && new Set(compact).size === 1) return fail('repeat');
  if (compact.length >= 6 && compact.length % 2 === 0) {
    const unit = compact.slice(0, 2).join('');
    if (compact.join('') === unit.repeat(compact.length / 2)) return fail('repeat');
  }
  if (recent.some((r) => squash(r) === flat && flat.length > 0)) return fail('duplicate');
  return { ok: true };
}

export const AI_COMMENT_SYSTEM = [
  '너는 초등학교 학급 게시판의 댓글을 검사하는 도우미다.',
  '학생이 친구 카드에 단 댓글이 다음 중 하나인지 판단한다.',
  '- profanity: 욕설, 비속어, 초성·변형으로 숨긴 욕',
  '- insult: 친구를 놀리거나 깎아내리거나 외모·능력을 비하하는 말, 따돌림을 부추기는 말',
  '- meaningless: 아무 뜻이 없는 글자 나열, 키보드를 막 친 글, 같은 말 반복',
  '짧더라도 칭찬·공감·질문·의견("좋아요", "멋져!", "나도 그렇게 생각해")은 괜찮다(ok).',
  '확실하지 않으면 ok로 판단한다.',
  '반드시 JSON 한 개로만 답한다: {"verdict":"ok"|"profanity"|"insult"|"meaningless"}',
].join('\n');

export function buildAiCommentPrompt(comment: string, cardTitle: string): string {
  return `카드 제목: ${cardTitle.slice(0, 100)}\n댓글: ${comment}`;
}

/** AI 응답 해석. 알아볼 수 없으면 null(=AI 판단 없음). */
export function parseAiVerdict(text: string): CheckResult | null {
  try {
    const v = (JSON.parse(text) as { verdict?: unknown }).verdict;
    if (v === 'ok') return { ok: true };
    if (v === 'profanity' || v === 'insult' || v === 'meaningless') return fail(v);
    return null;
  } catch {
    return null;
  }
}
