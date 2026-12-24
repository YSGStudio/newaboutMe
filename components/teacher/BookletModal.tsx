'use client';

/**
 * BookletModal — 학부모용 성장 기록집 만들기 창
 * 성장분석 탭에서 학생 한 명의 1학기 포트폴리오·배움성찰·마음피드·받은 별빛메일을 모아
 * 오른쪽에 미리 보여주고, 브라우저 인쇄 창에서 PDF로 저장합니다.
 *
 * 감정 패턴은 AI가 초안을 쓰고, 교사가 고친 뒤 확인 체크를 해야 기록집에 실립니다.
 *
 * 학부모에게 나가는 문서라 마음피드와 편지는 처음에 아무것도 고르지 않은 상태로 열고,
 * 학생이나 기간을 바꾸면 고른 내용과 한마디를 모두 비웁니다(다른 아이 내용이 섞이지 않게).
 * 고른 내용·분석·한마디는 저장하지 않습니다.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import Notice from '@/components/ui/Notice';
import { useConfirm } from '@/components/ui/useConfirm';
import { api, apiPost } from '@/lib/api-client';
import { todayDate, formatDateInSeoul } from '@/lib/date';
import { EMOTION_META } from '@/types/domain';
import {
  buildBookletHtml, isRecommendedLetter, isTrivialLetter, schoolYearRange,
  type BookletActivity, type BookletData, type BookletEmotion, type BookletEmotionDraft,
} from '@/lib/booklet';
import { loadBookletImages } from './booklet-images';

type StudentItem = { id: string; name: string; student_number: number };
type Props = { students: StudentItem[]; initialStudentId: string; onClose: () => void; onAiUsageChanged?: () => void };

const NOTE_MAX = 500;
const EMOTION_FIELDS: { key: keyof BookletEmotion; label: string; max: number }[] = [
  { key: 'summary', label: '한눈에 보는 마음', max: 600 },
  { key: 'pattern', label: '반복된 감정과 변화', max: 900 },
  { key: 'homeTip', label: '가정에서 함께해 주세요', max: 600 },
];
/** 한마디를 쓰는 동안 미리보기를 글자마다 다시 그리지 않는다. */
const PREVIEW_DELAY_MS = 400;

const shortDate = (iso: string) => {
  const [, month, day] = formatDateInSeoul(new Date(iso)).split('-').map(Number);
  return `${month}/${day}`;
};

function toggled(set: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}

export default function BookletModal({ students, initialStudentId, onClose, onAiUsageChanged }: Props) {
  const [studentId, setStudentId] = useState(initialStudentId);
  const [range, setRange] = useState(() => schoolYearRange(todayDate()));
  const rangeValid = Boolean(range.start && range.end && range.start <= range.end);

  return (
    <div className="booklet-backdrop" role="dialog" aria-modal="true" aria-labelledby="booklet-title">
      <div className="card booklet-modal">
        <div className="row space-between">
          <h3 id="booklet-title" style={{ margin: 0 }}><span aria-hidden="true">📖</span> 학부모용 기록집</h3>
          <button type="button" className="outline" style={{ width: 'auto' }} onClick={onClose}>닫기</button>
        </div>
        <div className="booklet-filters">
          <div>
            <label htmlFor="booklet-student">학생</label>
            <select id="booklet-student" value={studentId} onChange={(e) => setStudentId(e.target.value)}>
              {students.map((s) => <option key={s.id} value={s.id}>{s.student_number}번 {s.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="booklet-start">시작일</label>
            <input id="booklet-start" type="date" value={range.start} max={range.end} onChange={(e) => setRange({ ...range, start: e.target.value })} />
          </div>
          <div>
            <label htmlFor="booklet-end">종료일</label>
            <input id="booklet-end" type="date" value={range.end} min={range.start} onChange={(e) => setRange({ ...range, end: e.target.value })} />
          </div>
        </div>
        {rangeValid
          // key가 바뀌면 고른 내용이 통째로 초기화된다.
          ? <BookletEditor key={`${studentId}:${range.start}:${range.end}`} studentId={studentId} start={range.start} end={range.end} onAiUsageChanged={onAiUsageChanged} />
          : <Notice type="error" message="기간을 확인하십시오." />}
      </div>
    </div>
  );
}

function BookletEditor({ studentId, start, end, onAiUsageChanged }: { studentId: string; start: string; end: string; onAiUsageChanged?: () => void }) {
  const { confirm, confirmDialog } = useConfirm();
  const [emotion, setEmotion] = useState<BookletEmotionDraft | null>(null);
  const [emotionConfirmed, setEmotionConfirmed] = useState(false);
  const [emotionLoading, setEmotionLoading] = useState(false);
  const [emotionError, setEmotionError] = useState('');
  const [data, setData] = useState<BookletData | null>(null);
  const [error, setError] = useState('');
  /** 파일 id → blob 주소(null이면 불러오기 실패) */
  const [images, setImages] = useState<ReadonlyMap<string, string | null>>(new Map());
  const [fileIds, setFileIds] = useState<ReadonlySet<string>>(new Set());
  const [feedIds, setFeedIds] = useState<ReadonlySet<string>>(new Set());
  const [letterIds, setLetterIds] = useState<ReadonlySet<string>>(new Set());
  const [showTrivial, setShowTrivial] = useState(false);
  const [showGrades, setShowGrades] = useState(false);
  const [teacherNote, setTeacherNote] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const urls: string[] = [];
    (async () => {
      try {
        const loaded = await api<BookletData>(`/api/students/${studentId}/booklet?start=${start}&end=${end}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setData(loaded);
        // 1학기 첨부에는 점수·평균이 나오는 화면이 섞여 있어 직접 골라야 실린다.
        setFileIds(new Set(loaded.learning.flatMap((item) => item.files.map((file) => file.id))));
        const files = [...loaded.learning, ...loaded.portfolio].flatMap((item) => item.files);
        await loadBookletImages(files, controller.signal, (id, url) => {
          if (url) urls.push(url);
          setImages((prev) => new Map(prev).set(id, url));
        });
      } catch (err) {
        if (!controller.signal.aborted) setError((err as Error).message);
      }
    })();
    return () => {
      controller.abort();
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [studentId, start, end]);

  const fileCount = data ? [...data.learning, ...data.portfolio].reduce((sum, item) => sum + item.files.length, 0) : 0;
  const imagesReady = images.size >= fileCount;
  const failedCount = [...images.values()].filter((url) => url === null).length;

  const html = useMemo(() => {
    if (!data || !imagesReady) return '';
    const picked = new Map([...images].filter((entry): entry is [string, string] => entry[1] !== null && fileIds.has(entry[0])));
    return buildBookletHtml(data, { teacherNote, emotion: emotionConfirmed ? emotion : null, showGrades, feedIds, letterIds, images: picked });
  }, [data, imagesReady, images, fileIds, teacherNote, emotion, emotionConfirmed, showGrades, feedIds, letterIds]);

  const [preview, setPreview] = useState('');
  useEffect(() => {
    if (!preview) { setPreview(html); return; }
    const timer = window.setTimeout(() => setPreview(html), PREVIEW_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [html, preview]);

  const frameRef = useRef<HTMLIFrameElement>(null);
  const scrollTop = useRef(0);
  const [loadedHtml, setLoadedHtml] = useState('');
  // 고친 내용이 미리보기에 다 그려진 뒤에만 저장할 수 있다.
  const canPrint = Boolean(html) && html === preview && preview === loadedHtml;

  const onFrameLoad = () => {
    const frameWindow = frameRef.current?.contentWindow;
    if (!frameWindow) return;
    frameWindow.scrollTo(0, scrollTop.current);
    frameWindow.addEventListener('scroll', () => { scrollTop.current = frameWindow.scrollY; });
    setLoadedHtml(preview);
  };

  const print = () => {
    const frameWindow = frameRef.current?.contentWindow;
    if (!frameWindow || !data) return;
    // 브라우저에 따라 저장 파일 이름을 바깥 문서 제목에서 가져오므로 잠시 바꾼다.
    const title = document.title;
    document.title = `${data.student.name} 성장 기록집`;
    const restore = () => { document.title = title; };
    frameWindow.addEventListener('afterprint', restore, { once: true });
    window.setTimeout(restore, 60_000);
    frameWindow.focus();
    frameWindow.print();
  };

  const analyzeEmotion = async () => {
    const message = `마음피드에서 이름을 가린 뒤 AI로 분석합니다. AI 분석 사용횟수를 1회 차감합니다.${emotion ? '\n지금 분석과 고친 내용은 새 분석으로 바뀝니다.' : ''}`;
    if (!(await confirm(message))) return;
    setEmotionLoading(true);
    setEmotionError('');
    try {
      const draft = await apiPost<BookletEmotionDraft>(`/api/ai/booklet-emotion/${studentId}`, { start, end });
      setEmotion(draft);
      setEmotionConfirmed(false);
      onAiUsageChanged?.();
    } catch (err) {
      setEmotionError((err as Error).message);
    } finally {
      setEmotionLoading(false);
    }
  };

  if (error) return <Notice type="error" message={error} />;
  if (!data) return <p className="hint" role="status">기록을 불러오는 중입니다...</p>;

  const visibleLetters = data.letters.filter((letter) => showTrivial || letterIds.has(letter.id) || !isTrivialLetter(letter.content));
  const trivialCount = data.letters.filter((letter) => isTrivialLetter(letter.content)).length;
  const recommended = data.letters.filter((letter) => isRecommendedLetter(letter.content));

  const fileGroup = (title: string, items: BookletActivity[]) => {
    const withFiles = items.filter((item) => item.files.length > 0);
    if (withFiles.length === 0) return null;
    return (
      <>
        <p className="booklet-subhead">{title}</p>
        <div className="booklet-files">
          {withFiles.flatMap((item) => item.files.map((file, index) => {
            const url = images.get(file.id);
            const name = `${item.title}${item.files.length > 1 ? ` (${index + 1})` : ''}`;
            return (
              <label key={file.id} className={`booklet-file ${fileIds.has(file.id) && url ? 'is-selected' : ''}`} title={name}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {url ? <img src={url} alt="" /> : <span className="booklet-file-empty">{url === null ? '불러오기 실패' : '불러오는 중'}</span>}
                <span className="booklet-file-name">
                  <input type="checkbox" checked={fileIds.has(file.id) && url !== null} disabled={url === null} onChange={() => setFileIds((prev) => toggled(prev, file.id))} />
                  <span>{name}</span>
                </span>
              </label>
            );
          }))}
        </div>
      </>
    );
  };

  return (
    <div className="booklet-body">
      {confirmDialog}
      <div className="booklet-options">
        <section>
          <label htmlFor="booklet-note">선생님 한마디</label>
          <textarea id="booklet-note" value={teacherNote} maxLength={NOTE_MAX} onChange={(e) => setTeacherNote(e.target.value)} placeholder="비워 두면 기록집에 나오지 않습니다." />
          <p className="hint" style={{ margin: 0 }}>{teacherNote.length}/{NOTE_MAX} · 창을 닫거나 학생·기간을 바꾸면 지워집니다.</p>
        </section>

        <section>
          <h4>감정 패턴 분석 (AI)</h4>
          <p className="hint" style={{ margin: '0 0 6px' }}>초안을 읽고 고친 뒤 아래 확인에 체크해야 기록집에 실립니다.</p>
          <button type="button" className="ghost booklet-small" onClick={analyzeEmotion} disabled={emotionLoading || data.feeds.length === 0}>
            {emotionLoading ? '분석 중...' : emotion ? '다시 분석하기' : <><span aria-hidden="true">✨</span> 분석하기</>}
          </button>
          <Notice type="error" message={emotionError} />
          {emotion && (
            <div className="booklet-emotion">
              {emotion.teacherNotice && (
                <div className="notice error">
                  <b>교사 확인 사항 (기록집에 실리지 않음)</b><br />{emotion.teacherNotice}
                </div>
              )}
              {EMOTION_FIELDS.map(({ key, label, max }) => (
                <div key={key}>
                  <label htmlFor={`booklet-emotion-${key}`}>{label}</label>
                  <textarea id={`booklet-emotion-${key}`} rows={5} value={emotion[key]} maxLength={max} disabled={emotionLoading} onChange={(e) => setEmotion({ ...emotion, [key]: e.target.value })} />
                </div>
              ))}
              <label className="booklet-check">
                <input type="checkbox" checked={emotionConfirmed} disabled={emotionLoading} onChange={(e) => setEmotionConfirmed(e.target.checked)} />
                <span><b>내용을 확인했습니다 — 기록집에 싣기</b></span>
              </label>
            </div>
          )}
        </section>

        <label className="booklet-check">
          <input type="checkbox" checked={showGrades} onChange={(e) => setShowGrades(e.target.checked)} />
          <span>성취수준(잘함·보통·노력요함) 포함</span>
        </label>

        {fileCount > 0 && (
          <section>
            <h4>결과물 사진</h4>
            <p className="hint" style={{ margin: 0 }}>다른 학생의 이름이나 얼굴이 보이는 사진은 선택을 해제하십시오. PDF는 첫 쪽만 실립니다.</p>
            {fileGroup('배움성찰', data.learning)}
            {fileGroup('1학기 포트폴리오 — 점수·평균이 보이는지 확인 후 선택', data.portfolio)}
            {failedCount > 0 && <Notice type="error" message={`결과물 ${failedCount}개를 불러오지 못해 기록집에서 빠집니다.`} />}
          </section>
        )}

        <section>
          <h4>마음피드 원문 <span className="badge">{feedIds.size}/{data.feeds.length}</span></h4>
          <p className="hint" style={{ margin: 0 }}>감정 통계는 자동으로 실립니다. 아이의 글까지 실으려면 선택하십시오.</p>
          {data.feeds.length > 0 && (
            <details>
            <summary className="booklet-subhead">글 목록 펼치기</summary>
            <ul className="booklet-list">
              {data.feeds.map((feed) => (
                <li key={feed.id}>
                  <label className="booklet-check">
                    <input type="checkbox" checked={feedIds.has(feed.id)} onChange={() => setFeedIds((prev) => toggled(prev, feed.id))} />
                    <span><small>{shortDate(feed.createdAt)} · {EMOTION_META[feed.emotionType].label}</small> {feed.content}</span>
                  </label>
                </li>
              ))}
            </ul>
            </details>
          )}
        </section>

        <section>
          <h4>받은 별빛메일 <span className="badge">{letterIds.size}/{data.letters.length}</span></h4>
          <p className="hint" style={{ margin: 0 }}>보낸 학생은 &ldquo;같은 반 친구&rdquo;로 표시하고, 본문의 다른 학생 이름은 ○○으로 가립니다. 별명은 가려지지 않으니 확인하십시오.</p>
          {data.letters.length > 0 && (
            <>
              <div className="row" style={{ flexWrap: 'wrap', margin: '6px 0' }}>
                <button type="button" className="ghost booklet-small" disabled={recommended.length === 0} onClick={() => setLetterIds((prev) => new Set([...prev, ...recommended.map((letter) => letter.id)]))}>
                  추천 {recommended.length}통 선택
                </button>
                <button type="button" className="outline booklet-small" disabled={letterIds.size === 0} onClick={() => setLetterIds(new Set())}>선택 해제</button>
                {trivialCount > 0 && (
                  <button type="button" className="outline booklet-small" aria-pressed={showTrivial} onClick={() => setShowTrivial((prev) => !prev)}>
                    짧은 답장 {trivialCount}통 {showTrivial ? '숨기기' : '보기'}
                  </button>
                )}
              </div>
              <ul className="booklet-list">
                {visibleLetters.map((letter) => (
                  <li key={letter.id}>
                    <label className="booklet-check">
                      <input type="checkbox" checked={letterIds.has(letter.id)} onChange={() => setLetterIds((prev) => toggled(prev, letter.id))} />
                      <span>
                        <small>{shortDate(letter.createdAt)} · {letter.senderName || '알 수 없음'}{isRecommendedLetter(letter.content) ? ' · 추천' : ''}</small> {letter.content}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      <div className="booklet-preview">
        <div className="row space-between">
          <p className="hint" role="status" style={{ margin: 0 }}>
            {imagesReady ? '미리보기 — 전달 전에 끝까지 확인하십시오.' : `결과물을 불러오는 중입니다... (${images.size}/${fileCount})`}
          </p>
          <button type="button" style={{ width: 'auto', flexShrink: 0 }} onClick={print} disabled={!canPrint}>PDF로 저장</button>
        </div>
        {/* 스크립트는 막고(allow-scripts 없음) 인쇄 창만 허용한다. */}
        <iframe ref={frameRef} title="기록집 미리보기" sandbox="allow-same-origin allow-modals" srcDoc={preview} onLoad={onFrameLoad} />
      </div>
    </div>
  );
}
