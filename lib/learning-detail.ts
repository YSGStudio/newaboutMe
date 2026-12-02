/**
 * 학생 배움성찰 상세 — 활동 정보 + 내 질문·답 + 내 제출물(파일·링크) + 선생님 피드백.
 *
 * GET /api/learning/my/[activityId] 와, 답·파일·링크를 바꾸는 라우트들이 같은 모양을 돌려준다.
 * 바꾼 직후 화면이 상세를 다시 GET 하면 요청이 한 번 더 왕복하므로, 저장 응답에 바로 실어 보낸다.
 *
 * 권한 확인(requireStudentActivity)을 이미 통과한 student·activity만 받는다.
 */
import { supabaseAdmin } from '@/lib/supabase/admin';
import { lockedByArchive, SUBMISSION_COLUMNS, type LearningActivityRow, type LearningSubmissionRow } from '@/lib/learning-access';
import { getLearningStatus, isCriterionQuestion, QUESTION_COLUMNS, type LearningQuestionRow } from '@/lib/learning';
import { signPaths } from '@/lib/learning-storage';
import { loadSubmissionBoards, type SubmissionBoard } from '@/lib/learning-boards';

export async function loadStudentLearningDetail(studentId: string, activity: LearningActivityRow) {
  // 질문과 제출물은 서로 기다릴 이유가 없어 함께 읽는다.
  const [{ data: questions }, { data: submission }] = await Promise.all([
    supabaseAdmin
      .from('learning_activity_questions')
      .select(QUESTION_COLUMNS)
      .eq('activity_id', activity.id)
      .order('sort_order', { ascending: true }),
    supabaseAdmin
      .from('learning_submissions')
      .select(SUBMISSION_COLUMNS)
      .eq('activity_id', activity.id)
      .eq('student_id', studentId)
      .maybeSingle<LearningSubmissionRow>(),
  ]);

  // 파일마다 따로 서명 URL을 요청하지 않도록, 소유권 확인이 끝난 여기서 한 번에 붙여 보낸다.
  let files: { id: string; file_name: string; mime_type: string; sort_order: number; url: string | null }[] = [];
  let links: { id: string; url: string; label: string | null; sort_order: number }[] = [];
  let boards: SubmissionBoard[] = [];
  let answers: { question_id: string; answer: string }[] = [];
  let grades: { question_id: string; teacher_grade: string | null; teacher_comment: string | null }[] = [];

  if (submission) {
    const [filesRes, linksRes, answersRes, gradesRes, boardMap] = await Promise.all([
      supabaseAdmin
        .from('learning_submission_files')
        .select('id,file_name,mime_type,sort_order,storage_path')
        .eq('submission_id', submission.id)
        .order('sort_order', { ascending: true }),
      supabaseAdmin
        .from('learning_submission_links')
        .select('id,url,label,sort_order')
        .eq('submission_id', submission.id)
        .order('sort_order', { ascending: true }),
      supabaseAdmin
        .from('learning_submission_answers')
        .select('question_id,answer')
        .eq('submission_id', submission.id),
      supabaseAdmin
        .from('learning_submission_grades')
        .select('question_id,teacher_grade,teacher_comment')
        .eq('submission_id', submission.id),
      loadSubmissionBoards([submission.id]).catch(() => new Map<string, SubmissionBoard[]>()),
    ]);

    const rows = filesRes.data ?? [];
    const signed = await signPaths(rows.map((row) => row.storage_path));
    files = rows.map(({ storage_path, ...row }) => ({ ...row, url: signed.get(storage_path) ?? null }));
    links = linksRes.data ?? [];
    boards = boardMap.get(submission.id) ?? [];
    answers = answersRes.data ?? [];
    grades = gradesRes.data ?? [];
  }

  const questionRows = (questions ?? []) as LearningQuestionRow[];
  const answerMap = new Map(answers.map((a) => [a.question_id, a.answer]));
  const gradeMap = new Map(grades.map((g) => [g.question_id, g]));
  const criterionIds = questionRows.filter(isCriterionQuestion).map((q) => q.id);
  const status = getLearningStatus(submission, {
    criteriaCount: criterionIds.length,
    gradedCount: criterionIds.filter((id) => gradeMap.get(id)?.teacher_grade).length,
  });

  return {
    activity,
    // 질문마다 내 답을 붙여 내려보낸다 — 화면에서 질문과 답을 짝지어 그리기 위해서다.
    questions: questionRows.map((q) => {
      const grade = gradeMap.get(q.id);
      return {
        ...q,
        answer: answerMap.get(q.id) ?? '',
        // 교사가 저장한 등급과 요소별 피드백은 평가가 일부만 진행됐어도 학생에게 보여준다.
        ...(isCriterionQuestion(q) && (grade?.teacher_grade || grade?.teacher_comment)
          ? { teacherGrade: grade?.teacher_grade ?? null, teacherComment: grade?.teacher_comment ?? null }
          : {}),
      };
    }),
    submission: submission ? { ...submission, files, links, boards } : null,
    status,
    // 결과물(파일·링크·작업장) 잠금 — 교사가 활동을 "완료"한 뒤에만 잠근다(lockedByArchive와 같은 조건).
    locked: lockedByArchive(activity),
    // 자기점검 잠금 — 서술 피드백이나 교사 등급이 하나라도 있거나 활동을 완료하면 잠근다
    // (lockedByFeedback·lockedByArchive와 같은 조건). 등급 값은 숨겨도 잠겼다는 사실은 알려야 화면이 입력칸을 감출 수 있다.
    answerLocked:
      lockedByArchive(activity) || Boolean(submission?.feedback_text) || grades.some((g) => g.teacher_grade),
  };
}

export type StudentLearningDetail = Awaited<ReturnType<typeof loadStudentLearningDetail>>;
