'use client';

/**
 * GrowthBehaviorSettings — 학급설정 > 나의 성장 > "행동 돌아보기 문항" 창(교사).
 *
 * 학생이 금요일에 체크하는 행동 문항을 학급별로 관리합니다.
 * - 영역(학습과 참여 · 자기관리와 책임 · 소통과 협력 · 성장과 도전 · 마음과 생활)별 카드
 * - 문항마다 켜기/끄기 스위치, ✏️ 고치기(행동 문장 "~했어요", 주간 목표를 켰을 때만 목표 문장 "~하기"), 직접 추가한 문항은 🗑️ 지우기
 * - 영역 아래 "＋ 문항 추가", 맨 위 "기본값으로 되돌리기"(기본 20문항 복원, 추가 문항은 지움)
 * 기본 문항은 지울 수 없고 끄기만 합니다. 지운 문항도 지난 기록에서는 그대로 보입니다.
 * 처음 열면 기본 20문항이 이 학급 몫으로 복사됩니다(lib/growth/server.ts).
 */
import { useEffect, useState } from 'react';
import Notice from '@/components/ui/Notice';
import { useConfirm } from '@/components/ui/useConfirm';
import { api } from '@/lib/api-client';
import { GROWTH_GOALS_ENABLED } from '@/lib/features';
import { CATEGORY_VISUAL, MAX_GOAL_LENGTH, MAX_STATEMENT_LENGTH, type GrowthBehavior, type GrowthCategory } from '@/lib/growth/types';

type Props = { classId: string };

type Draft = { statement: string; goalText: string };

export default function GrowthBehaviorSettings({ classId }: Props) {
  const { confirm, confirmDialog } = useConfirm();
  const [categories, setCategories] = useState<GrowthCategory[]>([]);
  const [behaviors, setBehaviors] = useState<GrowthBehavior[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [editingId, setEditingId] = useState('');
  const [editDraft, setEditDraft] = useState<Draft>({ statement: '', goalText: '' });
  const [addingCategory, setAddingCategory] = useState<number | null>(null);
  const [addDraft, setAddDraft] = useState<Draft>({ statement: '', goalText: '' });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const flash = (text: string, isError = false) => {
    if (isError) setError(text);
    else setMsg(text);
    window.setTimeout(() => {
      setMsg('');
      setError('');
    }, 2500);
  };

  useEffect(() => {
    if (!classId) return;
    setLoading(true);
    api<{ categories: GrowthCategory[]; behaviors: GrowthBehavior[] }>(`/api/teacher/growth-behaviors?classId=${classId}`)
      .then((d) => {
        setCategories(d.categories);
        setBehaviors(d.behaviors);
      })
      .catch((e: Error) => flash(e.message, true))
      .finally(() => setLoading(false));
  }, [classId]);

  const replaceBehavior = (next: GrowthBehavior) => setBehaviors((prev) => prev.map((b) => (b.id === next.id ? next : b)));

  const toggle = async (b: GrowthBehavior) => {
    setBusyId(b.id);
    replaceBehavior({ ...b, isActive: !b.isActive });
    try {
      const d = await api<{ behavior: GrowthBehavior }>(`/api/teacher/growth-behaviors/${b.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !b.isActive }),
      });
      replaceBehavior(d.behavior);
    } catch (e) {
      replaceBehavior(b);
      flash((e as Error).message, true);
    } finally {
      setBusyId('');
    }
  };

  const startEdit = (b: GrowthBehavior) => {
    setEditingId(b.id);
    setEditDraft({ statement: b.statement, goalText: b.goalText });
  };

  const saveEdit = async (b: GrowthBehavior) => {
    setBusyId(b.id);
    try {
      const d = await api<{ behavior: GrowthBehavior }>(`/api/teacher/growth-behaviors/${b.id}`, {
        method: 'PATCH',
        // 주간 목표를 내린 동안에는 목표 문장 칸이 없으니 행동 문장만 보낸다(저장된 목표 문장은 그대로).
        body: JSON.stringify(GROWTH_GOALS_ENABLED ? editDraft : { statement: editDraft.statement }),
      });
      replaceBehavior(d.behavior);
      setEditingId('');
      flash('문항이 저장되었습니다.');
    } catch (e) {
      flash((e as Error).message, true);
    } finally {
      setBusyId('');
    }
  };

  const remove = async (b: GrowthBehavior) => {
    const ok = await confirm({
      title: '문항 삭제',
      message: `"${b.statement}" 문항을 지웁니다.\n학생 화면에서 사라지고, 이미 답한 지난 기록은 그대로 남습니다.`,
      confirmText: '삭제',
      cancelText: '취소',
      defaultFocus: 'cancel',
    });
    if (!ok) return;
    setBusyId(b.id);
    try {
      await api(`/api/teacher/growth-behaviors/${b.id}`, { method: 'DELETE' });
      setBehaviors((prev) => prev.filter((x) => x.id !== b.id));
      flash('문항이 삭제되었습니다.');
    } catch (e) {
      flash((e as Error).message, true);
    } finally {
      setBusyId('');
    }
  };

  const add = async (categoryId: number) => {
    setBusyId(`add-${categoryId}`);
    try {
      const d = await api<{ behavior: GrowthBehavior }>('/api/teacher/growth-behaviors', {
        method: 'POST',
        // 목표 문장은 DB에서 필수다. 칸을 감춘 동안에는 행동 문장으로 채워 두고, 목표를 다시 켜면 교사가 고친다.
        body: JSON.stringify({
          classId,
          categoryId,
          statement: addDraft.statement,
          goalText: GROWTH_GOALS_ENABLED ? addDraft.goalText : addDraft.statement.trim().slice(0, MAX_GOAL_LENGTH),
        }),
      });
      setBehaviors((prev) => [...prev, d.behavior]);
      setAddingCategory(null);
      setAddDraft({ statement: '', goalText: '' });
      flash('문항이 추가되었습니다.');
    } catch (e) {
      flash((e as Error).message, true);
    } finally {
      setBusyId('');
    }
  };

  const reset = async () => {
    const ok = await confirm({
      title: '기본값으로 되돌리기',
      message: '기본 20문항을 원래 문장으로 되돌리고 모두 켭니다.\n직접 추가한 문항은 삭제됩니다(지난 기록은 남습니다).',
      confirmText: '되돌리기',
      cancelText: '취소',
      defaultFocus: 'cancel',
    });
    if (!ok) return;
    setBusyId('reset');
    try {
      const d = await api<{ categories: GrowthCategory[]; behaviors: GrowthBehavior[] }>('/api/teacher/growth-behaviors/reset', {
        method: 'POST',
        body: JSON.stringify({ classId }),
      });
      setCategories(d.categories);
      setBehaviors(d.behaviors);
      setEditingId('');
      flash('기본값으로 되돌렸습니다.');
    } catch (e) {
      flash((e as Error).message, true);
    } finally {
      setBusyId('');
    }
  };

  if (loading) return <p style={{ color: '#94a3b8', fontSize: 14 }}>불러오는 중...</p>;

  const activeCount = behaviors.filter((b) => b.isActive).length;

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {confirmDialog}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <h3 style={{ margin: '0 0 2px', fontSize: 17 }}>행동 돌아보기 문항</h3>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
            학생이 주마다 체크하는 행동입니다. 켜진 문항만 학생 화면{GROWTH_GOALS_ENABLED ? '과 목표 추천' : ''}에 나옵니다. ({activeCount}/{behaviors.length}개 사용)
          </p>
        </div>
        <button type="button" className="outline" style={{ width: 'auto', padding: '4px 12px', fontSize: 12 }} onClick={() => void reset()} disabled={busyId === 'reset'}>
          {busyId === 'reset' ? '되돌리는 중...' : '기본값으로 되돌리기'}
        </button>
      </div>

      <Notice type="success" message={msg} />
      <Notice type="error" message={error} />

      {categories.map((c) => {
        const list = behaviors.filter((b) => b.categoryId === c.id);
        const visual = CATEGORY_VISUAL[c.code];
        return (
          <div
            key={c.id}
            className="card growth-category"
            style={{ padding: 16, '--growth-accent': visual?.accent, '--growth-soft': visual?.soft } as React.CSSProperties}
          >
            <div className="growth-category-head" style={{ fontSize: 15, marginBottom: 10 }}>
              <span aria-hidden="true" className="growth-category-icon" style={{ width: 32, height: 32, fontSize: 18 }}>{c.icon}</span>
              <span>{c.name}</span>
              <span className="badge" style={{ marginLeft: 'auto' }}>{list.filter((b) => b.isActive).length}/{list.length}</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {list.length === 0 && <p className="hint" style={{ margin: 0 }}>문항이 없습니다.</p>}
              {list.map((b) =>
                editingId === b.id ? (
                  <div key={b.id} style={{ display: 'grid', gap: 8, padding: '12px 14px', border: '1.5px solid var(--primary)', borderRadius: 10, background: '#fff' }}>
                    <BehaviorFields draft={editDraft} onChange={setEditDraft} idPrefix={`edit-${b.id}`} />
                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      <button type="button" className="outline" style={{ width: 'auto', minHeight: 36, padding: '4px 14px', fontSize: 13 }} onClick={() => setEditingId('')}>취소</button>
                      <button type="button" style={{ width: 'auto', minHeight: 36, padding: '4px 14px', fontSize: 13 }} onClick={() => void saveEdit(b)} disabled={busyId === b.id}>
                        {busyId === b.id ? '저장 중...' : '저장'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    key={b.id}
                    style={{
                      display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) auto', gap: 12, alignItems: 'center',
                      padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 10,
                      background: b.isActive ? '#fff' : '#f8fafc', opacity: b.isActive ? 1 : 0.7,
                    }}
                  >
                    <Switch on={b.isActive} disabled={busyId === b.id} label={b.statement} onToggle={() => void toggle(b)} />
                    <div style={{ minWidth: 0 }}>
                      <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: b.isActive ? 'var(--text)' : 'var(--muted)', wordBreak: 'keep-all' }}>
                        {b.statement}
                        {!b.isDefault && <span className="badge" style={{ marginLeft: 6, fontSize: 11 }}>추가</span>}
                      </p>
                      {GROWTH_GOALS_ENABLED && (
                        <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--muted)', wordBreak: 'keep-all' }}>목표: {b.goalText}</p>
                      )}
                    </div>
                    <div className="row" style={{ gap: 4 }}>
                      <button type="button" className="outline" aria-label={`${b.statement} 고치기`} style={{ width: 36, minHeight: 36, padding: 0 }} onClick={() => startEdit(b)}>
                        <span aria-hidden="true">✏️</span>
                      </button>
                      {!b.isDefault && (
                        <button type="button" className="outline" aria-label={`${b.statement} 삭제`} style={{ width: 36, minHeight: 36, padding: 0 }} onClick={() => void remove(b)} disabled={busyId === b.id}>
                          <span aria-hidden="true">🗑️</span>
                        </button>
                      )}
                    </div>
                  </div>
                ),
              )}

              {addingCategory === c.id ? (
                <div style={{ display: 'grid', gap: 8, padding: '12px 14px', border: '1.5px dashed var(--primary)', borderRadius: 10, background: '#fff' }}>
                  <BehaviorFields draft={addDraft} onChange={setAddDraft} idPrefix={`add-${c.id}`} />
                  <div className="row" style={{ justifyContent: 'flex-end' }}>
                    <button type="button" className="outline" style={{ width: 'auto', minHeight: 36, padding: '4px 14px', fontSize: 13 }} onClick={() => setAddingCategory(null)}>취소</button>
                    <button type="button" style={{ width: 'auto', minHeight: 36, padding: '4px 14px', fontSize: 13 }} onClick={() => void add(c.id)} disabled={busyId === `add-${c.id}`}>
                      {busyId === `add-${c.id}` ? '추가 중...' : '추가'}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="ghost"
                  style={{ width: 'auto', alignSelf: 'flex-start', minHeight: 36, padding: '4px 14px', fontSize: 13 }}
                  onClick={() => {
                    setAddingCategory(c.id);
                    setAddDraft({ statement: '', goalText: '' });
                  }}
                >
                  ＋ 문항 추가
                </button>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}

/** 행동 문장 + 목표 문장 입력 두 칸. 추가·고치기가 같이 쓴다. */
function BehaviorFields({ draft, onChange, idPrefix }: { draft: Draft; onChange: (d: Draft) => void; idPrefix: string }) {
  return (
    <>
      <div>
        <label htmlFor={`${idPrefix}-statement`}>행동 문장 (학생이 체크, ~했어요)</label>
        <input
          id={`${idPrefix}-statement`}
          value={draft.statement}
          maxLength={MAX_STATEMENT_LENGTH}
          placeholder="예: 친구에게 먼저 인사했어요."
          onChange={(e) => onChange({ ...draft, statement: e.target.value })}
        />
      </div>
      {GROWTH_GOALS_ENABLED && <div>
        <label htmlFor={`${idPrefix}-goal`}>목표 문장 (목표 추천에 쓰임, ~하기)</label>
        <input
          id={`${idPrefix}-goal`}
          value={draft.goalText}
          maxLength={MAX_GOAL_LENGTH}
          placeholder="예: 친구에게 먼저 인사하기"
          onChange={(e) => onChange({ ...draft, goalText: e.target.value })}
        />
      </div>}
    </>
  );
}

/** 켜기/끄기 스위치 — ClassSettings의 FeatureToggle 스위치와 같은 모양. */
function Switch({ on, disabled, label, onToggle }: { on: boolean; disabled: boolean; label: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`${label} ${on ? '끄기' : '켜기'}`}
      onClick={onToggle}
      disabled={disabled}
      style={{ width: 44, minHeight: 24, height: 24, padding: 0, borderRadius: 12, background: on ? '#16a34a' : '#cbd5e1', boxShadow: 'none', position: 'relative' }}
    >
      <span style={{ position: 'absolute', top: 3, left: on ? 22 : 3, width: 18, height: 18, borderRadius: '50%', background: '#fff', transition: 'left .2s', boxShadow: '0 1px 3px rgba(0,0,0,.2)' }} />
    </button>
  );
}
