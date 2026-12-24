import { NextResponse } from 'next/server';
import { requireTeacher, requireTeacherStudent } from '@/lib/auth';
import { getAiUsage, logAiUsage, quotaExceededResponse } from '@/lib/ai/usage';
import { generateBookletEmotion, NotEnoughFeedsError } from '@/lib/ai/bookletEmotion';
import { isBookletRange } from '@/lib/booklet';

type Params = { params: { studentId: string } };

// 학부모용 기록집의 감정 패턴 분석 초안 (담임 전용). 결과는 저장하지 않고 돌려주기만 한다.
export async function POST(req: Request, { params }: Params) {
  const auth = await requireTeacher();
  if ('error' in auth) return auth.error;

  const owned = await requireTeacherStudent(auth.teacher.id, params.studentId);
  if ('error' in owned) return owned.error;

  const body = await req.json().catch(() => null);
  const range = { start: body?.start, end: body?.end };
  if (!isBookletRange(range)) {
    return NextResponse.json({ error: '기간을 확인하십시오.' }, { status: 400 });
  }

  const usage = await getAiUsage(auth.teacher);
  if (usage.remaining !== null && usage.remaining <= 0) return quotaExceededResponse(usage);

  try {
    const draft = await generateBookletEmotion(owned.student, range);
    // ai_usage_logs.feature에는 허용 값 제약이 있어 성장 리포트와 같은 이름으로 센다(월 한도는 합계로 계산).
    await logAiUsage(auth.teacher.id, 'growth_report', owned.student.id);
    return NextResponse.json(draft);
  } catch (err) {
    if (err instanceof NotEnoughFeedsError) {
      return NextResponse.json({ error: err.message }, { status: 422 });
    }
    console.error('[ai/booklet-emotion] 생성 실패:', (err as Error).message);
    return NextResponse.json({ error: 'AI 분석 생성에 실패했습니다. 잠시 후 다시 시도해주세요.' }, { status: 500 });
  }
}
