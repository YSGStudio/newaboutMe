-- 별빛보드 카드 수 변경 시각 분리 + 변경 시각 조회 한 번으로 (2026-12-03)
-- 되돌리기: 20261203c_starboard_counts_at_down.sql
--
-- 왜:
--   - 화면은 작업장 내용(content_at)이 바뀔 때마다 사이드바 카드 수를 다시 셌다. 댓글·본문 수정처럼 카드 수가
--     그대로인 변경에도 반 전체가 카드 수 요청(/counts — 프로젝트 확인 + 집계)을 보냈다.
--   - 변경 시각 확인(/versions)은 프로젝트 확인과 시각 조회로 Supabase를 두 번 불렀다. 방송이 끊기면 반 전체가
--     이 요청으로 폴링한다.
--
-- 무엇:
-- 1) sb_board_events.counts_at — 보이는 카드 수가 달라질 수 있는 변경에만 오른다.
--    카드 생성·삭제·섹션 이동, 섹션 변경(가리기 적용 여부 등). 이때 content_at도 같은 시각으로 함께 오른다.
--    가리기·권한·작업장 설정은 지금처럼 structure_at(화면이 카드 수를 모두 다시 센다).
--    댓글·본문 수정·첨부·평가는 content_at만 — 카드 수를 다시 세지 않는다.
-- 2) 방송 내용에 counts_at을 더한다(작업장 id와 시각뿐인 것은 그대로).
-- 3) sb_project_events — 프로젝트를 볼 수 있는지(담임, 또는 그 학급 학생·보관 안 됨) 확인하고 작업장별 시각을
--    돌려준다. 볼 수 없으면 null(라우트가 404). 라우트의 loadProject와 같은 규칙이다.
--
-- 순서: 이 마이그레이션을 먼저 적용한 뒤 코드를 배포한다. 예전 코드와도 함께 돈다(열·방송 필드가 늘기만 한다).
-- RLS: 새 테이블 없음. sb_board_events는 지금처럼 RLS deny-all. 새 함수는 service_role만 실행한다.

alter table public.sb_board_events add column if not exists counts_at timestamptz not null default clock_timestamp();

create or replace function public.sb_touch_board(b uuid, s text default 'content')
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_project uuid;
  v_now timestamptz := clock_timestamp();
begin
  select project_id into v_project from sb_boards where id = b;
  if v_project is null then
    return;
  end if;
  if s = 'structure' then
    insert into sb_board_events (board_id, project_id, structure_at)
    values (b, v_project, v_now)
    on conflict (board_id) do update set structure_at = excluded.structure_at;
  elsif s = 'counts' then
    insert into sb_board_events (board_id, project_id, content_at, counts_at)
    values (b, v_project, v_now, v_now)
    on conflict (board_id) do update set content_at = excluded.content_at, counts_at = excluded.counts_at;
  else
    insert into sb_board_events (board_id, project_id, content_at)
    values (b, v_project, v_now)
    on conflict (board_id) do update set content_at = excluded.content_at;
  end if;
end $$;

-- 카드: 생성·삭제·섹션 이동은 카드 수가 달라질 수 있다
create or replace function public.sb_cards_after()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform sb_touch_board(
    coalesce(new.board_id, old.board_id),
    case when tg_op <> 'UPDATE' or new.column_id is distinct from old.column_id then 'counts' else 'content' end
  );
  return null;
end $$;

-- 섹션: 가리기 적용 여부·삭제가 보이는 카드 수를 바꾼다
create or replace function public.sb_columns_after()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform sb_touch_board(coalesce(new.board_id, old.board_id), 'counts');
  return null;
end $$;

create or replace function public.sb_board_events_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE'
     and new.content_at is not distinct from old.content_at
     and new.structure_at is not distinct from old.structure_at
     and new.counts_at is not distinct from old.counts_at then
    return null;
  end if;
  perform realtime.send(
    jsonb_build_object('board_id', new.board_id, 'content_at', new.content_at, 'structure_at', new.structure_at, 'counts_at', new.counts_at),
    'board_event',
    'sb:project:' || new.project_id::text,
    false
  );
  return null;
exception when others then
  -- 방송이 실패해도 카드 저장은 막지 않는다(화면은 느린 폴링으로 따라잡는다)
  return null;
end $$;

create or replace function public.sb_project_events(p_project uuid, p_teacher uuid, p_student uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_project sb_projects;
begin
  select * into v_project from sb_projects where id = p_project;
  if v_project.id is null then
    return null;
  end if;
  if p_teacher is not null then
    if v_project.teacher_id is distinct from p_teacher then
      return null;
    end if;
  elsif p_student is null
     or v_project.archived_at is not null
     or v_project.class_id is distinct from (select class_id from students where id = p_student) then
    return null;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('board_id', board_id, 'content_at', content_at, 'structure_at', structure_at, 'counts_at', counts_at))
    from sb_board_events where project_id = p_project
  ), '[]'::jsonb);
end $$;

revoke all on function public.sb_project_events(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.sb_project_events(uuid, uuid, uuid) to service_role;
-- 기존 함수(sb_touch_board·트리거 함수)는 create or replace라 실행 권한이 그대로 남는다.
