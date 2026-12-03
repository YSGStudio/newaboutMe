import 'server-only';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { checkAndAwardBadge, type AwardedBadge, type BadgeTrigger } from '@/lib/badges';

/**
 * 학생 활동 보상 — 뱃지 획득만 처리한다.
 *
 * 보상 실패가 학생의 저장을 되돌리지 않도록 오류는 로그만 남긴다.
 *
 * @param label 로그에 남길 활동 이름(예: '감정 기록')
 */
export async function rewardStudentAction(
  studentId: string,
  trigger: BadgeTrigger,
  label: string,
): Promise<AwardedBadge[]> {
  const badgeResult = await Promise.allSettled([
    checkAndAwardBadge(supabaseAdmin, studentId, trigger),
  ]).then(([result]) => result);

  let newBadges: AwardedBadge[] = [];
  if (badgeResult.status === 'fulfilled') {
    newBadges = badgeResult.value;
  } else {
    console.error(`[badges] ${label} 뱃지 확인 실패:`, badgeResult.reason);
  }
  return newBadges;
}
