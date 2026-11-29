'use client';

/**
 * GrowthClassBoard — 교사 "성장로그" 탭. 학급 학생 전원의 한 주 체크 여부와 점수를 마음피드처럼 카드로 봅니다.
 *
 * - 위: 주차 이동(◀ ▶), 이번 주 목표 설정·성찰 완료 인원, 학급 평균
 * - 카드(출석번호 순, 마음피드 종이 카드 재사용): 상태 배지, 행동 체크 수와 🌟🙂🌱➖ 분포,
 *   전체 평균과 영역별 평균(3점 만점, 영역 색 막대), (주간 목표를 켰을 때) 목표와 돌아보기, 성찰일기
 * - 평균이 기준(1.5점) 이하인 학생은 "도움 필요" 표시 — 대시보드 "살펴볼 학생"과 같은 기준(lib/growth/insights.ts)
 * 학생은 자기 점수만 보고, 학급 전체 점수는 이 교사 화면에서만 보입니다.
 * 학급에서 성장로그를 켜지 않았으면 학급설정으로 가는 안내만 보여 줍니다.
 */
import { CSSProperties, useCallback, useEffect, useState } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import Notice from '@/components/ui/Notice';
import RefreshButton from '@/components/ui/RefreshButton';
import { api } from '@/lib/api-client';
import { GROWTH_GOALS_ENABLED } from '@/lib/features';
import { GROWTH_WATCH_RULES, formatScore, scorePercent, type GrowthSummary } from '@/lib/growth/insights';
import { averageScore } from '@/lib/growth/scoring';
import {
  CATEGORY_VISUAL,
  MAX_GROWTH_FEEDBACK_LENGTH,
  REFLECTION_QUESTIONS,
  RESPONSE_OPTIONS,
  SELF_CHECK_OPTIONS,
  type GrowthBehavior,
  type GrowthCategory,
  type WeekRecord,
} from '@/lib/growth/types';

type Row = {
  student: { id: string; name: string; student_number: number };
  record: WeekRecord | null;
  summary: GrowthSummary;
  feedback: string | null;
};

type BoardData = {
  enabled: boolean;
  weekStart: string;
  weekLabel: string;
  prevWeek: string;
  nextWeek: string | null;
  isCurrentWeek: boolean;
  categories: GrowthCategory[];
  behaviors: GrowthBehavior[];
  students: Row[];
};

type Props = {
  classId: string;
  /** 꺼진 학급에서 "학급설정에서 켜기"를 누르면 */
  onOpenSettings?: () => void;
};

/** 교사 화면 문체(명사형) — 학생 화면의 STATUS_LABEL(해요체)과 따로 둔다. */
const TEACHER_STATUS_LABEL: Record<GrowthSummary['status'], string> = {
  none: '기록 없음',
  goals_set: '목표만 설정',
  reflecting: '성찰 중',
  completed: '성찰 완료',
};

const selfCheckIcon = Object.fromEntries(SELF_CHECK_OPTIONS.map((o) => [o.value, `${o.icon} ${o.label}`]));

export default function GrowthClassBoard({ classId, onOpenSettings }: Props) {
  const [week, setWeek] = useState<string | null>(null);
  const [data, setData] = useState<BoardData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!classId) return;
    setLoading(true);
    setError('');
    try {
      const query = week ? `?week=${week}` : '';
      setData(await api<BoardData>(`/api/teacher/growth/${classId}${query}`, { cache: 'no-store' }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [classId, week]);

  useEffect(() => {
    void load();
  }, [load]);

  // 학급을 바꾸면 이번 주부터 다시 본다.
  useEffect(() => setWeek(null), [classId]);

  if (!classId) {
    return (
      <section className="card">
        <EmptyState title="학급을 먼저 선택하세요" description="상단에서 학급을 선택하면 주간 성장 기록을 볼 수 있습니다." />
      </section>
    );
  }

  const rows = data?.students ?? [];
  const total = rows.length;
  const goalSet = rows.filter((r) => r.summary.goalCount > 0).length;
  const completed = rows.filter((r) => r.summary.status === 'completed').length;
  const classAverage = averageScore(
    rows.flatMap((r) => (r.record ? Object.values(r.record.responses) : [])),
  );

  return (
    <section className="card">
      <div className="row space-between" style={{ marginBottom: 12, alignItems: 'center' }}>
        <div>
          <h2 style={{ margin: 0 }}>성장로그</h2>
          <p className="hint" style={{ margin: '4px 0 0' }}>학생별 행동 체크와 자기평가 점수(3점 만점)입니다.</p>
        </div>
        <RefreshButton onClick={() => void load()} loading={loading} />
      </div>

      <Notice type="error" message={error} />

      {data && !data.enabled ? (
        <EmptyState
          title="이 학급은 성장로그를 사용하지 않습니다"
          description="학급설정 > 성장로그에서 켜면 학생 화면에 탭이 보이고, 기록이 여기에 모입니다."
          action={
            onOpenSettings && (
              <button type="button" style={{ width: 'auto' }} onClick={onOpenSettings}>학급설정에서 켜기</button>
            )
          }
        />
      ) : (
        <>
          {data && (
            <div className="growth-board-toolbar">
              <div className="row" style={{ gap: 6 }}>
                <button type="button" className="outline growth-board-nav" aria-label="이전 주" onClick={() => setWeek(data.prevWeek)}>◀</button>
                <strong>{data.weekLabel}{data.isCurrentWeek && <span className="badge" style={{ marginLeft: 6 }}>이번 주</span>}</strong>
                <button
                  type="button"
                  className="outline growth-board-nav"
                  aria-label="다음 주"
                  disabled={!data.nextWeek}
                  onClick={() => data.nextWeek && setWeek(data.nextWeek)}
                >
                  ▶
                </button>
              </div>
              <div className="growth-board-stats">
                {GROWTH_GOALS_ENABLED && <span>목표 설정 <b>{goalSet}/{total}</b></span>}
                <span>성찰 완료 <b>{completed}/{total}</b></span>
                <span>학급 평균 <b>{formatScore(classAverage)}</b></span>
              </div>
            </div>
          )}

          {!data && loading ? (
            <p className="hint">불러오는 중입니다...</p>
          ) : data && total === 0 ? (
            <EmptyState title="등록된 학생이 없습니다" description="학생 관리 탭에서 학생을 먼저 등록해주세요." />
          ) : (
            data && (
              <div className="feed-card-grid">
                {rows.map((row) => (
                  <StudentCard key={`${data.weekStart}/${row.student.id}`} row={row} categories={data.categories} weekStart={data.weekStart} onFeedbackSaved={(feedback) => {
                    setData((current) => current?.weekStart === data.weekStart ? {
                      ...current,
                      students: current.students.map((item) => item.student.id === row.student.id ? { ...item, feedback } : item),
                    } : current);
                  }} />
                ))}
              </div>
            )
          )}
        </>
      )}
    </section>
  );
}

function StudentCard({ row, categories, weekStart, onFeedbackSaved }: {
  row: Row;
  categories: GrowthCategory[];
  weekStart: string;
  onFeedbackSaved: (feedback: string) => void;
}) {
  const { student, record, summary } = row;
  const needsHelp = summary.overall !== null && summary.overall <= GROWTH_WATCH_RULES.lowAverage;
  const statusClass = summary.status === 'completed' ? ' is-done' : summary.status === 'reflecting' ? ' is-doing' : '';
  const answers = record ? REFLECTION_QUESTIONS.filter((q) => record.reflection[q.key].trim()) : [];

  return (
    <article className={`card feed-post growth-teacher-card${needsHelp ? ' is-alert' : ''}`}>
      <span className="feed-diary-tape" aria-hidden="true" />
      <div className="row space-between feed-post-header">
        <div className="feed-post-author">
          <span className="feed-diary-number">{student.student_number}</span>
          <div>
            <small>주간 성장로그</small>
            <strong>{student.name}</strong>
          </div>
        </div>
        <span className={`growth-status growth-status-sm${statusClass}`}>{TEACHER_STATUS_LABEL[summary.status]}</span>
      </div>

      <div className="feed-post-body">
        {summary.status === 'none' && summary.answered === 0 ? (
          <p className="hint" style={{ textAlign: 'center', padding: '24px 0' }}>이 주에는 기록이 없습니다.</p>
        ) : (
          <>
            {needsHelp && <p className="growth-board-alert">🌱 도움 필요 · 평균 {GROWTH_WATCH_RULES.lowAverage}점 이하</p>}

            <div className="growth-board-score">
              <span>전체 평균</span>
              <strong>{formatScore(summary.overall)}<small> / 3</small></strong>
            </div>
            <p className="growth-board-counts">
              체크 {summary.answered}/{summary.total}
              {RESPONSE_OPTIONS.map((o) => (
                <span key={o.value} title={o.label}>
                  <span aria-hidden="true">{o.icon}</span>
                  <span className="sr-only">{o.label}</span> {summary.counts[o.value]}
                </span>
              ))}
            </p>

            <div className="growth-board-categories">
              {categories.map((c) => {
                const score = summary.categories[c.id] ?? null;
                const visual = CATEGORY_VISUAL[c.code];
                return (
                  <div key={c.id} style={{ '--growth-accent': visual?.accent, '--growth-soft': visual?.soft } as CSSProperties}>
                    <span><span aria-hidden="true">{c.icon}</span> {c.name}</span>
                    <div className="progress-track"><div className="progress-fill" style={{ width: `${scorePercent(score)}%` }} /></div>
                    <b>{formatScore(score)}</b>
                  </div>
                );
              })}
            </div>

            {GROWTH_GOALS_ENABLED && record && record.goals.length > 0 && (
              <div className="growth-board-block">
                <h4>목표와 돌아보기</h4>
                <ul>
                  {record.goals.map((g) => (
                    <li key={g.id}>
                      <span>{g.goalText}</span>
                      <small>{g.selfCheck ? selfCheckIcon[g.selfCheck] : '돌아보기 전'}</small>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {answers.length > 0 && (
              <div className="growth-board-block">
                <h4>성찰일기</h4>
                {answers.map((q) => (
                  <p key={q.key}>
                    <small>{q.label}</small>
                    {record!.reflection[q.key]}
                  </p>
                ))}
              </div>
            )}
          </>
        )}
        <WeeklyFeedback student={student} weekStart={weekStart} feedback={row.feedback} onSaved={onFeedbackSaved} />
      </div>
    </article>
  );
}

/** 한 학생의 해당 주 피드백을 읽고, 요청할 때만 편집합니다. */
function WeeklyFeedback({ student, weekStart, feedback, onSaved }: {
  student: Row['student'];
  weekStart: string;
  feedback: string | null;
  onSaved: (feedback: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  return (
    <div className="growth-board-block">
      <h4>선생님 피드백</h4>
      {draft === null ? (
        <>
          {feedback && <p>{feedback}</p>}
          <button type="button" className="outline" style={{ width: 'auto' }} onClick={() => setDraft(feedback ?? '')}>
            {feedback ? '피드백 수정' : '피드백 작성'}
          </button>
        </>
      ) : (
        <form onSubmit={async (event) => {
          event.preventDefault();
          if (saving || !draft.trim()) return;
          setSaving(true);
          setError('');
          try {
            const result = await api<{ feedback: string }>(`/api/teacher/growth/student/${student.id}/feedback/${weekStart}`, {
              method: 'PUT',
              body: JSON.stringify({ feedback: draft }),
            });
            onSaved(result.feedback);
            setDraft(null);
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setSaving(false);
          }
        }}>
          <textarea aria-label={`${student.name} 학생 주간 피드백`} rows={3} value={draft} maxLength={MAX_GROWTH_FEEDBACK_LENGTH}
            disabled={saving} onChange={(event) => setDraft(event.target.value)} />
          <Notice type="error" message={error} />
          <div className="row">
            <button type="submit" style={{ width: 'auto' }} disabled={saving || !draft.trim()}>{saving ? '저장 중…' : '저장'}</button>
            <button type="button" className="outline" style={{ width: 'auto' }} disabled={saving} onClick={() => {
              setDraft(null);
              setError('');
            }}>취소</button>
          </div>
        </form>
      )}
    </div>
  );
}
