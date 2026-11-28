'use client';

/**
 * GrowthGoalPicker — 목표 1~3개 고르기(학생).
 *
 * "이번 주 목표 정하기" 화면과 성찰 4단계 "다음 주 목표"가 함께 씁니다.
 * 위에는 고른 목표(빼기 버튼), 그 아래 직접 쓰기 칸, 맨 아래 추천 묶음(누르면 넣고 다시 누르면 뺌)이 있습니다.
 * 같은 행동은 한 번만 들어갑니다(goalKey). 3개가 차면 추천을 눌러도 더 들어가지 않고 안내만 보여요.
 */
import { useState } from 'react';
import { goalKey } from '@/lib/growth/recommend';
import { MAX_GOAL_LENGTH, MAX_GOALS, type GoalDraft } from '@/lib/growth/types';

export type GoalGroup = {
  key: string;
  title: string;
  icon?: string;
  /** 영역 색 — 있으면 --growth-accent / --growth-soft로 넘긴다. */
  visual?: { accent: string; soft: string };
  goals: GoalDraft[];
  /** "한 번에 고르기" 버튼을 보여 줄지(지난주 목표 다시 하기). */
  pickAll?: boolean;
};

type Props = {
  value: GoalDraft[];
  onChange: (goals: GoalDraft[]) => void;
  groups: GoalGroup[];
  /** 목표를 뺄 때 확인이 필요한지(돌아보기 응답이 있는 목표, R16). true를 돌려주면 뺀다. */
  confirmRemove?: (goal: GoalDraft) => Promise<boolean>;
};

export default function GrowthGoalPicker({ value, onChange, groups, confirmRemove }: Props) {
  const [custom, setCustom] = useState('');
  const [notice, setNotice] = useState('');
  const picked = new Set(value.map(goalKey));

  const add = (goal: GoalDraft) => {
    if (picked.has(goalKey(goal))) return;
    if (value.length >= MAX_GOALS) {
      setNotice(`목표는 ${MAX_GOALS}개까지 정할 수 있어요. 하나를 빼고 다시 골라 주세요.`);
      return;
    }
    setNotice('');
    onChange([...value, goal]);
  };

  const remove = async (goal: GoalDraft) => {
    if (confirmRemove && !(await confirmRemove(goal))) return;
    setNotice('');
    onChange(value.filter((g) => goalKey(g) !== goalKey(goal)));
  };

  const toggle = (goal: GoalDraft) => {
    const existing = value.find((g) => goalKey(g) === goalKey(goal));
    if (existing) void remove(existing);
    else add(goal);
  };

  const pickAll = (goals: GoalDraft[]) => {
    const merged = [...value];
    goals.forEach((g) => {
      if (merged.length < MAX_GOALS && !merged.some((m) => goalKey(m) === goalKey(g))) merged.push(g);
    });
    if (merged.length === MAX_GOALS && goals.some((g) => !merged.some((m) => goalKey(m) === goalKey(g)))) {
      setNotice(`목표는 ${MAX_GOALS}개까지 정할 수 있어서 앞의 것만 넣었어요.`);
    } else setNotice('');
    onChange(merged);
  };

  const addCustom = () => {
    const text = custom.trim();
    if (!text) {
      setNotice('목표를 써 주세요.');
      return;
    }
    add({ behaviorId: null, goalText: text, source: 'custom' });
    if (value.length < MAX_GOALS) setCustom('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="card growth-picked" aria-live="polite">
        <h3 className="growth-section-title">
          <span aria-hidden="true">⭐</span> 내가 고른 목표 ({value.length}/{MAX_GOALS})
        </h3>
        {value.length === 0 ? (
          <p className="hint" style={{ margin: 0 }}>아래에서 목표를 골라 보거나 직접 써 보세요.</p>
        ) : (
          <ul className="growth-goal-list">
            {value.map((g, i) => (
              <li key={goalKey(g)}>
                <span aria-hidden="true">{i + 1}.</span>
                <span className="growth-goal-text">{g.goalText}</span>
                <button type="button" className="growth-remove" aria-label={`${g.goalText} 빼기`} onClick={() => void remove(g)}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        {notice && <p className="notice info" style={{ margin: '12px 0 0' }}>{notice}</p>}

        <label htmlFor="growth-custom-goal" style={{ marginTop: 16, fontSize: 15 }}>직접 쓰기</label>
        <div className="growth-custom">
          <input
            id="growth-custom-goal"
            value={custom}
            maxLength={MAX_GOAL_LENGTH}
            placeholder="예: 하루에 책 10쪽 읽기"
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                addCustom();
              }
            }}
          />
          <button type="button" className="ghost" onClick={addCustom}>넣기</button>
        </div>
        <span className="growth-counter">{custom.length}/{MAX_GOAL_LENGTH}</span>
      </section>

      {groups.map((group) => (
        <section
          key={group.key}
          className={group.visual ? 'card growth-category' : 'card'}
          style={group.visual ? ({ '--growth-accent': group.visual.accent, '--growth-soft': group.visual.soft } as React.CSSProperties) : undefined}
        >
          <div className="growth-category-head" style={{ flexWrap: 'wrap' }}>
            {group.icon && <span aria-hidden="true" className="growth-category-icon">{group.icon}</span>}
            <span>{group.title}</span>
            {group.pickAll && group.goals.length > 1 && (
              <button type="button" className="outline" style={{ width: 'auto', minHeight: 48, marginLeft: 'auto', fontSize: 15 }} onClick={() => pickAll(group.goals)}>
                한 번에 고르기
              </button>
            )}
          </div>
          <div className="growth-goal-options">
            {group.goals.map((g) => {
              const selected = picked.has(goalKey(g));
              return (
                <button
                  key={goalKey(g)}
                  type="button"
                  className={`growth-goal-option${selected ? ' is-selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => toggle(g)}
                >
                  <span aria-hidden="true">{selected ? '✓' : '+'}</span>
                  <span>{g.goalText}</span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
