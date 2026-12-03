-- 20261203b_starboard_access_context.sql 롤백
-- 코드를 먼저 되돌린 뒤 적용한다(lib/starboard/access.ts가 두 함수를 부른다).
drop function if exists public.sb_card_context(uuid, uuid, uuid);
drop function if exists public.sb_board_context(uuid, uuid, uuid);
