-- 20261203c_starboard_counts_at.sql 롤백
-- 코드를 먼저 되돌린 뒤 적용한다(/versions 라우트가 sb_project_events를, 화면이 counts_at을 쓴다).
drop function if exists public.sb_project_events(uuid, uuid, uuid);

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
  return null;
end $$;

create or replace function public.sb_columns_after()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform sb_touch_board(coalesce(new.board_id, old.board_id), 'content');
  return null;
end $$;

create or replace function public.sb_cards_after()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform sb_touch_board(coalesce(new.board_id, old.board_id), 'content');
  return null;
end $$;

create or replace function public.sb_touch_board(b uuid, s text default 'content')
returns void
language plpgsql security definer set search_path = public as $$
declare v_project uuid;
begin
  select project_id into v_project from sb_boards where id = b;
  if v_project is null then
    return;
  end if;
  if s = 'structure' then
    insert into sb_board_events (board_id, project_id, structure_at)
    values (b, v_project, clock_timestamp())
    on conflict (board_id) do update set structure_at = excluded.structure_at;
  else
    insert into sb_board_events (board_id, project_id, content_at)
    values (b, v_project, clock_timestamp())
    on conflict (board_id) do update set content_at = excluded.content_at;
  end if;
end $$;

alter table public.sb_board_events drop column if exists counts_at;
