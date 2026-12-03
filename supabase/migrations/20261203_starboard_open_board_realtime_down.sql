-- 20261203_starboard_open_board_realtime.sql 롤백
-- 코드를 먼저 되돌린 뒤 적용한다(작업장 화면 라우트가 sb_open_board를 부른다).
drop trigger if exists sb_board_events_broadcast on public.sb_board_events;
drop function if exists public.sb_board_events_broadcast();
drop function if exists public.sb_open_board(uuid, uuid, uuid, boolean);
