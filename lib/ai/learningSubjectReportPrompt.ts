import { z } from 'zod';
import { GRADE_LABEL } from '@/lib/learning';
import type { AiSubjectRecords } from './learningSubjectReportData';

// AI생성 탭 — 배움성찰 기록으로 과목별 교과발달상황을 만드는 프롬프트.
// 기존 종합평가(subjectReportPrompt.ts)의 작성 원칙을 따르되, 입력은 배움성찰의 교사 판단만 쓴다.
//
// 학생은 번호("N번 학생")로만 부른다. 이 모듈은 학생 이름을 인자로 받지 않는다.
// 학생 답변·자기평가도 받지 않는다(AiSubjectRecords에 그런 필드가 없다).
// 서버 전용 모듈을 import하지 않으므로 단위 테스트에서 바로 부를 수 있다.

export const LEARNING_SUBJECT_SYSTEM_PROMPT = `당신은 대한민국 초등학교 담임교사의 업무를 보조하는 AI입니다.
교사가 배움성찰 활동에서 남긴 평가 기록을 바탕으로 학교생활기록부 수준의
정확하고 따뜻한 교과발달상황을 작성합니다.

작성 원칙:
- 평가 결과(평가요소별 교사 등급과 그 등급의 수준 기준 문장)와 교사 피드백(코멘트·서술 피드백)을 함께 근거로 삼아, 학생이 무엇을 어느 정도 할 수 있는지 서술한다.
- 과목마다 마지막 문장은 "전반적으로"로 시작해, 그 과목의 평가 결과와 피드백을 종합한 수행능력을 구체적으로 쓴다. "발전할 가능성이 있음"처럼 막연한 말로 대신하지 않는다.
- 모든 문장은 "~할 수 있음." 또는 "~임." 둘 중 하나로만 끝낸다. 할 수 있는 것은 "~할 수 있음.", 특성·태도·전반적인 수행능력은 "~임."으로 쓴다.
- 다른 어미는 이렇게 바꿔 쓴다: "능력이 뛰어남." → "능력이 뛰어난 편임.", "태도가 좋음." → "태도가 돋보이는 학생임.", "가능성이 있음." → "성장이 기대되는 학생임.", "정확히 계산함." → "정확히 계산할 수 있음."
- 마지막 문장의 예: "전반적으로 분수의 계산 원리를 이해하고 문제를 해결하는 능력이 우수한 편임.", "전반적으로 도움을 받아 지도의 기본 요소를 읽어 내며 기초 능력을 차근차근 다져 가는 단계임."
- 답을 내기 전에 모든 문장의 끝을 하나씩 확인하고, 두 어미가 아니면 고친다.
- 등급에 맞는 정도로 쓴다. 가장 낮은 등급의 평가요소는 이미 잘하는 것처럼 쓰지 않고 "도움을 받아 ~할 수 있음."처럼 지금 할 수 있는 만큼과 성장 가능성을 쓴다.
- "잘함", "보통" 같은 등급 이름은 그대로 옮기지 않는다.
- 입력에 없는 활동이나 능력을 지어내지 않는다.
- 학교생활기록부에 어울리는 공식적인 문어체로, 3인칭 현재형으로 쓴다.
- 반드시 "과목" 단위로 통합해 작성한다. 같은 과목에 여러 평가요소가 있으면 모든 평가요소가 드러나도록 작성한다.
- 교과별 발달상황은 150~200자 내외로 간결하게 작성
- 부정적 표현 대신 성장 가능성 중심으로 서술
- 입력에 없는 과목은 만들지 않는다.
- 반드시 JSON 형식으로만 응답할 것

중요: 입력 데이터에 학생의 실명이 포함되지 않습니다. 학생을 부를 때는 "위 학생"으로 표현한다.`;

const MAX_REPORT_LENGTH = 400;

export const learningSubjectResponseSchema = z.object({
  subjectReports: z.array(
    z.object({
      subject: z.string().min(1).max(50),
      content: z.string().min(1).max(MAX_REPORT_LENGTH),
    }),
  ),
});

export type LearningSubjectResult = z.infer<typeof learningSubjectResponseSchema>;

/** "~할 수 있음." · "~임."으로 끝나지 않은 문장 — 지침만으로는 가끔 다른 어미가 섞여 나온다. */
export const wrongEndingSentences = (content: string): string[] =>
  content
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence && !/(수 있음|임)\.?$/.test(sentence));

/** 어미가 어긋난 문장만 따로 고쳐 달라는 요청 */
export const buildEndingFixPrompt = (sentences: string[]) =>
  `아래 문장들의 끝을 "~할 수 있음." 또는 "~임."으로 고쳐 주세요. 뜻과 정도는 그대로 두고, 새로운 내용을 더하지 않습니다.
예: "그림으로 설명함." → "그림으로 설명할 수 있음." / "태도가 좋음." → "태도가 좋은 편임." / "연결이 부족한 부분이 있음." → "연결은 다소 부족한 편임." / "연결을 강화할 필요가 있음." → "연결을 강화해 가는 단계임." / "더 발전할 가능성이 있음." → "더 발전할 것으로 기대되는 학생임."

문장(JSON 배열): ${JSON.stringify(sentences)}

같은 순서, 같은 개수로 다음 JSON만 응답하세요: { "sentences": ["고친 문장", ...] }`;

export const endingFixResponseSchema = z.object({ sentences: z.array(z.string().trim().min(1)) });

/** 고친 문장을 제자리에 끼운다. 고쳤는데도 어미가 어긋났거나 글이 너무 길어지면 원래대로 둔다. */
export function applyEndingFixes(content: string, sentences: string[], fixes: string[]): string {
  if (sentences.length !== fixes.length) return content;
  const next = sentences.reduce(
    (text, sentence, i) => (wrongEndingSentences(fixes[i]).length === 0 ? text.replace(sentence, () => fixes[i]) : text),
    content,
  );
  return next.length <= MAX_REPORT_LENGTH ? next : content;
}

/** 학생을 부르는 유일한 표기 — 이름 컬럼 대신 번호를 쓴다. */
export const studentNumberLabel = (studentNumber: number) => `${studentNumber}번 학생`;

/**
 * 고른 과목의 기록만 프롬프트로 조립한다.
 * 인자에 학생 이름이 없으므로 이름이 섞여 들어갈 길이 없다.
 */
export function buildLearningSubjectPrompt(
  studentNumber: number,
  records: AiSubjectRecords[],
  subjects: string[],
): string {
  const picked = records.filter((record) => subjects.includes(record.subject) && record.activities.length > 0);

  const body = picked
    .map((record) => {
      const activityLines = record.activities
        .map((activity) => {
          const itemLines = activity.items.map((item) => {
            const level = item.level ? ` (기준: ${item.level})` : '';
            const comment = item.comment ? ` — 교사 코멘트: "${item.comment}"` : '';
            return `    - 평가요소 ${item.criterion}: ${GRADE_LABEL[item.grade]}${level}${comment}`;
          });
          if (activity.feedback) itemLines.push(`    - 교사 서술 피드백: "${activity.feedback}"`);
          return `  [${activity.title}]\n${itemLines.join('\n')}`;
        })
        .join('\n');
      return `[${record.subject}]\n${activityLines}`;
    })
    .join('\n\n');

  return `다음은 ${studentNumberLabel(studentNumber)}의 배움성찰 평가 기록입니다 (과목별로 묶음).

=== 배움성찰 평가 기록 (과목별) ===
${body || '(기록 없음)'}

위 데이터를 바탕으로 다음 JSON을 생성해주세요. 위에 나온 과목만 작성합니다:
{
  "subjectReports": [
    { "subject": "과목명 (예: 국어)", "content": "모든 평가요소와 피드백을 담고 마지막 문장에 전반적인 수행능력을 쓴 150~200자 교과발달상황. 모든 문장은 ~할 수 있음. 또는 ~임.으로 끝남" }
  ]
}`;
}
