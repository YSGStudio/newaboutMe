'use client';

/**
 * GrowthReflect — 이번 주 성찰(학생).
 *
 * 주간 목표를 쓰면 4단계: 1 행동 돌아보기 → 2 목표 돌아보기 → 3 성찰일기 → 4 다음 주 목표.
 * 지금은 주간 목표를 내려 두어(lib/features.ts GROWTH_GOALS_ENABLED) 2단계예요: 행동 돌아보기 → 성찰일기.
 * 목표 없이 바로 시작하고, 첫 저장에서 그 주 기록이 생겨요. 위에 진행 표시(1/2·2/2)가 있어요.
 * 고르거나 쓴 내용은 2초 동안 손을 멈추거나 "다음"을 누르면 임시 저장되고(R25),
 * 저장 상태(저장 중 / 저장됨 / 저장 실패, 다시 시도)를 진행 표시 옆에 보여 줍니다.
 * 다시 열면 마지막으로 저장한 단계부터 이어서 해요(currentStep).
 * 마지막 단계를 저장하면 완료 화면이 나옵니다(R27). 목표를 쓸 때는 고른 목표가 다음 주 목표로 들어가요(R26).
 * 점수는 어디에도 보여 주지 않아요(R29).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Notice from '@/components/ui/Notice';
import Tabs from '@/components/ui/Tabs';
import { averageScore } from '@/lib/growth/scoring';
import { formatScore } from '@/lib/growth/insights';
import { useConfirm } from '@/components/ui/useConfirm';
import GrowthGoalPicker, { type GoalGroup } from '@/components/growth/GrowthGoalPicker';
import { studentApi as api } from '@/lib/api-client';
import { GROWTH_GOALS_ENABLED } from '@/lib/features';
import { categoryRecommendations, nextWeekRecommendations, reflectionChips } from '@/lib/growth/recommend';
import { validateGoals } from '@/lib/growth/validation';
import {
  CATEGORY_VISUAL,
  MAX_REFLECTION_LENGTH,
  NEXT_GOALS_EXIST,
  REFLECTION_QUESTIONS,
  RESPONSE_OPTIONS,
  SELF_CHECK_OPTIONS,
  type BehaviorResponse,
  type GoalDraft,
  type GoalSelfCheck,
  type GrowthWeekResponse,
  type ReflectionKey,
  type WeekRecord,
  type WeeklyReflection,
} from '@/lib/growth/types';

type Props = {
  weekStart: string;
  /** 성찰 화면을 닫을 때(나가기·완료 후 처음으로). 첫 화면이 다시 불러온다. */
  onExit: () => void;
};

type SaveState = 'idle' | 'saving' | 'saved' | 'error';
type Pending = {
  responses: Record<string, BehaviorResponse | null>;
  selfChecks: Record<string, GoalSelfCheck | null>;
  reflection: Partial<WeeklyReflection>;
};

const AUTOSAVE_MS = 2000;
const STEP_TITLES: Record<number, string> = { 1: '행동 돌아보기', 2: '목표 돌아보기', 3: '성찰일기', 4: '다음 주 목표' };
/** 화면에 보이는 단계 — 단계 번호(1~4)는 DB current_step과 같게 두고, 목표를 내리면 2·4를 건너뛴다. */
const STEPS = GROWTH_GOALS_ENABLED ? [1, 2, 3, 4] : [1, 3];
/** 저장된 단계가 지금 쓰지 않는 단계면 그 앞의 쓰는 단계로 맞춘다(예: 목표를 쓰던 때 4단계 → 3단계). */
const lastStep = STEPS[STEPS.length - 1];
const toVisibleStep = (saved: number) => [...STEPS].reverse().find((s) => s <= saved) ?? STEPS[0];
const emptyPending = (): Pending => ({ responses: {}, selfChecks: {}, reflection: {} });
const hasPending = (p: Pending) =>
  Object.keys(p.responses).length + Object.keys(p.selfChecks).length + Object.keys(p.reflection).length > 0;

export default function GrowthReflect({ weekStart, onExit }: Props) {
  const { confirm, confirmDialog } = useConfirm();
  const [data, setData] = useState<GrowthWeekResponse | null>(null);
  const [loadError, setLoadError] = useState('');
  const [step, setStep] = useState(1);
  const [responses, setResponses] = useState<WeekRecord['responses']>({});
  const [selfChecks, setSelfChecks] = useState<Record<string, GoalSelfCheck | null>>({});
  const [reflection, setReflection] = useState<WeeklyReflection>({ best: '', improve: '', next: '' });
  const [nextGoals, setNextGoals] = useState<GoalDraft[]>([]);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [error, setError] = useState('');
  const [finishing, setFinishing] = useState(false);
  /** 행동 돌아보기에서 지금 보고 있는 영역 탭(categoryId). null이면 첫 영역. */
  const [categoryTab, setCategoryTab] = useState<number | null>(null);
  const [done, setDone] = useState(false);

  const pending = useRef<Pending>(emptyPending());
  const timer = useRef<number | null>(null);
  const saving = useRef<Promise<boolean> | null>(null);

  useEffect(() => {
    // 늦게 도착한 응답이 그사이 고른 값을 덮지 않게, 화면이 바뀌었으면 버린다.
    let cancelled = false;
    api<GrowthWeekResponse>(`/api/growth/weeks/${weekStart}`)
      .then((d) => {
        if (cancelled) return;
        setData(d);
        const rec = d.record;
        if (rec) {
          setStep(rec.status === 'completed' ? STEPS[0] : toVisibleStep(rec.currentStep));
          setResponses(rec.responses);
          setSelfChecks(Object.fromEntries(rec.goals.map((g) => [g.id, g.selfCheck])));
          setReflection(rec.reflection);
        }
        setNextGoals(d.nextWeekGoals.map((g) => ({ behaviorId: g.behaviorId, goalText: g.goalText, source: g.source })));
      })
      .catch((e: Error) => {
        if (!cancelled) setLoadError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [weekStart]);

  /** 모아 둔 변경을 보낸다. 실패하면 다시 모아 두고 false. */
  const flush = useCallback(
    async (nextStep?: number): Promise<boolean> => {
      if (timer.current) {
        window.clearTimeout(timer.current);
        timer.current = null;
      }
      if (saving.current) await saving.current;
      const batch = pending.current;
      if (!hasPending(batch) && nextStep === undefined) return true;
      pending.current = emptyPending();
      setSaveState('saving');
      const run = api('/api/growth/weeks/' + weekStart + '/reflection', {
        method: 'PUT',
        body: JSON.stringify({
          ...(nextStep ? { step: nextStep } : {}),
          ...(Object.keys(batch.responses).length ? { responses: batch.responses } : {}),
          ...(Object.keys(batch.selfChecks).length ? { selfChecks: batch.selfChecks } : {}),
          ...(Object.keys(batch.reflection).length ? { reflection: batch.reflection } : {}),
        }),
      })
        .then(() => {
          setSaveState('saved');
          return true;
        })
        .catch((e: Error) => {
          // 보내지 못한 변경은 그 뒤에 생긴 변경 아래에 다시 깐다(새 값이 이긴다).
          pending.current = {
            responses: { ...batch.responses, ...pending.current.responses },
            selfChecks: { ...batch.selfChecks, ...pending.current.selfChecks },
            reflection: { ...batch.reflection, ...pending.current.reflection },
          };
          setSaveState('error');
          setError(e.message);
          return false;
        });
      saving.current = run;
      const ok = await run;
      saving.current = null;
      return ok;
    },
    [weekStart],
  );

  const schedule = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), AUTOSAVE_MS);
  }, [flush]);

  // 탭을 닫거나 다른 앱으로 넘어갈 때 — 2초를 기다리지 않고 keepalive로 바로 보낸다(페이지가 닫혀도 요청은 끝까지 간다).
  useEffect(() => {
    const send = () => {
      const batch = pending.current;
      if (!hasPending(batch)) return;
      pending.current = emptyPending();
      if (timer.current) window.clearTimeout(timer.current);
      void fetch(`/api/growth/weeks/${weekStart}/reflection`, {
        method: 'PUT',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batch),
      });
    };
    const onHide = () => {
      if (document.visibilityState === 'hidden') send();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', send);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', send);
    };
  }, [weekStart]);

  // 화면을 떠날 때 남은 변경을 보낸다.
  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
    if (hasPending(pending.current)) void flush();
  }, [flush]);

  const activeBehaviors = useMemo(() => (data?.behaviors ?? []).filter((b) => b.isActive), [data]);
  const goals = data?.record?.goals ?? [];

  // 목표 없이 시작한 주는 아직 기록 행이 없을 수 있어, 빈 기록을 바탕으로 칩·추천을 계산한다.
  const baseRecord: WeekRecord | null = data
    ? data.record ?? {
        id: '', weekStart, status: 'goals_set', currentStep: 1, completedAt: null, goals: [], responses: {},
        reflection: { best: '', improve: '', next: '' },
      }
    : null;
  const liveRecord: WeekRecord | null = baseRecord
    ? {
        ...baseRecord,
        responses: Object.fromEntries(
          Object.entries(responses).filter(([id]) => activeBehaviors.some((b) => b.id === id)),
        ) as WeekRecord['responses'],
        goals: goals.map((g) => ({ ...g, selfCheck: selfChecks[g.id] ?? null })),
        reflection,
      }
    : null;
  const chips = liveRecord ? reflectionChips(liveRecord, activeBehaviors) : { best: [], improve: [], next: [] };

  if (loadError) return <Notice type="error" message={loadError} />;
  if (!data) return <p className="hint">불러오는 중이에요…</p>;
  if (GROWTH_GOALS_ENABLED && (!data.record || goals.length === 0)) {
    return (
      <div className="growth-panel">
        <Notice type="info" message="먼저 이번 주 목표를 정하면 성찰을 할 수 있어요." />
        <button type="button" className="outline" onClick={onExit}>처음으로</button>
      </div>
    );
  }
  if (!data.editable) {
    return (
      <div className="growth-panel">
        <Notice type="info" message="지난 주 기록은 고칠 수 없어요. 나의 성장 기록에서 볼 수 있어요." />
        <button type="button" className="outline" onClick={onExit}>처음으로</button>
      </div>
    );
  }

  const setResponse = (behaviorId: string, value: BehaviorResponse) => {
    setResponses((prev) => ({ ...prev, [behaviorId]: value }));
    pending.current.responses[behaviorId] = value;
    schedule();
  };
  const setSelfCheck = (goalId: string, value: GoalSelfCheck) => {
    setSelfChecks((prev) => ({ ...prev, [goalId]: value }));
    pending.current.selfChecks[goalId] = value;
    schedule();
  };
  const setAnswer = (key: ReflectionKey, value: string) => {
    const text = value.slice(0, MAX_REFLECTION_LENGTH);
    setReflection((prev) => ({ ...prev, [key]: text }));
    pending.current.reflection[key] = text;
    schedule();
  };
  const addChip = (key: ReflectionKey, sentence: string) => {
    const current = reflection[key];
    const joined = current.trim() ? `${current.replace(/\s+$/, '')}\n${sentence}` : sentence;
    if (joined.length > MAX_REFLECTION_LENGTH) {
      setError(`${MAX_REFLECTION_LENGTH}자까지 쓸 수 있어서 더 넣을 수 없어요.`);
      return;
    }
    setError('');
    setAnswer(key, joined);
  };

  const goTo = async (next: number) => {
    setError('');
    if (step === STEPS[0] && next > step) {
      const missing = activeBehaviors.filter((b) => !responses[b.id]).length;
      if (missing > 0) {
        const ok = await confirm({
          title: '아직 고르지 않은 행동이 있어요',
          message: `아직 고르지 않은 행동이 ${missing}개 있어요.\n그래도 다음으로 갈까요?`,
          confirmText: '다음으로 갈게요',
          cancelText: '마저 고를게요',
        });
        if (!ok) return;
      }
    }
    setStep(next);
    window.scrollTo({ top: 0 });
    await flush(next);
  };

  const finish = async () => {
    setError('');
    const checked = GROWTH_GOALS_ENABLED ? validateGoals(nextGoals) : ({ ok: true, goals: undefined } as const);
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setFinishing(true);
    try {
      if (!(await flush(lastStep))) return;
      const send = async (replace: boolean) => {
        const res = await fetch(`/api/growth/weeks/${weekStart}/complete`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(checked.goals ? { nextGoals: checked.goals, replace } : {}),
        });
        const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string; goals?: { goalText: string }[] };
        return { res, body };
      };
      let { res, body } = await send(false);
      if (res.status === 409 && body.code === NEXT_GOALS_EXIST) {
        const existing = (body.goals ?? []).map((g) => `· ${g.goalText}`).join('\n');
        const ok = await confirm({
          title: '다음 주 목표가 이미 있어요',
          message: `지금 정해진 목표\n${existing}\n\n새로 고른 목표로 바꿀까요?\n빠진 목표의 돌아보기는 함께 지워져요.`,
          confirmText: '바꿀게요',
          cancelText: '그대로 둘게요',
          defaultFocus: 'cancel',
        });
        if (!ok) return;
        ({ res, body } = await send(true));
      }
      if (!res.ok) {
        setError(body.error ?? '저장하지 못했어요. 잠시 뒤 다시 해 주세요.');
        return;
      }
      setDone(true);
      window.scrollTo({ top: 0 });
    } finally {
      setFinishing(false);
    }
  };

  if (done) {
    return (
      <div className="growth-panel">
        <section className="card growth-done">
          <span aria-hidden="true">🌟</span>
          <h2 style={{ margin: '0 0 8px', fontSize: 26 }}>이번 주 성찰을 마쳤어요 🌟</h2>
          {GROWTH_GOALS_ENABLED && <p style={{ margin: '0 0 6px' }}>고른 목표는 {data.nextWeekLabel}의 목표로 들어갔어요.</p>}
          <p className="hint" style={{ margin: 0 }}>일요일까지는 언제든 다시 고칠 수 있어요.</p>
        </section>
        <div className="growth-actions">
          <button type="button" onClick={onExit}>처음으로</button>
          <button type="button" className="outline" onClick={() => { setDone(false); setStep(STEPS[0]); }}>성찰 다시 보기</button>
        </div>
      </div>
    );
  }

  const missingCount = activeBehaviors.filter((b) => !responses[b.id]).length;
  // 행동 돌아보기는 영역별 탭으로 본다. 켜진 문항이 있는 영역만 탭이 된다.
  const tabCategories = data.categories.filter((c) => activeBehaviors.some((b) => b.categoryId === c.id));
  const currentCategory = tabCategories.find((c) => c.id === categoryTab) ?? tabCategories[0] ?? null;
  const categoryIndex = currentCategory ? tabCategories.indexOf(currentCategory) : -1;
  const nextCategory = categoryIndex >= 0 ? tabCategories[categoryIndex + 1] ?? null : null;
  const openCategory = (id: number) => {
    setCategoryTab(id);
    window.scrollTo({ top: 0 });
  };
  const stepIndex = Math.max(STEPS.indexOf(step), 0);
  const nextGroups: GoalGroup[] = (() => {
    const recs = liveRecord ? nextWeekRecommendations(liveRecord, activeBehaviors) : [];
    const groups: GoalGroup[] = recs.map((g) => ({ key: g.key, title: g.title, icon: g.key === 'try_more' ? '🌱' : '🌟', goals: g.goals }));
    categoryRecommendations(data.categories, activeBehaviors).forEach(({ category, goals: list }) =>
      groups.push({ key: `cat-${category.id}`, title: category.name, icon: category.icon, visual: CATEGORY_VISUAL[category.code], goals: list }),
    );
    return groups;
  })();

  return (
    <div className="growth-panel">
      {confirmDialog}
      <section className="card">
        <div className="growth-steps">
          <span>
            {stepIndex + 1}/{STEPS.length} · {STEP_TITLES[step]}
          </span>
          <span className={`growth-save-state${saveState === 'error' ? ' is-error' : ''}`} aria-live="polite">
            {saveState === 'saving' && '저장 중…'}
            {saveState === 'saved' && '저장됨 ✓'}
            {saveState === 'error' && (
              <>
                저장 실패
                <button type="button" className="ghost growth-retry" onClick={() => void flush()}>다시 시도</button>
              </>
            )}
          </span>
        </div>
        <div className="progress-track" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={stepIndex + 1} aria-label="성찰 진행">
          <div className="progress-fill" style={{ width: `${((stepIndex + 1) / STEPS.length) * 100}%` }} />
        </div>
        <p className="hint" style={{ margin: '10px 0 0' }}>{data.weekLabel}</p>
      </section>

      <Notice type="error" message={error} />

      {step === 1 && (
        <>
          <p style={{ margin: 0 }}>이번 주에 나는 어떻게 지냈나요? 영역 탭을 눌러 가며 행동마다 내 점수를 골라 보세요.</p>
          {activeBehaviors.length === 0 && <Notice type="info" message="선생님이 정한 행동이 아직 없어요. 다음으로 넘어가 주세요." />}
          {currentCategory && (
            <Tabs
              items={tabCategories.map((c) => {
                const list = activeBehaviors.filter((b) => b.categoryId === c.id);
                const done = list.every((b) => responses[b.id]);
                return { key: String(c.id), label: `${c.name}${done ? ' ✓' : ''}`, icon: c.icon };
              })}
              value={String(currentCategory.id)}
              onChange={(key) => openCategory(Number(key))}
            />
          )}
          {currentCategory && (() => {
            const c = currentCategory;
            const list = activeBehaviors.filter((b) => b.categoryId === c.id);
            const visual = CATEGORY_VISUAL[c.code];
            const answered = list.filter((b) => responses[b.id]).length;
            const myScore = averageScore(list.map((b) => responses[b.id]));
            return (
              <section
                key={c.id}
                className="card growth-category"
                style={{ '--growth-accent': visual?.accent, '--growth-soft': visual?.soft } as React.CSSProperties}
              >
                <h3 className="growth-category-head">
                  <span aria-hidden="true" className="growth-category-icon">{c.icon}</span>
                  <span>{c.name}</span>
                  <span className="growth-category-progress">{answered}/{list.length}</span>
                </h3>
                {list.map((b) => (
                  <div key={b.id} className="growth-behavior" role="radiogroup" aria-label={b.statement}>
                    <p className="growth-behavior-text">{b.statement}</p>
                    <div className="growth-choices">
                      {RESPONSE_OPTIONS.map((o) => (
                        <button
                          key={o.value}
                          type="button"
                          role="radio"
                          aria-checked={responses[b.id] === o.value}
                          className={`growth-choice${responses[b.id] === o.value ? ' is-selected' : ''}`}
                          onClick={() => setResponse(b.id, o.value)}
                        >
                          <span aria-hidden="true">{o.icon}</span>
                          <span>{o.label}</span>
                          <small className="growth-choice-score">{o.score === null ? '점수 없음' : `${o.score}점`}</small>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                <p className="growth-my-score">
                  내 {c.name} 점수 <strong>{myScore === null ? '아직 없어요' : `${formatScore(myScore)}점`}</strong>
                  <span> / 3점</span>
                </p>
              </section>
            );
          })()}
          {missingCount > 0 && activeBehaviors.length > 0 && (
            <p className="hint" style={{ margin: 0 }}>아직 고르지 않은 행동이 모두 {missingCount}개 있어요.</p>
          )}
        </>
      )}

      {step === 2 && (
        <section className="card">
          <h3 className="growth-section-title">
            <span aria-hidden="true">🎯</span> 이번 주 목표를 얼마나 실천했나요?
          </h3>
          {goals.map((g) => (
            <div key={g.id} className="growth-behavior" role="radiogroup" aria-label={g.goalText}>
              <p className="growth-behavior-text">{g.goalText}</p>
              <div className="growth-choices">
                {SELF_CHECK_OPTIONS.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={selfChecks[g.id] === o.value}
                    className={`growth-choice${selfChecks[g.id] === o.value ? ' is-selected' : ''}`}
                    onClick={() => setSelfCheck(g.id, o.value)}
                  >
                    <span aria-hidden="true">{o.icon}</span>
                    <span>{o.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}

      {step === 3 && (
        <section className="card">
          <h3 className="growth-section-title">
            <span aria-hidden="true">📝</span> 성찰일기
          </h3>
          <p className="hint" style={{ marginTop: 0 }}>쓰고 싶은 만큼 써요. 비워 둬도 괜찮아요.</p>
          {REFLECTION_QUESTIONS.map((q) => (
            <div key={q.key} style={{ marginBottom: 20 }}>
              <label htmlFor={`growth-${q.key}`} style={{ color: 'var(--text)', fontSize: 17 }}>{q.label}</label>
              <textarea
                id={`growth-${q.key}`}
                value={reflection[q.key]}
                maxLength={MAX_REFLECTION_LENGTH}
                onChange={(e) => setAnswer(q.key, e.target.value)}
              />
              <span className="growth-counter">{reflection[q.key].length}/{MAX_REFLECTION_LENGTH}</span>
              {chips[q.key].length > 0 && (
                <div>
                  <span className="hint">눌러서 넣어 보세요</span>
                  <div className="growth-chips">
                    {chips[q.key].map((sentence) => (
                      <button key={sentence} type="button" className="growth-chip" onClick={() => addChip(q.key, sentence)}>
                        + {sentence}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {step === 4 && (
        <>
          <p style={{ margin: 0 }}>{data.nextWeekLabel}에 해 보고 싶은 목표를 1~3개 골라요.</p>
          <GrowthGoalPicker value={nextGoals} onChange={setNextGoals} groups={nextGroups} />
        </>
      )}

      <div className="growth-actions">
        {step === STEPS[0] && categoryIndex > 0 ? (
          <button type="button" className="outline" onClick={() => openCategory(tabCategories[categoryIndex - 1].id)}>← 이전 영역</button>
        ) : stepIndex > 0 ? (
          <button type="button" className="outline" onClick={() => void goTo(STEPS[stepIndex - 1])}>← 이전</button>
        ) : (
          <button type="button" className="outline" onClick={async () => { await flush(); onExit(); }}>나가기</button>
        )}
        {step === STEPS[0] && nextCategory ? (
          // 행동 돌아보기에서는 다음 영역 탭부터 차례로 — 마지막 영역에서 다음 단계로 넘어간다.
          <button type="button" onClick={() => openCategory(nextCategory.id)}>다음 영역: {nextCategory.name} →</button>
        ) : step !== lastStep ? (
          <button type="button" onClick={() => void goTo(STEPS[stepIndex + 1])}>다음 →</button>
        ) : (
          <button type="button" onClick={() => void finish()} disabled={finishing}>
            {finishing ? '저장 중…' : '저장하고 마치기'}
          </button>
        )}
      </div>
    </div>
  );
}
