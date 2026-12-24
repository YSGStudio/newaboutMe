import { NextResponse } from 'next/server';
import { serverError } from '@/lib/api-error';
import { requireTeacher, requireTeacherStudent } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { canSeeEvalFeedback } from '@/lib/features';
import { getSeoulDayRange } from '@/lib/date';
import { isGrade } from '@/lib/learning';
import { SIGNED_URL_TTL, signPaths } from '@/lib/learning-storage';
import {
  isBookletRange, LIFE_SUBJECT, linkHost, maskNames,
  type BookletActivity, type BookletData, type BookletFeed,
} from '@/lib/booklet';

// 학부모용 성장 기록집 자료 — 학생 한 명의 1학기 포트폴리오·배움성찰·마음피드·받은 별빛메일 (담임 전용).
//
// 1학기 포트폴리오(평가피드백)는 관리자 계정에만 열려 있으므로(lib/features.ts) 그 밖의 교사에게는 조회하지 않는다.
// 편지는 본문에서 다른 아이의 이름을 가리고, 결과물 링크는 사이트 이름만 내려준다.

type Params = { params: { id: string } };

const EVAL_BUCKET = 'eval-images';

type Range = { startIso: string; endIso: string };
const bySortOrder = <T extends { sort_order: number }>(rows: T[] | null) =>
  [...(rows ?? [])].sort((a, b) => a.sort_order - b.sort_order);
const filled = (values: (string | null | undefined)[]) =>
  values.map((value) => value?.trim() ?? '').filter(Boolean);

type SubmissionRow = {
  id: string;
  submitted_at: string | null;
  created_at: string;
  feedback_text: string | null;
  learning_activities: {
    subject: string;
    unit: string;
    title: string;
    learning_activity_questions: { id: string; question: string; sort_order: number; criterion_title: string | null }[];
  } | null;
  learning_submission_answers: { question_id: string; answer: string | null }[];
  learning_submission_grades: { question_id: string; teacher_grade: string | null; teacher_comment: string | null }[];
  learning_submission_files: { id: string; storage_path: string; mime_type: string; sort_order: number }[];
  learning_submission_links: { url: string; sort_order: number }[];
  learning_submission_boards: { id: string }[];
};

async function loadLearning(studentId: string, range: Range): Promise<BookletActivity[]> {
  const { data, error } = await supabaseAdmin
    .from('learning_submissions')
    .select(`id,submitted_at,created_at,feedback_text,
      learning_activities(subject,unit,title,learning_activity_questions(id,question,sort_order,criterion_title)),
      learning_submission_answers(question_id,answer),
      learning_submission_grades(question_id,teacher_grade,teacher_comment),
      learning_submission_files(id,storage_path,mime_type,sort_order),
      learning_submission_links(url,sort_order),
      learning_submission_boards(id)`)
    .eq('student_id', studentId)
    .eq('status', 'submitted')
    .gte('submitted_at', range.startIso)
    .lte('submitted_at', range.endIso)
    .order('submitted_at')
    .returns<SubmissionRow[]>();
  if (error) throw error;

  const rows = data ?? [];
  const signed = await signPaths(rows.flatMap((row) => row.learning_submission_files.map((file) => file.storage_path)));

  return rows.flatMap((row) => {
    const activity = row.learning_activities;
    if (!activity) return [];
    const questions = bySortOrder(activity.learning_activity_questions);
    const answers = new Map(row.learning_submission_answers.map((a) => [a.question_id, a.answer?.trim() ?? '']));
    const grades = new Map(row.learning_submission_grades.map((g) => [g.question_id, g]));
    return [{
      id: row.id,
      subject: activity.subject,
      title: activity.title,
      unit: activity.unit || null,
      date: row.submitted_at ?? row.created_at,
      criteria: questions.filter((q) => q.criterion_title).map((q) => {
        const grade = grades.get(q.id)?.teacher_grade;
        return { title: q.criterion_title!, grade: isGrade(grade) ? grade : null };
      }),
      answers: questions
        .map((q) => ({ question: q.question, answer: answers.get(q.id) ?? '' }))
        .filter((qa) => qa.answer),
      feedback: filled([row.feedback_text, ...questions.map((q) => grades.get(q.id)?.teacher_comment)]),
      parentComment: null,
      linkHosts: [
        ...bySortOrder(row.learning_submission_links).map((link) => linkHost(link.url)),
        ...(row.learning_submission_boards.length > 0 ? ['별빛보드'] : []),
      ],
      files: bySortOrder(row.learning_submission_files).map((file) => ({
        id: file.id,
        isPdf: file.mime_type === 'application/pdf',
        url: signed.get(file.storage_path) ?? null,
      })),
    }];
  });
}

type ReportRow = {
  id: string;
  title: string;
  created_at: string;
  eval_report_items: {
    grade: string;
    sort_order: number;
    teacher_feedback: string | null;
    rubric_title_snapshot: string | null;
    criterion_title_snapshot: string | null;
    rubric_subject_snapshot: string | null;
  }[];
  eval_report_images: { id: string; storage_path: string; sort_order: number }[];
  eval_report_links: { url: string; sort_order: number }[];
};

async function loadPortfolio(teacherId: string, studentId: string, range: Range): Promise<BookletActivity[]> {
  const { data, error } = await supabaseAdmin
    .from('eval_reports')
    .select(`id,title,created_at,
      eval_report_items(grade,sort_order,teacher_feedback,rubric_title_snapshot,criterion_title_snapshot,rubric_subject_snapshot),
      eval_report_images(id,storage_path,sort_order),
      eval_report_links(url,sort_order)`)
    .eq('student_id', studentId)
    .eq('teacher_id', teacherId)
    .gte('created_at', range.startIso)
    .lte('created_at', range.endIso)
    .order('created_at')
    .returns<ReportRow[]>();
  if (error) throw error;

  const rows = data ?? [];
  if (rows.length === 0) return [];

  const ids = rows.map((row) => row.id);
  const paths = rows.flatMap((row) => row.eval_report_images.map((image) => image.storage_path));
  const [reflections, parents, signed] = await Promise.all([
    supabaseAdmin.from('eval_reflections').select('report_id,content').in('report_id', ids),
    supabaseAdmin.from('eval_parent_comments').select('report_id,content').in('report_id', ids),
    paths.length > 0
      ? supabaseAdmin.storage.from(EVAL_BUCKET).createSignedUrls(paths, SIGNED_URL_TTL)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (reflections.error) throw reflections.error;
  if (parents.error) throw parents.error;
  // 첨부를 못 열어도 기록집은 만들 수 있다 — url이 null이면 화면에서 "못 불러옴"으로 센다.
  if (signed.error) console.error('[booklet] 서명 URL 발급 실패:', signed.error.message);

  const reflectionOf = new Map((reflections.data ?? []).map((r) => [r.report_id, r.content as string]));
  const parentOf = new Map((parents.data ?? []).map((r) => [r.report_id, r.content as string]));
  const urlOf = new Map((signed.data ?? []).map((item) => [item.path, item.signedUrl]));

  return rows.map((row) => {
    const items = bySortOrder(row.eval_report_items);
    const reflection = reflectionOf.get(row.id)?.trim();
    // 제목을 안 적으면 "2026년 3월 31일 평가"처럼 날짜가 들어간다 — 그때는 평가기준 이름을 쓴다.
    const autoTitle = /^\d{4}년 \d{1,2}월 \d{1,2}일 평가$/.test(row.title);
    return {
      id: row.id,
      subject: items.find((item) => item.rubric_subject_snapshot)?.rubric_subject_snapshot ?? LIFE_SUBJECT,
      title: (autoTitle && items[0]?.rubric_title_snapshot) || row.title,
      unit: null,
      date: row.created_at,
      criteria: items
        .filter((item) => item.criterion_title_snapshot)
        .map((item) => ({ title: item.criterion_title_snapshot!, grade: isGrade(item.grade) ? item.grade : null })),
      answers: reflection ? [{ question: '나의 성찰', answer: reflection }] : [],
      feedback: filled(items.map((item) => item.teacher_feedback)),
      parentComment: parentOf.get(row.id)?.trim() || null,
      linkHosts: bySortOrder(row.eval_report_links).map((link) => linkHost(link.url)),
      files: bySortOrder(row.eval_report_images).map((image) => ({
        id: image.id,
        isPdf: image.storage_path.toLowerCase().endsWith('.pdf'),
        url: urlOf.get(image.storage_path) || null,
      })),
    };
  });
}

async function loadFeeds(studentId: string, range: Range): Promise<BookletFeed[]> {
  const { data, error } = await supabaseAdmin
    .from('emotion_feeds')
    .select('id,emotion_type,content,created_at')
    .eq('student_id', studentId)
    .eq('is_visible', true)
    .gte('created_at', range.startIso)
    .lte('created_at', range.endIso)
    .order('created_at');
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id, emotionType: row.emotion_type, content: row.content ?? '', createdAt: row.created_at,
  }));
}

async function loadLetters(student: { id: string; name: string; class_id: string }, range: Range) {
  const [letters, classmates] = await Promise.all([
    supabaseAdmin
      .from('letters')
      .select('id,content,created_at,sender_id')
      .eq('recipient_id', student.id)
      .eq('class_id', student.class_id)
      .gte('created_at', range.startIso)
      .lte('created_at', range.endIso)
      .order('created_at'),
    supabaseAdmin.from('students').select('id,name').eq('class_id', student.class_id),
  ]);
  if (letters.error) throw letters.error;
  // 이름을 모르면 가릴 수 없으므로, 명단을 못 읽으면 편지도 내려주지 않는다.
  if (classmates.error) throw classmates.error;

  const nameOf = new Map((classmates.data ?? []).map((s) => [s.id, s.name as string]));
  const names = [...nameOf.values()];
  return (letters.data ?? []).map((row) => {
    const senderName = nameOf.get(row.sender_id) ?? '';
    return {
      id: row.id as string,
      senderName,
      content: maskNames(row.content ?? '', { recipient: student.name, sender: senderName, classmates: names }),
      createdAt: row.created_at as string,
    };
  });
}

export async function GET(req: Request, { params }: Params) {
  const auth = await requireTeacher();
  if ('error' in auth) return auth.error;

  // 학생 → 학급 → 교사로 거슬러 소유를 확인한다. 통과해야 기록을 읽는다.
  const owned = await requireTeacherStudent(auth.teacher.id, params.id);
  if ('error' in owned) return owned.error;
  const { student } = owned;

  const query = new URL(req.url).searchParams;
  const dates = { start: query.get('start'), end: query.get('end') };
  if (!isBookletRange(dates)) {
    return NextResponse.json({ error: '기간을 확인하십시오.' }, { status: 400 });
  }
  const { start, end } = dates;
  const range: Range = { startIso: getSeoulDayRange(start).startIso, endIso: getSeoulDayRange(end).endIso };

  try {
    const [cls, portfolio, learning, feeds, letters] = await Promise.all([
      supabaseAdmin.from('classes').select('class_name').eq('id', student.class_id).maybeSingle(),
      canSeeEvalFeedback(auth.teacher.role) ? loadPortfolio(auth.teacher.id, student.id, range) : [],
      loadLearning(student.id, range),
      loadFeeds(student.id, range),
      loadLetters(student, range),
    ]);
    if (cls.error) throw cls.error;

    const body: BookletData = {
      student: { id: student.id, name: student.name, studentNumber: student.student_number },
      className: cls.data?.class_name ?? '',
      range: { start, end },
      portfolio,
      learning,
      feeds,
      letters,
    };
    return NextResponse.json(body, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return serverError(error as { message?: string; code?: string });
  }
}
