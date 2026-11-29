'use client';

/**
 * GrowthContent — 학생 "성장로그" 탭(이번 주 성장로그 1단계).
 *
 * 한 탭 안에서 화면을 바꿔 가며 씁니다.
 * 주간 목표는 지금 화면에서 내려 두었습니다(lib/features.ts GROWTH_GOALS_ENABLED) — 목표 칸·목표 정하기 화면이 안 보여요.
 * - 첫 화면: 이번 주(몇 월 몇 주차), (목표를 쓸 때) 이번 주 목표, 성찰 상태(아직 안 했어요/하는 중이에요/다 했어요),
 *   성찰 시작·이어서 하기 버튼, 지난주 기록 요약, 성장로그 기록 보기
 * - 목표 정하기: 지난주를 돌아보고 추천해요 → 지난주 목표 다시 하기 → 영역별 추천, 직접 쓰기(1~3개)
 * - 성찰: GrowthReflect(4단계)
 * - 성장로그 기록: 주차 목록 → 주차 상세(읽기 전용, 그래프 없음)
 *
 * 교사가 학급설정에서 이 기능을 켠 학급에만 탭이 보입니다(classes.growth_enabled).
 * 점수·순위·다른 친구 정보는 어디에도 보여 주지 않아요(PRD R29).
 */
import { useCallback, useEffect, useState } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import Notice from '@/components/ui/Notice';
import { useConfirm } from '@/components/ui/useConfirm';
import GrowthGoalPicker, { type GoalGroup } from '@/components/growth/GrowthGoalPicker';
import GrowthReflect from '@/components/growth/GrowthReflect';
import GrowthWeekSummary from '@/components/growth/GrowthWeekSummary';
import { studentApi as api } from '@/lib/api-client';
import { GROWTH_GOALS_ENABLED } from '@/lib/features';
import { categoryRecommendations, lastWeekRecommendations, repeatLastWeekGoals } from '@/lib/growth/recommend';
import { validateGoals } from '@/lib/growth/validation';
import {
  CATEGORY_VISUAL,
  STATUS_LABEL,
  type GoalDraft,
  type GrowthHistoryResponse,
  type GrowthMeResponse,
  type GrowthWeekResponse,
} from '@/lib/growth/types';

type View =
  | { kind: 'home' }
  | { kind: 'goals' }
  | { kind: 'reflect'; weekStart: string }
  | { kind: 'history' }
  | { kind: 'week'; weekStart: string };

export default function GrowthContent() {
  const [view, setView] = useState<View>({ kind: 'home' });
  const [me, setMe] = useState<GrowthMeResponse | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    return api<GrowthMeResponse>('/api/growth/me')
      .then(setMe)
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const goHome = () => {
    setView({ kind: 'home' });
    window.scrollTo({ top: 0 });
    void load();
  };

  if (error) return <Notice type="error" message={error} />;
  if (!me) return <p className="hint">불러오는 중이에요…</p>;

  if (view.kind === 'reflect') return <GrowthReflect weekStart={view.weekStart} onExit={goHome} />;
  if (view.kind === 'goals') return <GoalsView me={me} onDone={goHome} />;
  if (view.kind === 'history') {
    return <HistoryView onBack={goHome} onOpen={(weekStart) => setView({ kind: 'week', weekStart })} />;
  }
  if (view.kind === 'week') return <WeekView weekStart={view.weekStart} onBack={() => setView({ kind: 'history' })} />;

  return <HomeView me={me} onNavigate={setView} />;
}

// ── 첫 화면 ──────────────────────────────────────────────────────────

function HomeView({ me, onNavigate }: { me: GrowthMeResponse; onNavigate: (view: View) => void }) {
  const current = me.current;
  const goals = current?.goals ?? [];
  // 목표를 쓸 때는 목표가 있어야, 안 쓸 때는 성찰을 한 번이라도 저장해야(reflecting 이상) 시작한 주다.
  const started = current && (GROWTH_GOALS_ENABLED ? goals.length > 0 : current.status !== 'goals_set');
  const status = started ? current.status : 'none';
  const canReflect = !GROWTH_GOALS_ENABLED || goals.length > 0;
  const statusClass = status === 'completed' ? ' is-done' : status === 'reflecting' ? ' is-doing' : '';
  const reflectLabel =
    status === 'completed' ? '성찰 다시 보기/고치기' : status === 'reflecting' ? '이어서 하기' : '이번 주 성찰 시작';

  return (
    <div className="growth-panel">
      <section className="card growth-week-card">
        <div>
          <span className="growth-kicker">THIS WEEK</span>
          <h2>{me.weekLabel}</h2>
        </div>
        <span className={`growth-status${statusClass}`}>
          <span aria-hidden="true">{status === 'completed' ? '🌟' : status === 'reflecting' ? '✏️' : '✦'}</span>
          이번 주 성찰: {STATUS_LABEL[status]}
        </span>
      </section>

      {me.currentFeedback && <TeacherFeedback feedback={me.currentFeedback} />}

      {me.lastWeekEditable && (
        <section className="card" style={{ borderColor: '#fde68a', background: '#fffdf5' }}>
          <p style={{ margin: '0 0 12px', fontWeight: 700 }}>지난주 성찰을 아직 다 못 했어요. 오늘까지 마저 할 수 있어요.</p>
          <button type="button" className="ghost" onClick={() => onNavigate({ kind: 'reflect', weekStart: me.lastWeekStart })}>
            지난주 성찰 마저 하기
          </button>
        </section>
      )}

      {GROWTH_GOALS_ENABLED ? (
      <section className="card">
          <h3 className="growth-section-title">
            <span aria-hidden="true">🎯</span> 이번 주 목표
          </h3>
          {goals.length === 0 ? (
            <EmptyState
              title="아직 이번 주 목표가 없어요"
              description="이번 주에 해 보고 싶은 행동을 1~3개 정해 보세요."
              action={
                <button type="button" style={{ width: 'auto', minHeight: 52, fontSize: 18 }} onClick={() => onNavigate({ kind: 'goals' })}>
                  이번 주 목표 정하기
                </button>
              }
            />
          ) : (
            <>
              <ul className="growth-goal-list">
                {goals.map((g, i) => (
                  <li key={g.id}>
                    <span aria-hidden="true">{i + 1}.</span>
                    <span className="growth-goal-text">{g.goalText}</span>
                  </li>
                ))}
              </ul>
              <button type="button" className="outline" style={{ marginTop: 12, minHeight: 48 }} onClick={() => onNavigate({ kind: 'goals' })}>
                목표 고치기
              </button>
            </>
          )}
        </section>
      ) : (
        <section className="card">
          <h3 className="growth-section-title">
            <span aria-hidden="true">✨</span> 이번 주 돌아보기
          </h3>
          <p style={{ margin: 0 }}>이번 주에 나는 어떻게 지냈나요? 행동을 하나씩 체크하고 성찰일기를 써 봐요.</p>
        </section>
      )}

      <div className="growth-actions">
        <button
          type="button"
          disabled={!canReflect}
          onClick={() => onNavigate({ kind: 'reflect', weekStart: me.weekStart })}
        >
          {reflectLabel}
        </button>
      </div>
      {!canReflect && <p className="hint" style={{ margin: '-8px 0 0' }}>목표를 먼저 정하면 성찰을 시작할 수 있어요.</p>}

      <section className="card">
        <h3 className="growth-section-title">
          <span aria-hidden="true">🌙</span> 지난주 기록 <span className="hint" style={{ fontWeight: 500 }}>{me.lastWeekLabel}</span>
        </h3>
        {me.lastWeek && (me.lastWeek.goals.length > 0 || me.lastWeek.status !== 'goals_set') ? (
          <GrowthWeekSummary record={me.lastWeek} behaviors={me.behaviors} categories={me.categories} />
        ) : (
          <p className="hint" style={{ margin: 0 }}>지난주 기록이 아직 없어요. 이번 주부터 시작해 봐요!</p>
        )}
      </section>

      {me.lastWeekFeedback && <TeacherFeedback feedback={me.lastWeekFeedback} title="지난주 선생님 피드백" />}

      <button type="button" className="outline" style={{ minHeight: 52, fontSize: 18 }} onClick={() => onNavigate({ kind: 'history' })}>
        <span aria-hidden="true">📖</span> 성장로그 기록 보기
      </button>
    </div>
  );
}

// ── 이번 주 목표 정하기 ──────────────────────────────────────────────

function GoalsView({ me, onDone }: { me: GrowthMeResponse; onDone: () => void }) {
  const { confirm, confirmDialog } = useConfirm();
  const current = me.current;
  const [value, setValue] = useState<GoalDraft[]>(
    (current?.goals ?? []).map((g) => ({ id: g.id, behaviorId: g.behaviorId, goalText: g.goalText, source: g.source })),
  );
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const groups: GoalGroup[] = [];
  const fromLastWeek = lastWeekRecommendations(me.lastWeek, me.behaviors);
  if (fromLastWeek.length > 0) groups.push({ key: 'last-week', title: '지난주를 돌아보고 추천해요', icon: '💡', goals: fromLastWeek });
  const repeat = repeatLastWeekGoals(me.lastWeek);
  if (repeat.length > 0) groups.push({ key: 'repeat', title: '지난주 목표 다시 하기', icon: '🔁', goals: repeat, pickAll: true });
  categoryRecommendations(me.categories, me.behaviors).forEach(({ category, goals }) =>
    groups.push({ key: `cat-${category.id}`, title: category.name, icon: category.icon, visual: CATEGORY_VISUAL[category.code], goals }),
  );

  // 돌아보기를 이미 한 목표를 빼면 그 응답도 사라지므로 한 번 묻는다(R16).
  const confirmRemove = async (goal: GoalDraft) => {
    const saved = current?.goals.find((g) => g.id === goal.id);
    if (!saved?.selfCheck) return true;
    return confirm({
      title: '목표를 뺄까요?',
      message: `"${saved.goalText}"는 이미 돌아보기를 했어요.\n빼면 돌아보기 기록도 함께 사라져요.`,
      confirmText: '뺄게요',
      cancelText: '그대로 둘게요',
      defaultFocus: 'cancel',
    });
  };

  const save = async () => {
    const checked = validateGoals(value);
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api(`/api/growth/weeks/${me.weekStart}/goals`, { method: 'PUT', body: JSON.stringify({ goals: checked.goals }) });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="growth-panel">
      {confirmDialog}
      <section className="card">
        <span className="growth-kicker">{me.weekLabel}</span>
        <h2 style={{ margin: '4px 0 6px', fontSize: 24 }}>이번 주 목표 정하기</h2>
        <p className="hint" style={{ margin: 0 }}>해 보고 싶은 행동을 1~3개 골라요. 일요일까지 언제든 바꿀 수 있어요.</p>
      </section>
      <Notice type="error" message={error} />
      <GrowthGoalPicker value={value} onChange={setValue} groups={groups} confirmRemove={confirmRemove} />
      <Notice type="error" message={error} />
      <div className="growth-actions">
        <button type="button" className="outline" onClick={onDone}>취소</button>
        <button type="button" onClick={() => void save()} disabled={saving}>{saving ? '저장 중…' : '목표 저장하기'}</button>
      </div>
    </div>
  );
}

// ── 성장로그 기록 ──────────────────────────────────────────────────

function HistoryView({ onBack, onOpen }: { onBack: () => void; onOpen: (weekStart: string) => void }) {
  const [weeks, setWeeks] = useState<GrowthHistoryResponse['weeks'] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<GrowthHistoryResponse>('/api/growth/history')
      .then((d) => setWeeks(d.weeks))
      .catch((e: Error) => setError(e.message));
  }, []);

  return (
    <div className="growth-panel">
      <section className="card">
        <h2 style={{ margin: 0, fontSize: 24 }}>
          <span aria-hidden="true">📖</span> 성장로그 기록
        </h2>
      </section>
      <Notice type="error" message={error} />
      {!weeks && !error && <p className="hint">불러오는 중이에요…</p>}
      {weeks && weeks.length === 0 && <EmptyState title="아직 기록이 없어요" description={GROWTH_GOALS_ENABLED ? '이번 주 목표를 정하면 여기에 쌓여요.' : '성찰을 하면 여기에 쌓여요.'} />}
      {weeks && weeks.length > 0 && (
        <ul className="growth-history-list">
          {weeks.map((w) => (
            <li key={w.weekStart}>
              <button type="button" className="growth-history-item" onClick={() => onOpen(w.weekStart)}>
                <strong>{w.label}</strong>
                <span className={`growth-status${w.status === 'completed' ? ' is-done' : w.status === 'reflecting' ? ' is-doing' : ''}`}>
                  {w.hasFeedback ? `피드백 · ${STATUS_LABEL[w.status]}` : STATUS_LABEL[w.status]}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="outline" onClick={onBack}>← 처음으로</button>
    </div>
  );
}

function WeekView({ weekStart, onBack }: { weekStart: string; onBack: () => void }) {
  const [data, setData] = useState<GrowthWeekResponse | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<GrowthWeekResponse>(`/api/growth/weeks/${weekStart}`)
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, [weekStart]);

  return (
    <div className="growth-panel">
      <Notice type="error" message={error} />
      {!data && !error && <p className="hint">불러오는 중이에요…</p>}
      {data && (
        <section className="card">
          <span className="growth-kicker">MY GROWTH</span>
          <h2 style={{ margin: '4px 0 16px', fontSize: 24 }}>{data.weekLabel}</h2>
          {data.record ? (
            <GrowthWeekSummary record={data.record} behaviors={data.behaviors} categories={data.categories} showResponses />
          ) : (
            <p className="hint" style={{ margin: 0 }}>이 주에는 남긴 기록이 없어요.</p>
          )}
        </section>
      )}
      {data?.feedback && <TeacherFeedback feedback={data.feedback} />}
      <button type="button" className="outline" onClick={onBack}>← 기록 목록</button>
    </div>
  );
}

/** 교사가 해당 주에 남긴 피드백을 보여 줍니다. */
function TeacherFeedback({ feedback, title = '선생님 피드백' }: { feedback: string; title?: string }) {
  return (
    <section className="card">
      <h3 className="growth-section-title">{title}</h3>
      <p style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{feedback}</p>
    </section>
  );
}
