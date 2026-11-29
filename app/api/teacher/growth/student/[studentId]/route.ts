import { NextResponse } from 'next/server';
import { serverError } from '@/lib/api-error';
import { requireTeacher, requireTeacherStudent } from '@/lib/auth';
import { getPeriodRange, isPeriod, type Period } from '@/lib/stats';
import { buildStudentGrowthLog } from '@/lib/growth/report';

// 성장리포트 상세 창의 "성장로그" — 한 학생의 기간(주간·월간·학기) 주차별 체크·점수·성찰일기.
// 담당 학생인지 먼저 확인한다(학생 → 학급 → 담당 교사).

type Params = { params: { studentId: string } };

export async function GET(req: Request, { params }: Params) {
  const auth = await requireTeacher();
  if ('error' in auth) return auth.error;
  const owned = await requireTeacherStudent(auth.teacher.id, params.studentId);
  if ('error' in owned) return owned.error;

  const raw = new URL(req.url).searchParams.get('period');
  const period: Period = isPeriod(raw) ? raw : 'month';
  const range = getPeriodRange(period);

  try {
    return NextResponse.json(await buildStudentGrowthLog(params.studentId, owned.student.class_id, range.startDate, range.endDate));
  } catch (error) {
    return serverError(error as { message?: string });
  }
}
