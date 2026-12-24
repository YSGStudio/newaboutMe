import { NextResponse } from 'next/server';
import { serverError } from '@/lib/api-error';
import { supabaseAdmin } from '@/lib/supabase/admin';
import {
  requireStudentActivity,
  getOrCreateSubmission,
  lockedByArchive,
  recalcSubmissionStatus,
  ARCHIVE_LOCKED_MESSAGE,
} from '@/lib/learning-access';
import { notifyClass } from '@/lib/class-signal';
import { loadStudentLearningDetail } from '@/lib/learning-detail';
import { checkLearningLink } from '@/lib/learning';
import { learningLinkSchema } from '@/lib/validators';

// 학생 결과물 링크 등록
// 파일과 마찬가지로 "결과물 1개"로 센다. 질문이 없는 활동은 링크 하나만으로도 제출이 완료된다.

type Params = { params: { activityId: string } };

export async function POST(req: Request, { params }: Params) {
  const access = await requireStudentActivity(params.activityId);
  if ('error' in access) return access.error;

  // 교사가 활동을 완료(보관)하면 결과물을 더 바꿀 수 없다. 피드백·등급이 달려도 완료 전까지는 열려 있다.
  if (lockedByArchive(access.activity)) {
    return NextResponse.json({ error: ARCHIVE_LOCKED_MESSAGE }, { status: 409 });
  }

  const parsed = learningLinkSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? '입력값을 확인해주세요.' }, { status: 400 });
  }

  const submission = await getOrCreateSubmission(access.activity.id, access.student.id);
  if (!submission) return NextResponse.json({ error: '제출물을 만들지 못했습니다.' }, { status: 500 });

  const { count } = await supabaseAdmin
    .from('learning_submission_links')
    .select('id', { count: 'exact', head: true })
    .eq('submission_id', submission.id);

  const currentCount = count ?? 0;

  // 화면에서 이미 걸렀더라도 같은 기준으로 다시 검사한다(http/https만 허용).
  const rejection = checkLearningLink(parsed.data.url, currentCount);
  if (rejection) return NextResponse.json({ error: rejection }, { status: 400 });

  const { data: linkRow, error } = await supabaseAdmin
    .from('learning_submission_links')
    .insert({
      submission_id: submission.id,
      url: parsed.data.url.trim(),
      label: parsed.data.label?.trim() || null,
      sort_order: currentCount,
    })
    .select('id,url,label,sort_order')
    .single();

  if (error) return serverError(error);

  const submitted = await recalcSubmissionStatus(submission);
  // 결과물을 마지막으로 채워 제출이 끝났을 수 있다 — 그때도 뱃지를 준다.
  // 갱신된 상세도 함께 실어 보낸다 — 화면이 상세를 다시 GET 하지 않아도 되게.
  const [detail] = await Promise.all([
    loadStudentLearningDetail(access.student.id, access.activity),
    notifyClass(access.activity.class_id, 'learning'),
  ]);

  return NextResponse.json({ link: linkRow, submitted, detail }, { status: 201 });
}
