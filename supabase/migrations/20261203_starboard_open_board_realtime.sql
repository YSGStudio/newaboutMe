-- 별빛보드 무료 한도 안에서 돌리기: 작업장 화면 한 번에 받기 + 변경 알림 방송 (2026-12-03)
-- 되돌리기: 20261203_starboard_open_board_realtime_down.sql
--
-- 왜: 2026-12-03 수업 중 운영 DB가 분당 1,000건 넘는 요청으로 포화돼 작업장이 무한 로딩됐다.
--   - 작업장 화면 한 번에 DB 왕복이 8번(로그인·작업장·접근 권한·변경 시각·화면·댓글·댓글 허용·평가 기준)
--   - 학생 화면마다 10초 폴링으로 변경 시각을 물었다(한 번에 3번 조회)
--
-- 무엇:
-- 1) sb_open_board — 작업장 화면 라우트가 부르던 조회를 함수 하나로 합친다.
--    권한 판단은 sb_get_board_view가 그대로 한다(담임 교사, 또는 그 학급 학생·보관 안 된 프로젝트·작업장 권한).
--    볼 수 없으면 null. 반환 모양은 라우트가 만들던 view와 같다(comments·content_at·board.comments_enabled 포함).
--    한 함수 안의 조회는 같은 스냅숏을 보므로 content_at과 화면 내용이 어긋나지 않는다.
-- 2) sb_board_events가 바뀌면 realtime.send로 'sb:project:<프로젝트 id>' 채널에 방송한다.
--    화면은 이 방송을 듣고 폴링 대신 변경을 안다(연결이 끊기면 느린 폴링으로 돌아간다).
--    방송 내용은 작업장 id와 두 변경 시각뿐이다 — 카드 내용·이름은 보내지 않는다.
--    학생은 Supabase Auth 사용자가 아니라 private 채널(realtime.messages RLS)을 쓸 수 없어 public 채널을 쓴다.
--    채널 이름의 프로젝트 id는 추측할 수 없는 uuid이고, 그 id를 아는 사람(담임·학급 학생)이 보던 신호와 같은 정보다.
--
-- RLS: 새 테이블 없음. realtime.messages에 정책을 추가하지 않는다(public 방송은 정책을 보지 않는다).
-- 권한: sb_open_board는 다른 sb_ 함수처럼 service_role만 실행한다.

create or replace function public.sb_open_board(p_board uuid, p_teacher uuid, p_student uuid, p_rubric boolean default false)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_view jsonb;
  v_eval uuid;
  v_enabled boolean;
  v_content_at timestamptz;
  v_criteria jsonb;
begin
  v_view := public.sb_get_board_view(p_board, p_teacher, p_student);
  if v_view is null then
    return null;
  end if;

  -- 평가 작업장: 학생 개인 보드는 부모 작업장의 댓글 설정·평가 기준을 따른다
  v_eval := (v_view -> 'board' ->> 'evaluation_board_id')::uuid;
  select comments_enabled into v_enabled from sb_boards where id = v_eval;
  select content_at into v_content_at from sb_board_events where board_id = p_board;

  v_view := jsonb_set(v_view, '{board,comments_enabled}', to_jsonb(coalesce(v_enabled, false)));
  v_view := v_view || jsonb_build_object(
    'comments', coalesce(public.sb_get_board_comments(p_board, p_teacher, p_student), '{}'::jsonb),
    'content_at', v_content_at
  );

  -- 학생 작업장 화면: 화면이 기준을 담아 오지 않았으면 등록된 기준을 보여 준다(점수·피드백은 기존 공개 규칙)
  if p_rubric and p_teacher is null and jsonb_array_length(coalesce(v_view -> 'criteria', '[]'::jsonb)) = 0 then
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', c.id, 'name', c.name, 'description', c.description, 'levels', c.levels
           ) order by bc.position), '[]'::jsonb)
      into v_criteria
      from sb_board_criteria bc join sb_criteria c on c.id = bc.criterion_id
     where bc.board_id = v_eval;
    v_view := jsonb_set(v_view, '{criteria}', v_criteria);
  end if;

  return v_view;
end $$;

revoke all on function public.sb_open_board(uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.sb_open_board(uuid, uuid, uuid, boolean) to service_role;

-- 변경 알림 방송
create or replace function public.sb_board_events_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE'
     and new.content_at is not distinct from old.content_at
     and new.structure_at is not distinct from old.structure_at then
    return null;
  end if;
  perform realtime.send(
    jsonb_build_object('board_id', new.board_id, 'content_at', new.content_at, 'structure_at', new.structure_at),
    'board_event',
    'sb:project:' || new.project_id::text,
    false
  );
  return null;
exception when others then
  -- 방송이 실패해도 카드 저장은 막지 않는다(화면은 느린 폴링으로 따라잡는다)
  return null;
end $$;

revoke all on function public.sb_board_events_broadcast() from public, anon, authenticated;

drop trigger if exists sb_board_events_broadcast on public.sb_board_events;
create trigger sb_board_events_broadcast
  after insert or update on public.sb_board_events
  for each row execute function public.sb_board_events_broadcast();
