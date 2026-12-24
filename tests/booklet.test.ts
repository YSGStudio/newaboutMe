import { describe, expect, it } from 'vitest';
import {
  buildBookletHtml, isRecommendedLetter, isTrivialLetter, linkHost, maskNames, schoolYearRange,
  type BookletActivity, type BookletData, type BookletOptions,
} from '@/lib/booklet';

const activity = (over: Partial<BookletActivity> = {}): BookletActivity => ({
  id: 'a1', subject: '국어', title: '제안하는 글', unit: '3단원', date: '2026-10-01T00:00:00Z',
  criteria: [{ title: '제안하는 내용', grade: 'mid' }], answers: [{ question: '질문', answer: '답' }],
  feedback: ['잘했어'], parentComment: null, linkHosts: [], files: [{ id: 'f1', isPdf: false, url: 'https://x' }], ...over,
});
const data = (over: Partial<BookletData> = {}): BookletData => ({
  student: { id: 's1', name: '홍길동', studentNumber: 1 }, className: '4학년 2반',
  range: { start: '2026-03-01', end: '2026-12-24' }, portfolio: [], learning: [activity()],
  feeds: [
    { id: 'm1', emotionType: 'joyful', content: '체육이 재밌었다', createdAt: '2026-04-01T00:00:00Z' },
    { id: 'm2', emotionType: 'sad', content: '비밀 이야기', createdAt: '2026-05-01T00:00:00Z' },
  ],
  letters: [{ id: 'l1', senderName: '김철수', content: '같이 놀아줘서 고마워', createdAt: '2026-06-01T00:00:00Z' }], ...over,
});
const options = (over: Partial<BookletOptions> = {}): BookletOptions => ({
  teacherNote: '', emotion: null, showGrades: false, feedIds: new Set(), letterIds: new Set(), images: new Map(), ...over,
});

describe('schoolYearRange', () => {
  it('3월부터 그해, 1~2월은 지난해 3월부터', () => {
    expect(schoolYearRange('2026-12-24').start).toBe('2026-03-01');
    expect(schoolYearRange('2027-02-10').start).toBe('2026-03-01');
    expect(schoolYearRange('2027-03-01').start).toBe('2027-03-01');
  });
});

describe('별빛메일 고르기', () => {
  it('내용 없는 짧은 글을 가려낸다', () => {
    expect(isTrivialLetter('...')).toBe(true);
    expect(isTrivialLetter('알겠어..........................')).toBe(true);
    expect(isTrivialLetter('은우야 나와 같이 놀아줘서 고마워')).toBe(false);
  });
  it('고마움·칭찬은 추천하고 사과·다툼은 추천하지 않는다', () => {
    expect(isRecommendedLetter('언제나 나를 웃게 해줘서 고마워')).toBe(true);
    expect(isRecommendedLetter('장난칠 때 내가 심했던 것 같아 미안해')).toBe(false);
    expect(isRecommendedLetter('어제 싸웠지만 그래도 고마워 친구야')).toBe(false);
  });
});

describe('maskNames', () => {
  const classmates = ['강은우', '오세진', '조은서'];
  it('보낸 아이의 이름만 쓴 서명과 반 친구의 이름을 가린다', () => {
    expect(maskNames('은우야 나 세진이야. 조은서도 고맙대 (오세진이)', { recipient: '강은우', sender: '오세진', classmates }))
      .toBe('은우야 나 ○○이야. ○○도 고맙대 (○○이)');
  });
  it('받는 아이와 이름이 같으면 받는 아이 이름을 지우지 않는다', () => {
    expect(maskNames('은우야 안녕', { recipient: '강은우', sender: '김은우', classmates })).toBe('은우야 안녕');
  });
});

describe('buildBookletHtml', () => {
  it('고르지 않은 마음피드와 편지는 싣지 않는다', () => {
    const html = buildBookletHtml(data(), options());
    expect(html).not.toContain('체육이 재밌었다');
    expect(html).not.toContain('고마워');
    expect(html).toContain('2번'); // 통계는 실린다
  });
  it('고른 것만 싣고 보낸 친구 이름은 싣지 않는다', () => {
    const html = buildBookletHtml(data(), options({ feedIds: new Set(['m1']), letterIds: new Set(['l1']) }));
    expect(html).toContain('체육이 재밌었다');
    expect(html).not.toContain('비밀 이야기');
    expect(html).toContain('같이 놀아줘서 고마워');
    expect(html).not.toContain('김철수');
  });
  it('성취수준은 켰을 때만 나온다', () => {
    expect(buildBookletHtml(data(), options())).not.toContain('보통');
    expect(buildBookletHtml(data(), options({ showGrades: true }))).toContain('보통');
  });
  it('고른 사진만 싣는다', () => {
    expect(buildBookletHtml(data(), options())).not.toContain('<img');
    expect(buildBookletHtml(data(), options({ images: new Map([['f1', 'blob:x']]) }))).toContain('src="blob:x"');
  });
  it('감정 분석은 확인한 것만 싣고, 빈 칸은 그리지 않는다', () => {
    expect(buildBookletHtml(data(), options())).not.toContain('감정 패턴 분석');
    const html = buildBookletHtml(data(), options({ emotion: { summary: '밝은 한 해', pattern: '<i>체육</i>', homeTip: ' ' } }));
    expect(html).toContain('밝은 한 해');
    expect(html).toContain('&lt;i&gt;체육');
    expect(html).not.toContain('가정에서 함께해 주세요');
  });
  it('사용자 글의 태그를 이스케이프한다', () => {
    const html = buildBookletHtml(
      data({ learning: [activity({ title: '<script>1</script>', answers: [{ question: 'q', answer: '<img src=x>' }] })] }),
      options({ teacherNote: '<b>x</b>' }),
    );
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x>');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });
  it('기록이 없어도 만들어진다', () => {
    const html = buildBookletHtml(data({ learning: [], feeds: [], letters: [] }), options());
    expect(html).toContain('기록이 없습니다');
    expect(html).not.toContain('NaN');
    expect(html).not.toContain('선생님 한마디');
  });
});

it('linkHost는 주소를 버리고 사이트 이름만 남긴다', () => {
  expect(linkHost('https://www.padlet.com/a/b?token=1')).toBe('padlet.com');
  expect(linkHost('이상한 값')).toBe('온라인 자료');
});
