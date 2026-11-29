'use client';

/**
 * ClassDashboard — 교사 "대시보드" 탭. 학급에 들어오면 처음 만나는 화면입니다.
 *
 * 목적은 차트를 많이 보여주는 것이 아니라 "오늘 누구를 챙겨야 하는가"를
 * 한 화면에서 판단하게 하는 것입니다. 그래서 순서가 이렇습니다.
 *   1) 오늘의 학급 — 숫자 몇 개
 *   2) 살펴볼 학생 — 규칙으로 뽑은 명단 (이 화면의 핵심)
 */
import { CSSProperties, useEffect, useState } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import Notice from '@/components/ui/Notice';
import RefreshButton from '@/components/ui/RefreshButton';
import { api } from '@/lib/api-client';
import usePoll from '@/lib/use-poll';
import { GRADES, GRADE_COLOR, GRADE_LABEL, type Grade } from '@/lib/learning';
import {
  WATCH_REASON_META,
  WATCH_RULES,
  WatchReasonCode,
} from '@/lib/class-dashboard';
import { GROWTH_WATCH_RULES } from '@/lib/growth/insights';

// ── Types ──────────────────────────────────────────────────────────

type Student = { id: string; name: string; student_number: number };

type WatchRow = {
  student: Student;
  reasons: WatchReasonCode[];
  daysSinceRecord: number;
};

export type ClassDashboardData = {
  students: Student[];
  kpi: {
    totalStudents: number;
    recordedToday: number;
    pendingLearning: number;
    activityCount: number;
    watchCount: number;
    pendingReview: number;
    unreadLetters: number;
  } | null;
  participation: {
    emotionRate: number;
    learningRate: number | null;
    /** 나의 성장 — 학급에서 켰을 때만 값이 있다(이번 주 목표 설정률·성찰 완료율). */
    growthGoalRate?: number | null;
    growthReflectRate?: number | null;
  };
  latestActivity: { id: string; title: string; subject: string } | null;
  activityProgress: Array<{
    id: string;
    title: string;
    subject: string;
    submitted: number;
    reviewed: number;
    /** 요소별 교사 평가 수 — 평가요소가 없는 활동은 모두 0 */
    grades?: Record<Grade, number>;
    total: number;
    rate: number;
  }>;
  watch: WatchRow[];
};

export default function ClassDashboard({
  classId,
  initialData = null,
  onNavigate,
}: {
  classId: string;
  /** 부트스트랩이 함께 실어 준 첫 데이터. 있으면 마운트 직후 왕복 없이 바로 그린다. */
  initialData?: ClassDashboardData | null;
  /** 학생 칩을 눌렀을 때 — 성장리포트 탭으로 넘겨 상세를 열게 합니다. */
  onNavigate?: (tab: 'feed' | 'growth' | 'learning' | 'letters') => void;
}) {
  const [data, setData] = useState<ClassDashboardData | null>(initialData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  /** silent=true는 15초 폴링용 — 새로고침 아이콘을 돌리지 않고 실패해도 조용히 넘어간다. */
  const load = async (silent = false) => {
    if (!classId) return;
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      setData(
        // 학급 대시보드는 항상 최신값이어야 한다 — 브라우저 캐시를 타지 않게 한다.
        await api<ClassDashboardData>(`/api/stats/class/${classId}/dashboard`, { cache: 'no-store' }),
      );
    } catch (err) {
      // 배경 갱신이 실패했다고 보고 있던 화면에 오류를 띄우지 않는다.
      if (!silent) setError((err as Error).message);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const [loadedClassId, setLoadedClassId] = useState(initialData ? classId : '');
  // 부트스트랩이 이 학급의 스냅샷을 이미 내려준 첫 마운트에서는 같은 무거운
  // 집계를 곧바로 한 번 더 실행하지 않는다. 다음 폴링부터 최신값을 맞춘다.
  const initialDataClassId = useState(() => initialData ? classId : '')[0];

  // 이 컴포넌트는 대시보드 탭에서만 렌더되므로 탭을 옮겼다 돌아올 때마다 다시 마운트되고,
  // 그때 state가 initialData(= 로그인 시점 부트스트랩 스냅샷)로 되돌아간다.
  // 예전에는 여기서 "부트스트랩이 줬으니 부르지 않는다"며 요청을 건너뛰어,
  // 탭을 오갈 때마다 로그인 시점의 숫자가 다시 올라왔다.
  //
  //   같은 학급으로 다시 들어온 것 → 보던 숫자를 그대로 두고 조용히 최신값으로 맞춘다
  //   학급을 바꾼 것             → 로딩 표시를 켜고 새로 그린다
  //
  // 첫 마운트에서도 배경 요청이 한 번 나가지만, 화면은 스냅샷으로 이미 채워져 있으므로
  // 부트스트랩이 없애려던 "첫 화면 왕복 대기"는 그대로 없는 상태다.
  useEffect(() => {
    if (!classId) return;
    const sameClass = classId === loadedClassId;
    setLoadedClassId(classId);
    if (classId === initialDataClassId && sameClass) return;
    load(sameClass);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId]);

  // 학급 현황은 학생들이 지금 쓰는 값이라 15초마다 조용히 다시 읽는다.
  usePoll(() => load(true), { enabled: Boolean(classId), busy: loading });

  if (!classId) {
    return (
      <section className="card">
        <EmptyState title="학급을 선택하세요" description="학급을 고르면 대시보드가 표시됩니다." />
      </section>
    );
  }

  // 첫 로딩에는 "불러오는 중" 한 줄 대신 실제 배치와 같은 모양의 자리를 그린다.
  // 화면이 뒤늦게 쿵 하고 바뀌지 않아 체감이 낫다.
  if (!data && loading) return <ClassDashboardSkeleton />;

  const kpi = data?.kpi;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <section className="card">
        <div className="row space-between" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>대시보드</h2>
          <RefreshButton onClick={() => load()} loading={loading} />
        </div>

        {error && <Notice type="error" message={error} />}

        {!kpi || kpi.totalStudents === 0 ? (
          <EmptyState
            title="등록된 학생이 없습니다"
            description="학생 관리에서 학생을 등록하면 학급 현황이 표시됩니다."
          />
        ) : (
          <>
            {/* ── 1. 오늘의 학급 ── */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(132px, 1fr))', gap: 10 }}>
              <KpiTile
                icon="💜"
                value={`${kpi.recordedToday}/${kpi.totalStudents}`}
                label="오늘 감정 기록"
                accent="#7c3aed"
              />
              <KpiTile
                icon="📚"
                value={kpi.activityCount === 0 ? '—' : `${kpi.pendingLearning}명`}
                label="배움성찰 미제출"
                accent="#0284c7"
              />
              <KpiTile
                icon="🔎"
                value={`${kpi.watchCount}명`}
                label="살펴볼 학생"
                accent={kpi.watchCount > 0 ? '#dc2626' : '#6b7280'}
              />
            </div>
          </>
        )}
      </section>

      {/* ── 2. 오늘의 참여와 확인 업무 ── */}
      {kpi && kpi.totalStudents > 0 && data && (
        <div className="class-dashboard-overview-grid">
          <section className="card class-dashboard-participation">
            <div className="class-dashboard-section-heading">
              <div><span aria-hidden="true">✦</span><div><h3>오늘의 참여 현황</h3><p>핵심 활동 참여율을 비교합니다.</p></div></div>
            </div>
            <div className="class-dashboard-participation-body">
              <div
                className="class-dashboard-donut"
                style={{ '--dashboard-rate': `${data.participation.emotionRate * 3.6}deg` } as CSSProperties}
                aria-label={`오늘 마음 기록률 ${data.participation.emotionRate}%`}
              >
                <div><strong>{data.participation.emotionRate}%</strong><span>마음 기록</span></div>
              </div>
              <div className="class-dashboard-bars">
                <ParticipationBar label="마음 기록" value={data.participation.emotionRate} />
                <ParticipationBar label="최근 배움성찰" value={data.participation.learningRate} />
                {/* 나의 성장을 켠 학급에서만 보인다 */}
                {data.participation.growthGoalRate != null && (
                  <ParticipationBar label="이번 주 목표 설정" value={data.participation.growthGoalRate} />
                )}
                {data.participation.growthReflectRate != null && (
                  <ParticipationBar label="이번 주 성찰 완료" value={data.participation.growthReflectRate} />
                )}
              </div>
            </div>
          </section>

          <section className="card class-dashboard-tasks">
            <div className="class-dashboard-section-heading">
              <div><span aria-hidden="true">★</span><div><h3>오늘 확인할 업무</h3><p>누르면 관련 메뉴로 이동합니다.</p></div></div>
            </div>
            <div className="class-dashboard-task-list">
              <button type="button" onClick={() => onNavigate?.('learning')}>
                <span aria-hidden="true">📚</span><span><strong>배움성찰 확인</strong><small>피드백·평가를 기다리는 기록</small></span><b>{kpi.pendingReview}건</b><i aria-hidden="true">›</i>
              </button>
              <button type="button" onClick={() => onNavigate?.('letters')}>
                <span aria-hidden="true">💌</span><span><strong>새 별빛메일</strong><small>아직 정리하지 않은 편지</small></span><b>{kpi.unreadLetters}통</b><i aria-hidden="true">›</i>
              </button>
              <button type="button" onClick={() => onNavigate?.('feed')}>
                <span aria-hidden="true">💜</span><span><strong>오늘 마음 기록</strong><small>학급 마음피드 바로 확인</small></span><b>{kpi.recordedToday}/{kpi.totalStudents}</b><i aria-hidden="true">›</i>
              </button>
              {data.participation.growthReflectRate != null && (
                <button type="button" onClick={() => onNavigate?.('growth')}>
                  <span aria-hidden="true">🌱</span><span><strong>나의 성장</strong><small>이번 주 체크·점수 확인</small></span><b>{data.participation.growthReflectRate}%</b><i aria-hidden="true">›</i>
                </button>
              )}
            </div>
          </section>
        </div>
      )}

      {/* ── 4. 최근 배움성찰 제출률 ── */}
      {data && data.activityProgress.length > 0 && (
        <section className="card class-dashboard-activities">
          <div className="class-dashboard-section-heading">
            <div><span aria-hidden="true">✦</span><div><h3>최근 배움성찰 참여</h3><p>최근 등록한 활동 5개의 제출률과 요소별 평가입니다.</p></div></div>
            <button type="button" className="outline" onClick={() => onNavigate?.('learning')}>배움성찰 열기</button>
          </div>
          <div className="class-dashboard-activity-bars">
            {data.activityProgress.map((activity) => (
              <div key={activity.id}>
                <div><span><b>{activity.subject}</b>{activity.title}</span><strong>{activity.submitted}/{activity.total} · {activity.rate}%</strong></div>
                <div className="progress-track"><div className="progress-fill" style={{ width: `${activity.rate}%` }} /></div>
                {GRADES.some((g) => (activity.grades?.[g] ?? 0) > 0) && (
                  <div className="row" style={{ gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
                    {GRADES.filter((g) => (activity.grades?.[g] ?? 0) > 0).map((g) => (
                      <span key={g} className="learning-grade-chip" style={{ '--grade-color': GRADE_COLOR[g].text, '--grade-soft': GRADE_COLOR[g].bg } as CSSProperties}>
                        {GRADE_LABEL[g]} {activity.grades![g]}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── 5. 살펴볼 학생 ── */}
      {kpi && kpi.totalStudents > 0 && (
        <section className="card">
          <h3 style={{ margin: '0 0 4px', fontSize: 15 }}>살펴볼 학생</h3>
          <p className="hint" style={{ margin: '0 0 12px' }}>
            기록이 {WATCH_RULES.silentDays}일 이상 없거나, 부정 감정이 {WATCH_RULES.heavyStreak}회 이어지거나,
            교우관계·배움성찰·나의 성장(자기평가 평균 {GROWTH_WATCH_RULES.lowAverage}점 이하, 지난주 성찰을 시작하고 못 끝냄)에서
            신호가 있는 학생을 자동으로 모았습니다.
            판단을 대신하지 않으니 참고 자료로만 봐주세요.
          </p>

          {data!.watch.length === 0 ? (
            <EmptyState title="지금은 특별히 눈에 띄는 학생이 없습니다" description="모든 학생이 기준 안에 있습니다." />
          ) : (
            <div className="class-dashboard-watch-grid">
              {data!.watch.map((row) => (
                // 누르면 성장리포트로 튀던 동작을 뺐다. 읽는 카드일 뿐이라 버튼이 아니다.
                <div
                  key={row.student.id}
                  className="class-dashboard-watch-card"
                >
                  <span className="class-dashboard-watch-heading">
                    <strong>
                      {row.student.student_number}. {row.student.name}
                    </strong>
                    <span>
                      {row.daysSinceRecord === 0 ? '오늘 기록함' : `${row.daysSinceRecord}일째 기록 없음`}
                    </span>
                  </span>
                  <span className="class-dashboard-watch-reasons">
                    {row.reasons.map((reason) => (
                      <span
                        key={reason}
                        title={WATCH_REASON_META[reason].detail}
                      >
                        {WATCH_REASON_META[reason].icon} {WATCH_REASON_META[reason].label}
                      </span>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

    </div>
  );
}

/** 상단 숫자 타일 — 값은 크게, 라벨은 작게. 색은 아이콘과 값에만 씁니다. */
function KpiTile({ icon, value, label, accent }: { icon: string; value: string; label: string; accent: string }) {
  return (
    <div style={{
      padding: '12px 14px', borderRadius: 14,
      border: '1px solid var(--border)', background: 'var(--surface)',
      boxShadow: 'var(--shadow-sm)',
    }}>
      <span aria-hidden="true" style={{ fontSize: 16 }}>{icon}</span>
      <strong style={{ display: 'block', margin: '2px 0 1px', fontSize: 22, fontWeight: 800, color: accent }}>
        {value}
      </strong>
      <span style={{ fontSize: 12, color: 'var(--muted)' }}>{label}</span>
    </div>
  );
}

function ParticipationBar({ label, value }: { label: string; value: number | null }) {
  return (
    <div>
      <div><span>{label}</span><strong>{value === null ? '—' : `${value}%`}</strong></div>
      <div className="progress-track"><div className="progress-fill" style={{ width: `${value ?? 0}%` }} /></div>
    </div>
  );
}

/** 첫 로딩 자리표시 — KPI 타일과 카드의 실제 배치를 그대로 흉내 낸다. */
function ClassDashboardSkeleton() {
  const bar = (width: string, height: number) => (
    <span
      className="class-dashboard-skeleton-bar"
      style={{ width, height }}
      aria-hidden="true"
    />
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} aria-busy="true" aria-live="polite">
      <span className="sr-only">대시보드를 불러오는 중입니다.</span>

      <section className="card">
        <div className="row space-between" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>대시보드</h2>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(132px, 1fr))', gap: 10 }}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} style={{
              padding: '12px 14px', borderRadius: 14,
              border: '1px solid var(--border)', background: 'var(--surface)',
            }}>
              {bar('18px', 16)}
              <div style={{ margin: '6px 0 4px' }}>{bar('64px', 22)}</div>
              {bar('80px', 12)}
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <div style={{ marginBottom: 12 }}>{bar('120px', 17)}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {[0, 1, 2].map((i) => (
            <div key={i} style={{
              padding: '12px', borderRadius: 12,
              border: '1px solid var(--border)', background: 'var(--surface)',
            }}>
              <div style={{ marginBottom: 8 }}>{bar('140px', 14)}</div>
              {bar('180px', 12)}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
