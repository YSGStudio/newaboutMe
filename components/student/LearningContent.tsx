'use client';

/**
 * LearningContent — 학생 "배움성찰" 탭.
 *
 * 선생님이 연 활동을 책 카드로 보여주고, 책을 누르면 상세에서
 * 결과물(사진·PDF)을 올리고 성찰 질문에 답을 씁니다. 선생님 피드백이 오면 함께 보입니다.
 * 선생님이 적은 평가요소는 여기서 그대로 "선생님 질문"으로 보입니다. 질문 아래에 잘함/보통/노력요함
 * 기준을 보여주고, 선생님이 모든 요소를 평가하면 등급과 코멘트가 나타납니다.
 *
 * 책을 누르면 먼저 읽기 화면이 열리고, 닫기 옆 ✏️ 수정하기를 눌러야 결과물을 올리거나 자기점검을 고칠 수 있어요.
 * 결과물에는 사진·PDF·링크와 함께 별빛보드 작업장도 붙일 수 있어요(StarboardEvidence).
 *
 * 문구는 모두 해요체입니다. 상태 판정과 파일 규칙은 lib/learning.ts 한 곳에서 가져옵니다.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import Notice from '@/components/ui/Notice';
import { useConfirm } from '@/components/ui/useConfirm';
import BookCard from '@/components/student/BookCard';
import { SUBJECT_COLOR, DEFAULT_SUBJECT_COLOR } from '@/lib/subjects';
import { formatDateInSeoul } from '@/lib/date';
import { studentApi as api } from '@/lib/api-client';
import { shrinkImageForUpload } from '@/lib/image-upload';
import { claimReward } from '@/lib/reward-claim-client';
import {
  LearningStatus,
  STUDENT_STATUS_LABEL,
  STATUS_COLOR,
  MAX_ANSWER_LENGTH,
  MAX_FILES_PER_SUBMISSION,
  MAX_FILE_BYTES,
  MAX_LINKS_PER_SUBMISSION,
  checkLearningFile,
  checkLearningLink,
  isPreviewableImage,
  isCriterionQuestion,
  GRADE_LABEL,
  type Grade,
} from '@/lib/learning';
import { CriterionGuide, GradeChip } from '@/components/learning/GradeParts';
import StarboardEvidence, { type EvidenceBoard } from '@/components/learning/StarboardEvidence';

// ── Types ──────────────────────────────────────────────────────────

type ActivityRow = {
  id: string;
  subject: string;
  unit: string;
  title: string;
  created_at: string;
  status: LearningStatus;
  submittedByTeacher: boolean;
  materialCount: number;
  questionCount: number;
};

type SubmissionFile = { id: string; file_name: string; mime_type: string; sort_order: number; url: string | null };
type SubmissionLink = { id: string; url: string; label: string | null; sort_order: number };
type QuestionRow = {
  id: string;
  question: string;
  sort_order: number;
  answer: string;
  criterion_title: string | null;
  level_high: string | null;
  level_mid: string | null;
  level_low: string | null;
  /** 선생님이 모든 요소를 평가한 뒤에만 내려온다 */
  teacherGrade?: Grade | null;
  teacherComment?: string | null;
};

type Detail = {
  activity: { id: string; subject: string; unit: string; title: string; created_at: string };
  questions: QuestionRow[];
  submission: {
    id: string;
    status: string;
    submitted_by: string;
    submitted_at: string | null;
    feedback_text: string | null;
    feedback_updated_at: string | null;
    files: SubmissionFile[];
    links: SubmissionLink[];
    /** 근거로 붙인 별빛보드 작업장 — 옛 응답에는 없을 수 있다 */
    boards?: EvidenceBoard[];
  } | null;
  status: LearningStatus;
  /** 선생님이 활동을 완료해서 결과물(사진·PDF·링크·작업장)을 더 바꿀 수 없는지 — 피드백이 와도 완료 전까지는 올릴 수 있어요 */
  locked: boolean;
  /** 선생님 피드백이나 평가가 있거나 활동을 완료해서 자기점검을 더 고칠 수 없는지 */
  answerLocked: boolean;
};

/** 제출 판정을 하는 학생 라우트(답변·결과물·링크)의 공통 응답 */
/** 답·결과물을 바꾸는 요청의 응답 — 갱신된 상세가 함께 와서 다시 불러오지 않아도 됩니다. */
type SubmitResult = { submitted: boolean; detail: Detail };
type RewardResult = { newBadges: { badge: { name: string } }[] };

/** 제출이 끝났으면 연료·뱃지 소식을, 아니면 기본 문구를 돌려준다. */
const rewardMessage = (result: SubmitResult, fallback: string) => {
  if (result.submitted) return '성찰을 냈어요! 보상을 확인하고 있어요…';
  return fallback;
};

/** 서울 시각 기준 'YYYY-MM' — 월별 탭 그룹 키. 평가기록 탭과 같은 방식입니다. */
const monthKeyOf = (iso: string) => formatDateInSeoul(new Date(iso)).slice(0, 7);
const thisMonth = () => formatDateInSeoul(new Date()).slice(0, 7);

/** 'YYYY. M. D.' — 학생 화면에 보여주는 날짜 표기 */
const formatDay = (iso: string) => new Date(iso).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
const formatShort = (iso: string) => new Date(iso).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' });

export default function LearningContent() {
  const [activities, setActivities] = useState<ActivityRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');

  const [subject, setSubject] = useState('all');
  const [month, setMonth] = useState(thisMonth);

  const [detail, setDetail] = useState<Detail | null>(null);
  const [openingId, setOpeningId] = useState('');
  const [detailLoading, setDetailLoading] = useState(false);

  const [answers, setAnswers] = useState<Record<string, string>>({});
  const { confirm, confirmDialog } = useConfirm();
  const [linkUrl, setLinkUrl] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkSaving, setLinkSaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [modalError, setModalError] = useState('');
  const [modalMsg, setModalMsg] = useState('');
  // 책을 열면 읽기 화면부터 — ✏️ 수정하기를 눌러야 고칠 수 있다.
  const [editing, setEditing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    try {
      const data = await api<{ activities: ActivityRow[] }>('/api/learning/my', { cache: 'no-store' });
      setActivities(data.activities);
      setLoaded(true);
    } catch (err) {
      setError((err as Error).message);
      setLoaded(true);
    }
  };

  useEffect(() => {
    load();
  }, []);

  // ── 필터 ────────────────────────────────────────────────────────

  const subjectsInUse = useMemo(
    () => [...new Set(activities.map((a) => a.subject))],
    [activities]
  );

  const bySubject = useMemo(
    () => (subject === 'all' ? activities : activities.filter((a) => a.subject === subject)),
    [activities, subject]
  );

  /** 과목으로 먼저 좁힌 뒤 월로 묶습니다. 목록이 최신순이라 그룹도 최신 월부터입니다. */
  const monthGroups = useMemo(() => {
    const groups = new Map<string, ActivityRow[]>();
    for (const activity of bySubject) {
      const key = monthKeyOf(activity.created_at);
      const bucket = groups.get(key);
      if (bucket) bucket.push(activity);
      else groups.set(key, [activity]);
    }
    return [...groups.entries()].map(([key, rows]) => ({ key, rows }));
  }, [bySubject]);

  const hasMultipleYears = new Set(monthGroups.map((g) => g.key.slice(0, 4))).size > 1;
  const monthLabel = (key: string) => {
    const m = Number(key.slice(5, 7));
    return hasMultipleYears ? `${key.slice(0, 4)}년 ${m}월` : `${m}월`;
  };

  // 고른 달에 활동이 없으면(이번 달이 비어 있는 경우 등) 전체를 보여줍니다.
  const activeGroup = monthGroups.find((g) => g.key === month);
  const visible = activeGroup ? activeGroup.rows : bySubject;

  // ── 상세 ────────────────────────────────────────────────────────

  const openDetail = async (activityId: string) => {
    setDetailLoading(true);
    setOpeningId(activityId);
    setModalError('');
    setModalMsg('');
    setEditing(false);
    setLinkOpen(false);
    try {
      const data = await api<Detail>(`/api/learning/my/${activityId}`, { cache: 'no-store' });
      setDetail(data);
      setAnswers(Object.fromEntries(data.questions.map((q) => [q.id, q.answer])));
    } catch (err) {
      setModalError((err as Error).message);
    } finally {
      setDetailLoading(false);
      setOpeningId('');
    }
  };

  /**
   * 저장 응답에 실려 온 상세를 화면에 반영합니다.
   * 상세를 다시 GET 하지 않고, 목록(제출 상태 배지)은 기다리지 않고 뒤에서 맞춥니다.
   */
  const applyDetail = (data: Detail) => {
    setDetail(data);
    setAnswers(Object.fromEntries(data.questions.map((q) => [q.id, q.answer])));
    void load();
  };

  const claimLearningReward = (result: SubmitResult) => {
    const submissionId = result.detail.submission?.id;
    if (!result.submitted || !submissionId) return;
    void claimReward('learning', submissionId).then((reward: RewardResult) => {
      const names = (reward.newBadges ?? []).map((item) => item.badge.name);
      setModalMsg(names.length > 0
        ? `성찰을 냈어요! 새 뱃지를 받았어요 — ${names.join(', ')} 🏅`
        : '성찰을 냈어요! 별빛 연료가 쌓였어요 ⛽');
    }).catch(() => {
      // 저장은 이미 성공했다. 보상은 같은 sourceId로 안전하게 재시도할 수 있으므로
      // 저장 오류처럼 보이지 않게 하고 다음 활동 갱신에 맡긴다.
      setModalMsg('성찰을 저장했어요.');
    });
  };

  const locked = Boolean(detail?.locked);
  const answerLocked = Boolean(detail?.answerLocked);
  // 수정 화면에서만 고칠 수 있다(잠금 규칙은 그대로).
  const canEditMaterial = editing && !locked;
  const canEditAnswer = editing && !answerLocked;
  const boardCount = detail?.submission?.boards?.length ?? 0;
  /** 제출이 끝나려면 아직 무엇이 빠졌는지 — 저장 버튼 아래에 쉬운 말로 알려줍니다. */
  const missingItems = (() => {
    if (!detail || answerLocked) return [];
    const items: string[] = [];
    // 결과물은 질문이 없는 활동에서만 꼭 필요해요 — 질문이 있으면 답만 써도 낼 수 있어요.
    const materialCount = (detail.submission?.files.length ?? 0) + (detail.submission?.links.length ?? 0) + boardCount;
    if (detail.questions.length === 0 && materialCount === 0) items.push('결과물(사진·PDF·링크·별빛보드 작업장)을 1개 이상 올려요.');
    const unanswered = detail.questions
      .map((q, index) => ((answers[q.id] ?? '').trim() ? null : index + 1))
      .filter((n): n is number => n !== null);
    if (unanswered.length > 0) items.push(`${unanswered.join(', ')}번 질문에 답을 써요.`);
    return items;
  })();

  const saveAnswer = async () => {
    if (!detail) return;
    // 이번 저장으로 제출이 끝나는 순간에만 한 번 더 묻습니다.
    // 쓰다가 중간에 저장할 때마다 띄우면 읽지 않고 넘기게 되기 때문입니다.
    if (missingItems.length === 0) {
      const ok = await confirm({
        title: '✦ 내기 전에 한 번 더 확인해요',
        message: [
          '내가 쓴 자기점검도 선생님 평가에 들어가요.',
          '내가 한 활동을 다시 떠올리며 제대로 돌아보았나요?',
          '',
          '· 잘된 점과 아쉬운 점을 내 활동에서 찾아 썼나요?',
          '· "네", "잘함"처럼 한 마디로만 쓰지 않았나요?',
        ].join('\n'),
        cancelText: '다시 볼게요',
        confirmText: '네, 낼게요',
        defaultFocus: 'cancel',
      });
      if (!ok) return;
    }
    setSaving(true);
    setModalError('');
    setModalMsg('');
    try {
      const result = await api<SubmitResult>(
        `/api/learning/my/${detail.activity.id}/answer`,
        {
          method: 'PUT',
          body: JSON.stringify({
            answers: detail.questions.map((q) => ({ questionId: q.id, answer: answers[q.id] ?? '' })),
          }),
        }
      );
      applyDetail(result.detail);
      claimLearningReward(result);
      // 다 고쳤으면 읽기 화면으로 돌아간다.
      setEditing(false);

      // 성찰을 내면 별빛 여행 연료와 별빛 퀘스트 뱃지가 함께 쌓입니다.
      setModalMsg(rewardMessage(result, '성찰을 저장했어요.'));
    } catch (err) {
      setModalError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const uploadFile = async (rawFile: File) => {
    if (!detail) return;
    const currentCount = detail.submission?.files.length ?? 0;

    setUploading(true);
    setModalError('');
    setModalMsg('');
    try {
      // 휴대폰 사진은 한 장이 용량 한도를 넘기 쉬워서, 검사 전에 먼저 줄입니다.
      const file = await shrinkImageForUpload(rawFile, MAX_FILE_BYTES);

      // 서버에서도 같은 함수로 다시 검사하지만, 여기서 먼저 걸러 이유를 바로 보여줍니다.
      const rejection = checkLearningFile({ type: file.type, size: file.size }, currentCount);
      if (rejection) {
        setModalError(rejection);
        return;
      }

      const form = new FormData();
      form.append('file', file);
      const result = await api<SubmitResult>(`/api/learning/my/${detail.activity.id}/files`, { method: 'POST', body: form });
      applyDetail(result.detail);
      claimLearningReward(result);
      // 결과물이 마지막 조건이었다면 이때 제출이 끝나고 연료·뱃지가 쌓인다.
      setModalMsg(rewardMessage(result, '결과물을 올렸어요.'));
    } catch (err) {
      setModalError((err as Error).message);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const deleteFile = async (fileId: string) => {
    if (!detail) return;
    setModalError('');
    setModalMsg('');
    try {
      const result = await api<SubmitResult>(`/api/learning/my/${detail.activity.id}/files/${fileId}`, { method: 'DELETE' });
      applyDetail(result.detail);
    } catch (err) {
      setModalError((err as Error).message);
    }
  };

  const addLink = async () => {
    if (!detail) return;
    const currentCount = detail.submission?.links.length ?? 0;

    // 서버에서도 같은 함수로 다시 검사하지만, 여기서 먼저 걸러 이유를 바로 보여줍니다.
    const rejection = checkLearningLink(linkUrl, currentCount);
    if (rejection) {
      setModalError(rejection);
      return;
    }

    setLinkSaving(true);
    setModalError('');
    setModalMsg('');
    try {
      const result = await api<SubmitResult>(`/api/learning/my/${detail.activity.id}/links`, {
        method: 'POST',
        body: JSON.stringify({ url: linkUrl, label: linkLabel || undefined }),
      });
      applyDetail(result.detail);
      claimLearningReward(result);
      setLinkUrl('');
      setLinkLabel('');
      setLinkOpen(false);
      setModalMsg(rewardMessage(result, '링크를 등록했어요.'));
    } catch (err) {
      setModalError((err as Error).message);
    } finally {
      setLinkSaving(false);
    }
  };

  const deleteLink = async (linkId: string) => {
    if (!detail) return;
    setModalError('');
    setModalMsg('');
    try {
      const result = await api<SubmitResult>(`/api/learning/my/${detail.activity.id}/links/${linkId}`, { method: 'DELETE' });
      applyDetail(result.detail);
    } catch (err) {
      setModalError((err as Error).message);
    }
  };

  const openFile = async (fileId: string) => {
    try {
      const data = await api<{ url: string }>(`/api/learning/files/${fileId}/view`);
      window.open(data.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setModalError((err as Error).message);
    }
  };

  // ── 렌더 ────────────────────────────────────────────────────────

  if (!loaded) {
    return (
      <section className="card">
        <h2 style={{ margin: '0 0 12px' }}>배움성찰</h2>
        <p className="hint">불러오는 중...</p>
      </section>
    );
  }

  return (
    <>
      {confirmDialog}
      <section className="card">
        <h2 style={{ margin: '0 0 12px' }}>배움성찰</h2>
        {error && <Notice type="error" message={error} />}

        {activities.length === 0 ? (
          <EmptyState
            title="아직 활동이 없어요"
            description="선생님이 배움 활동을 열면 여기에 책이 생겨요."
          />
        ) : (
          <>
            {/* 과목 탭 — 두 과목 이상일 때만 */}
            {subjectsInUse.length > 1 && (
              <div className="eval-subject-tabs" role="group" aria-label="과목 선택" style={{ marginBottom: 10 }}>
                {['all', ...subjectsInUse].map((key) => {
                  const isActive = subject === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={isActive}
                      className={`eval-subject-tab${isActive ? ' is-active' : ''}`}
                      onClick={() => setSubject(key)}
                    >
                      <span className="eval-subject-icon" aria-hidden="true">{key === 'all' ? '✨' : '📚'}</span>
                      <span>{key === 'all' ? '전체' : key}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* 월별 탭 — 배움성찰은 월 단위로 관리하므로 활동이 있으면 항상 보여줍니다 */}
            {monthGroups.length > 0 && (
              <div className="eval-month-tabs" role="group" aria-label="월 선택" style={{ marginBottom: 14 }}>
                {[{ key: 'all', label: '전체', icon: '✨', count: bySubject.length }].concat(
                  monthGroups.map((g) => ({ key: g.key, label: monthLabel(g.key), icon: '🗓️', count: g.rows.length }))
                ).map((tab) => {
                  const isActive = (activeGroup?.key ?? 'all') === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      aria-pressed={isActive}
                      className={`eval-month-tab${isActive ? ' is-active' : ''}`}
                      onClick={() => setMonth(tab.key)}
                    >
                      <span className="eval-month-icon" aria-hidden="true">{tab.icon}</span>
                      <span>{tab.label}</span>
                      <span className="eval-month-count">{tab.count}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
              {visible.map((activity) => {
                const accent = SUBJECT_COLOR[activity.subject] ?? DEFAULT_SUBJECT_COLOR;
                const tone = STATUS_COLOR[activity.status];
                return (
                  <BookCard
                    key={activity.id}
                    onClick={() => openDetail(activity.id)}
                    disabled={detailLoading}
                    loading={openingId === activity.id}
                    accentColor={accent}
                    eyebrow={activity.subject}
                    title={activity.title}
                    badges={
                      <span style={{
                        fontSize: 8.5, fontWeight: 800, lineHeight: 1.4,
                        borderRadius: 5, padding: '1.5px 5px',
                        background: tone.bg, color: tone.text, border: `1px solid ${tone.border}`,
                        boxShadow: '0 1px 3px rgba(20,18,40,0.25)',
                      }}>
                        {STUDENT_STATUS_LABEL[activity.status]}
                      </span>
                    }
                    caption={
                      <>
                        {activity.unit}
                        <br />
                        {formatShort(activity.created_at)}
                      </>
                    }
                  />
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* 책 상세 — 결과물 올리기 + 성찰 쓰기 + 선생님 피드백 */}
      {detail && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="learning-reflection-title"
          className="learning-reflection-backdrop"
          onClick={(e) => { if (e.target === e.currentTarget) setDetail(null); }}
        >
          <div className="learning-reflection-modal">

            <div className="learning-reflection-header">
              <div className="row space-between learning-reflection-header-row">
                <div className="learning-reflection-heading">
                  <span className="learning-reflection-kicker">나의 배움 기록</span>
                  <p className="learning-reflection-meta">
                    {detail.activity.subject} · {detail.activity.unit}
                  </p>
                  <h3 id="learning-reflection-title">{detail.activity.title}</h3>
                  <p className="learning-reflection-date">
                    올라온 날 {formatDay(detail.activity.created_at)}
                    {detail.submission?.submitted_at && ` · 낸 날 ${formatDay(detail.submission.submitted_at)}`}
                  </p>
                </div>
                <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                  {(!locked || !answerLocked) && (
                    <button
                      type="button"
                      className={editing ? 'outline' : 'ghost'}
                      style={{ width: 'auto', flexShrink: 0 }}
                      aria-pressed={editing}
                      onClick={() => {
                        if (editing) {
                          // 저장하지 않은 자기점검은 마지막으로 저장한 내용으로 되돌린다.
                          setAnswers(Object.fromEntries(detail.questions.map((q) => [q.id, q.answer])));
                          setLinkOpen(false);
                        }
                        setEditing((v) => !v);
                      }}
                    >
                      {editing ? '📖 읽기' : '✏️ 수정하기'}
                    </button>
                  )}
                  <button type="button" className="outline" style={{ width: 'auto', flexShrink: 0 }} onClick={() => setDetail(null)}>닫기</button>
                </div>
              </div>
            </div>

            <div className="learning-reflection-body">
              {modalError && <Notice type="error" message={modalError} />}
              {modalMsg && <Notice type="success" message={modalMsg} />}

              {(locked || answerLocked) && (
                <p style={{
                  margin: 0, padding: '10px 12px', borderRadius: 10,
                  background: '#ecfdf5', border: '1px solid #6ee7b7', color: '#047857',
                  fontSize: 13, lineHeight: 1.6,
                }}>
                  {locked
                    ? '선생님이 활동을 마쳐서 이제 고칠 수 없어요. 피드백을 읽어보세요.'
                    : detail.submission?.feedback_text || detail.status === 'reviewed'
                      ? '선생님 피드백이 도착했어요. 자기점검은 이제 바꿀 수 없지만, 결과물은 선생님이 활동을 마치기 전까지 더 올릴 수 있어요.'
                      : '선생님이 평가하고 있어요. 자기점검은 이제 바꿀 수 없지만, 결과물은 선생님이 활동을 마치기 전까지 더 올릴 수 있어요.'}
                </p>
              )}

              {/* 내 결과물 */}
              <section className="learning-reflection-section" aria-labelledby="learning-material-title">
                <div className="row space-between" style={{ marginBottom: 8, gap: 6 }}>
                  <div className="learning-reflection-section-title">
                    <span aria-hidden="true">1</span>
                    <div><h4 id="learning-material-title">나의 결과물</h4><p>활동한 사진·PDF나 링크를 올려요.</p></div>
                  </div>
                  {canEditMaterial && (
                    <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="ghost"
                        style={{ width: 'auto', fontSize: 12, padding: '5px 11px' }}
                        onClick={() => fileInputRef.current?.click()}
                        disabled={uploading || (detail.submission?.files.length ?? 0) >= MAX_FILES_PER_SUBMISSION}
                      >
                        {uploading ? '올리는 중...' : '사진·PDF'}
                      </button>
                      <button
                        type="button"
                        className="outline"
                        style={{ width: 'auto', fontSize: 12, padding: '5px 11px' }}
                        onClick={() => setLinkOpen((open) => !open)}
                        disabled={(detail.submission?.links.length ?? 0) >= MAX_LINKS_PER_SUBMISSION}
                      >
                        🔗 링크
                      </button>
                    </div>
                  )}
                </div>

                <p className="hint" style={{ margin: '0 0 8px' }}>
                  사진·PDF {detail.submission?.files.length ?? 0}/{MAX_FILES_PER_SUBMISSION} ·
                  링크 {detail.submission?.links.length ?? 0}/{MAX_LINKS_PER_SUBMISSION}
                </p>

                {/* 링크 등록 칸 — 버튼을 눌렀을 때만 열립니다 */}
                {linkOpen && canEditMaterial && (
                  <div style={{
                    marginBottom: 10, padding: '10px 12px', borderRadius: 12,
                    border: '1px solid #ddd6fe', background: '#faf9ff',
                    display: 'flex', flexDirection: 'column', gap: 6,
                  }}>
                    <input
                      value={linkUrl}
                      onChange={(e) => setLinkUrl(e.target.value)}
                      placeholder="https:// 로 시작하는 주소를 붙여넣어요"
                      maxLength={2000}
                    />
                    <input
                      value={linkLabel}
                      onChange={(e) => setLinkLabel(e.target.value)}
                      placeholder="이름 (안 써도 돼요)"
                      maxLength={60}
                    />
                    <div className="row" style={{ gap: 6 }}>
                      <button
                        type="button"
                        className="ghost"
                        style={{ width: 'auto' }}
                        onClick={addLink}
                        disabled={linkSaving || linkUrl.trim().length === 0}
                      >
                        {linkSaving ? '등록 중...' : '링크 등록'}
                      </button>
                      <button
                        type="button"
                        className="outline"
                        style={{ width: 'auto' }}
                        onClick={() => { setLinkOpen(false); setLinkUrl(''); setLinkLabel(''); }}
                      >
                        취소
                      </button>
                    </div>
                  </div>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) uploadFile(file);
                  }}
                />
                {(detail.submission?.files.length ?? 0) === 0 && (detail.submission?.links.length ?? 0) === 0 ? (
                  boardCount === 0 && (
                    <p className="hint" style={{ margin: 0 }}>
                      {editing ? '아직 올린 결과물이 없어요.' : '아직 올린 결과물이 없어요. ✏️ 수정하기를 눌러 올려 보세요.'}
                    </p>
                  )
                ) : (
                  /* 사진은 썸네일로 미리 보여주고, PDF는 아이콘 타일로 대신합니다 */
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))', gap: 8 }}>
                    {detail.submission!.files.map((file) => {
                      const isImage = isPreviewableImage(file.mime_type) && file.url;
                      return (
                        <div key={file.id} style={{
                          position: 'relative', borderRadius: 10, overflow: 'hidden',
                          border: '1px solid #e2e8f0', background: '#f8fafc',
                        }}>
                          <button
                            type="button"
                            onClick={() => openFile(file.id)}
                            title={file.file_name}
                            style={{
                              width: '100%', padding: 0, border: 'none', background: 'none',
                              cursor: 'pointer', display: 'block',
                            }}
                          >
                            {isImage ? (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={file.url!}
                                alt={file.file_name}
                                style={{ display: 'block', width: '100%', height: 88, objectFit: 'cover' }}
                              />
                            ) : (
                              <span style={{
                                display: 'grid', placeItems: 'center', height: 88,
                                fontSize: 28, background: '#eef2ff',
                              }}>📄</span>
                            )}
                            <span style={{
                              display: 'block', padding: '5px 7px', fontSize: 11, color: '#475569',
                              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left',
                            }}>
                              {file.file_name}
                            </span>
                          </button>
                          {canEditMaterial && (
                            <button
                              type="button"
                              onClick={() => deleteFile(file.id)}
                              aria-label={`${file.file_name} 삭제`}
                              style={{
                                position: 'absolute', top: 4, right: 4, width: 22, height: 22,
                                padding: 0, borderRadius: 999, border: 'none',
                                background: 'rgba(15,23,42,0.62)', color: '#fff',
                                fontSize: 12, lineHeight: 1, cursor: 'pointer',
                              }}
                            >
                              ×
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {(detail.submission?.links.length ?? 0) > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 8 }}>
                    {detail.submission!.links.map((link) => (
                      <div key={link.id} className="row space-between" style={{
                        padding: '8px 10px', borderRadius: 10,
                        border: '1px solid #e2e8f0', background: '#f8fafc', gap: 6,
                      }}>
                        <a
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={link.url}
                          style={{
                            flex: 1, color: '#4f46e5', fontSize: 13, fontWeight: 600,
                            textDecoration: 'none',
                            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                          }}
                        >
                          🔗 {link.label || link.url}
                        </a>
                        {canEditMaterial && (
                          <button
                            type="button"
                            className="outline"
                            style={{ width: 'auto', flexShrink: 0, fontSize: 12, padding: '4px 10px' }}
                            onClick={() => deleteLink(link.id)}
                          >
                            삭제
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* 별빛보드 작업장 근거 — 읽기 화면에서는 붙인 것만, 수정 화면에서는 고르고 뗄 수 있어요 */}
                {(canEditMaterial || boardCount > 0) && (
                  <StarboardEvidence
                    kind="student"
                    boards={detail.submission?.boards ?? []}
                    canEdit={canEditMaterial}
                    loadOptions={() => api(`/api/learning/my/${detail.activity.id}/boards`)}
                    onAdd={async (boardId) => {
                      const result = await api<SubmitResult>(`/api/learning/my/${detail.activity.id}/boards`, {
                        method: 'POST',
                        body: JSON.stringify({ boardId }),
                      });
                      applyDetail(result.detail);
                      claimLearningReward(result);
                      setModalMsg(rewardMessage(result, '작업장을 붙였어요.'));
                    }}
                    onRemove={async (linkId) => {
                      const result = await api<SubmitResult>(`/api/learning/my/${detail.activity.id}/boards/${linkId}`, { method: 'DELETE' });
                      applyDetail(result.detail);
                    }}
                    loadViews={(linkId) => api(`/api/learning/my/${detail.activity.id}/boards/${linkId}`)}
                  />
                )}
              </section>

              {/* 선생님 질문마다 바로 아래에 내 답을 붙여, 무엇에 답하는지 헷갈리지 않게 합니다 */}
              <section className="learning-reflection-section learning-reflection-answers" aria-labelledby="learning-answer-title">
                <div className="learning-reflection-section-title">
                  <span aria-hidden="true">2</span>
                  <div><h4 id="learning-answer-title">자기점검</h4><p>선생님 질문을 읽고 내 생각을 남겨요.</p></div>
                </div>
                {detail.questions.map((question, index) => (
                  <div key={question.id} className="learning-reflection-question">
                    <div className="learning-reflection-question-prompt">
                      <p style={{ margin: '0 0 3px', fontSize: 11, fontWeight: 800, color: '#7c6bd6', letterSpacing: '0.02em' }}>
                        선생님 질문 {detail.questions.length > 1 ? index + 1 : ''}
                      </p>
                      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: '#312e81', fontWeight: 600 }}>
                        {question.question}
                      </p>
                      {/* 평가요소 질문 — 어떤 모습이 잘함·보통·노력요함인지 먼저 보여줍니다 */}
                      {isCriterionQuestion(question) && (
                        <CriterionGuide
                          levels={{ high: question.level_high, mid: question.level_mid, low: question.level_low }}
                          labels={GRADE_LABEL}
                        />
                      )}
                    </div>
                    <div className="learning-reflection-response">
                      <p style={{ margin: '0 0 6px', fontWeight: 700, fontSize: 13, color: '#374151' }}>자기점검</p>
                      {!canEditAnswer ? (
                        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.7, color: '#1f2937', whiteSpace: 'pre-wrap' }}>
                          {(answers[question.id] ?? '').trim() || '쓴 내용이 없어요.'}
                        </p>
                      ) : (
                        <>
                          <textarea
                            value={answers[question.id] ?? ''}
                            onChange={(e) => setAnswers((prev) => ({
                              ...prev,
                              [question.id]: e.target.value.slice(0, MAX_ANSWER_LENGTH),
                            }))}
                            rows={4}
                            placeholder="생각한 것을 자유롭게 써보세요."
                            style={{ width: '100%' }}
                          />
                          <span className="hint" style={{ display: 'block', marginTop: 4 }}>
                            {(answers[question.id] ?? '').length}/{MAX_ANSWER_LENGTH}자
                          </span>
                        </>
                      )}

                    </div>
                  </div>
                ))}

                {canEditAnswer && detail.questions.length > 0 && (
                  <div className="learning-reflection-submit">
                    <button
                      type="button"
                      className="ghost"
                      style={{ width: 'auto' }}
                      onClick={saveAnswer}
                      disabled={saving}
                    >
                      {saving ? '저장 중...' : '성찰 저장하기'}
                    </button>
                    <p className="hint" style={{ margin: '6px 0 0' }}>
                      질문에 모두 답하면 제출이 끝나요. 결과물은 있으면 함께 올려요.
                    </p>
                    {missingItems.length > 0 && (
                      <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12, lineHeight: 1.7, color: '#b45309' }}>
                        {missingItems.map((item) => <li key={item}>{item}</li>)}
                      </ul>
                    )}
                  </div>
                )}
              </section>

              {/* 선생님 평가와 피드백 — 자기점검과 분리해 한곳에 모아 보여줍니다 */}
              <section className="learning-reflection-feedback">
                <div className="learning-reflection-section-title">
                  <span aria-hidden="true">3</span>
                  <div><h4>선생님 평가와 피드백</h4><p>선생님이 남긴 등급과 도움말을 확인해요.</p></div>
                </div>
                {detail.questions.some((question) => question.teacherGrade !== undefined) && (
                  <div className="learning-reflection-teacher-grades">
                    {detail.questions.filter((question) => question.teacherGrade !== undefined).map((question, index) => (
                      <div key={question.id} className="learning-reflection-teacher-grade">
                        <div>
                          <small>평가요소 {index + 1}</small>
                          <strong>{question.question}</strong>
                        </div>
                        <GradeChip grade={question.teacherGrade ?? null} labels={GRADE_LABEL} />
                        {question.teacherComment && <p>{question.teacherComment}</p>}
                      </div>
                    ))}
                  </div>
                )}
                {detail.submission?.feedback_text ? (
                  <div className="learning-reflection-overall-feedback">
                    <strong>종합 피드백</strong>
                    <p>{detail.submission.feedback_text}</p>
                  </div>
                ) : (
                  !detail.questions.some((question) => question.teacherGrade !== undefined) && (
                    <p className="hint" style={{ margin: '12px 0 0' }}>선생님 평가와 피드백을 기다리고 있어요.</p>
                  )
                )}
              </section>

              {detail.submission?.submitted_by === 'teacher' && (
                <p className="hint" style={{ margin: 0 }}>선생님이 결과물을 대신 올려주셨어요.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
