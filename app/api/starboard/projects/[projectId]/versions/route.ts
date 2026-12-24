import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { requireActor } from '@/lib/starboard/actor';
import { loadProject, who } from '@/lib/starboard/access';
import { sharedEvents } from '@/lib/starboard/shared-reads';
import { dbFail, isUuid, notFoundResponse } from '@/lib/starboard/http';

type Params = { params: { projectId: string } };

/**
 * 변경 신호(방송을 놓쳤을 때의 안전장치 폴링).
 * 내용은 없고 작업장별 마지막 변경 시각만 준다. 원본도 같은 프로젝트를 볼 수 있으면 모든 신호를 받았다.
 * 프로젝트를 볼 수 있는지 확인과 시각 조회를 DB 함수 sb_project_events 한 번으로 한다(2026-12-03, 예전에는 2번).
 * 볼 수 없으면 null → 404 (loadProject와 같은 규칙).
 * 학생은 반 전체가 같은 답을 받으므로 짧게 나눠 쓴다(2026-12-24, shared-reads.ts).
 */
export async function GET(req: Request, { params }: Params) {
  const auth = await requireActor(req);
  if ('error' in auth) return auth.error;
  if (!isUuid(params.projectId)) return notFoundResponse();
  if (auth.actor.kind === 'student') {
    const ctx = await loadProject(auth.actor, params.projectId);
    if ('error' in ctx) return ctx.error;
    try {
      return NextResponse.json({ events: (await sharedEvents(params.projectId)).value });
    } catch (e) {
      return dbFail(e as { message: string; code?: string });
    }
  }
  const { data, error } = await supabaseAdmin.rpc('sb_project_events', { p_project: params.projectId, ...who(auth.actor) });
  if (error) return dbFail(error);
  if (!data) return notFoundResponse();
  return NextResponse.json({ events: data });
}
