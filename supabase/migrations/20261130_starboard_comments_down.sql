-- 20261130_starboard_comments.sql 롤백 (댓글을 모두 지운다)
drop function if exists public.sb_get_board_comments(uuid, uuid, uuid);
drop table if exists public.sb_comments;
drop function if exists public.sb_comments_after();
drop function if exists public.sb_comments_before();
alter table public.sb_boards drop column if exists comments_enabled;
