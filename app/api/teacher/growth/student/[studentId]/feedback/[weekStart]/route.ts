import { NextResponse } from 'next/server';
import { serverError } from '@/lib/api-error';
import { requireTeacher, requireTeacherStudent } from '@/lib/auth';
import { MAX_GROWTH_FEEDBACK_LENGTH } from '@/lib/growth/types';
import { getWeekStart, isWeekStart } from '@/lib/growth/week';
import { supabaseAdmin } from '@/lib/supabase/admin';

type Params = { params: { studentId: string; weekStart: string } };

export async function PUT(req: Request, { params }: Params) {
  const auth = await requireTeacher();
  if ('error' in auth) return auth.error;
  const owned = await requireTeacherStudent(auth.teacher.id, params.studentId);
  if ('error' in owned) return owned.error;

  const { weekStart } = params;
  if (!isWeekStart(weekStart) || weekStart > getWeekStart()) {
    return NextResponse.json({ error: '피드백을 작성할 수 없는 주차입니다.' }, { status: 400 });
  }
  const body = await req.json().catch(() => null);
  const feedback = typeof body?.feedback === 'string' ? body.feedback.trim() : '';
  if (!feedback || feedback.includes('\u0000') || feedback.length > MAX_GROWTH_FEEDBACK_LENGTH) {
    return NextResponse.json({ error: `피드백은 1~${MAX_GROWTH_FEEDBACK_LENGTH}자로 입력해주세요.` }, { status: 400 });
  }

  const { data: classroom, error: classError } = await supabaseAdmin
    .from('classes').select('growth_enabled').eq('id', owned.student.class_id).eq('teacher_id', auth.teacher.id).maybeSingle();
  if (classError) return serverError(classError);
  if (!classroom?.growth_enabled) {
    return NextResponse.json({ error: '성장로그를 사용 중인 담당 학급에서만 피드백을 작성할 수 있습니다.' }, { status: 403 });
  }

  const { error } = await supabaseAdmin.from('weekly_growth_feedback').upsert([{
    student_id: owned.student.id,
    class_id: owned.student.class_id,
    week_start: weekStart,
    feedback,
  }], { onConflict: 'class_id,week_start,student_id' });

  if (error) return serverError(error);
  return NextResponse.json({ feedback });
}
