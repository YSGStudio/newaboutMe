'use client';

/**
 * GrowthWeekSummary — 한 주 기록 읽기 화면(학생).
 *
 * 첫 화면의 "지난주 기록"과 "나의 성장 기록" 주차 상세가 함께 씁니다.
 * 목표와 돌아보기, 성찰일기 답, (showResponses일 때) 행동 응답 표를 보여 줘요.
 * 읽기 화면이라 내용이 없는 칸은 그리지 않습니다. 내 점수(문항 점수·영역 평균)는 보여 주고, 다른 친구 정보는 없어요.
 */
import { GROWTH_GOALS_ENABLED } from '@/lib/features';
import { averageScore } from '@/lib/growth/scoring';
import { formatScore } from '@/lib/growth/insights';
import { CATEGORY_VISUAL, REFLECTION_QUESTIONS, RESPONSE_OPTIONS, SELF_CHECK_OPTIONS } from '@/lib/growth/types';
import type { GrowthBehavior, GrowthCategory, WeekRecord } from '@/lib/growth/types';

type Props = {
  record: WeekRecord;
  behaviors: GrowthBehavior[];
  categories: GrowthCategory[];
  showResponses?: boolean;
};

const responseLabel = Object.fromEntries(
  RESPONSE_OPTIONS.map((o) => [o.value, `${o.icon} ${o.label}${o.score === null ? '' : ` · ${o.score}점`}`]),
);
const selfCheckLabel = Object.fromEntries(SELF_CHECK_OPTIONS.map((o) => [o.value, `${o.icon} ${o.label}`]));

export default function GrowthWeekSummary({ record, behaviors, categories, showResponses = false }: Props) {
  const answers = REFLECTION_QUESTIONS.filter((q) => record.reflection[q.key].trim());
  const answered = behaviors.filter((b) => record.responses[b.id]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {GROWTH_GOALS_ENABLED && record.goals.length > 0 && (
        <div>
          <h4 className="growth-section-title" style={{ fontSize: 17 }}>
            <span aria-hidden="true">🎯</span> 목표와 돌아보기
          </h4>
          <ul className="growth-goal-list">
            {record.goals.map((g) => (
              <li key={g.id}>
                <span aria-hidden="true">⭐</span>
                <span className="growth-goal-text">{g.goalText}</span>
                {g.selfCheck && <span className="growth-goal-check">{selfCheckLabel[g.selfCheck]}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {answers.length > 0 && (
        <div>
          <h4 className="growth-section-title" style={{ fontSize: 17 }}>
            <span aria-hidden="true">📝</span> 성찰일기
          </h4>
          {answers.map((q) => (
            <div key={q.key} className="growth-answer">
              <strong>{q.label}</strong>
              <p>{record.reflection[q.key]}</p>
            </div>
          ))}
        </div>
      )}

      {showResponses && answered.length > 0 && (
        <div>
          <h4 className="growth-section-title" style={{ fontSize: 17 }}>
            <span aria-hidden="true">✨</span> 행동 돌아보기
          </h4>
          {categories.map((c) => {
            const rows = answered.filter((b) => b.categoryId === c.id);
            if (rows.length === 0) return null;
            const visual = CATEGORY_VISUAL[c.code];
            return (
              <div
                key={c.id}
                className="card growth-category"
                style={{ marginBottom: 10, '--growth-accent': visual?.accent, '--growth-soft': visual?.soft } as React.CSSProperties}
              >
                <div className="growth-category-head" style={{ fontSize: 17, marginBottom: 6 }}>
                  <span aria-hidden="true" className="growth-category-icon">{c.icon}</span>
                  <span>{c.name}</span>
                  <span className="growth-category-progress">
                    {formatScore(averageScore(rows.map((b) => record.responses[b.id])))}점
                  </span>
                </div>
                <table className="growth-response-table">
                  <tbody>
                    {rows.map((b) => (
                      <tr key={b.id}>
                        <td>{b.statement}</td>
                        <td>{responseLabel[record.responses[b.id]]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}
        </div>
      )}

      {(!GROWTH_GOALS_ENABLED || record.goals.length === 0) && answers.length === 0 && (!showResponses || answered.length === 0) && (
        <p className="hint" style={{ margin: 0 }}>이 주에는 남긴 기록이 없어요.</p>
      )}
    </div>
  );
}
