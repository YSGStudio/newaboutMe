\set ON_ERROR_STOP 1
-- 20261203b_starboard_access_context.sql 확인: 새 함수가 라우트가 차례로 하던 판단(loadBoard·loadCard)과 같은지
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'ok: %', msg; end $$;
insert into teacher_profiles (id, name) values ('00000000-0000-0000-0000-00000000000a','김선생'),('00000000-0000-0000-0000-00000000000b','박선생');
insert into classes (id, teacher_id) values ('00000000-0000-0000-0000-0000000000ca','00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-0000000000cb','00000000-0000-0000-0000-00000000000b');
insert into students (id, class_id, name, student_number) values
 ('00000000-0000-0000-0001-000000000001','00000000-0000-0000-0000-0000000000ca','가',1),
 ('00000000-0000-0000-0001-000000000002','00000000-0000-0000-0000-0000000000ca','나',2),
 ('00000000-0000-0000-0001-000000000009','00000000-0000-0000-0000-0000000000cb','남',1);
insert into sb_projects (id, class_id, teacher_id, title) values
 ('00000000-0000-0000-0003-000000000001','00000000-0000-0000-0000-0000000000ca','00000000-0000-0000-0000-00000000000a','p'),
 ('00000000-0000-0000-0003-000000000002','00000000-0000-0000-0000-0000000000ca','00000000-0000-0000-0000-00000000000a','보관');
update sb_projects set archived_at = now() where id = '00000000-0000-0000-0003-000000000002';
insert into sb_boards (id, project_id, title, default_access) values
 ('00000000-0000-0000-0004-000000000001','00000000-0000-0000-0003-000000000001','공용','edit'),
 ('00000000-0000-0000-0004-000000000002','00000000-0000-0000-0003-000000000001','읽기','read'),
 ('00000000-0000-0000-0004-000000000003','00000000-0000-0000-0003-000000000001','막힘','none'),
 ('00000000-0000-0000-0004-000000000004','00000000-0000-0000-0003-000000000002','보관','edit');
insert into sb_board_permissions (board_id, student_id, access) values ('00000000-0000-0000-0004-000000000003','00000000-0000-0000-0001-000000000002','read');
insert into sb_columns (id, board_id, name) values
 ('00000000-0000-0000-0005-000000000001','00000000-0000-0000-0004-000000000001','열림'),
 ('00000000-0000-0000-0005-000000000002','00000000-0000-0000-0004-000000000001','숨김'),
 ('00000000-0000-0000-0005-000000000003','00000000-0000-0000-0004-000000000002','r');
update sb_boards set hide_mode = 'hidden' where id = '00000000-0000-0000-0004-000000000001';
update sb_columns set hide_applies = (id = '00000000-0000-0000-0005-000000000002') where board_id = '00000000-0000-0000-0004-000000000001';
insert into sb_cards (id, board_id, column_id, author_student_id, title) values
 ('00000000-0000-0000-0006-000000000001','00000000-0000-0000-0004-000000000001','00000000-0000-0000-0005-000000000002','00000000-0000-0000-0001-000000000001','가 숨김칸'),
 ('00000000-0000-0000-0006-000000000002','00000000-0000-0000-0004-000000000002','00000000-0000-0000-0005-000000000003','00000000-0000-0000-0001-000000000001','가 읽기칸');

-- 모든 (작업장 × 사람)에 대해 예전 판단과 같다
create temp table who_ (t uuid, s uuid);
insert into who_ values ('00000000-0000-0000-0000-00000000000a', null), ('00000000-0000-0000-0000-00000000000b', null),
 (null,'00000000-0000-0000-0001-000000000001'), (null,'00000000-0000-0000-0001-000000000002'), (null,'00000000-0000-0000-0001-000000000009');
select pg_temp.ok(bool_and(
  (sb_board_context(b.id, w.t, w.s) is null) = (
    case when w.t is not null then p.teacher_id <> w.t
         else sb_student_access(b.id, w.s) = 'none' end)
  and (sb_board_context(b.id, w.t, w.s) is null or sb_board_context(b.id, w.t, w.s)->>'access' =
    case when w.t is not null then 'teacher' else sb_student_access(b.id, w.s) end)
), '작업장: 볼 수 있음·접근 수준이 예전 판단과 같다(20쌍)')
from sb_boards b join sb_projects p on p.id = b.project_id cross join who_ w;

select pg_temp.ok(bool_and(
  (sb_card_context(c.id, w.t, w.s) is null) = (sb_board_context(c.board_id, w.t, w.s) is null or not sb_can_read_card(c.id, w.t, w.s))
  and (sb_card_context(c.id, w.t, w.s) is null or (sb_card_context(c.id, w.t, w.s)->>'can_write')::boolean = sb_can_write_card(c.id, w.t, w.s))
), '카드: 읽기·쓰기 판단이 예전과 같다(10쌍)')
from sb_cards c cross join who_ w;

-- 구체 사례
select pg_temp.ok(sb_board_context('00000000-0000-0000-0004-000000000003', null, '00000000-0000-0000-0001-000000000001') is null, '막힌 작업장은 학생에게 없음');
select pg_temp.ok(sb_board_context('00000000-0000-0000-0004-000000000003', null, '00000000-0000-0000-0001-000000000002')->>'access' = 'read', '권한 표로 연 학생은 read');
select pg_temp.ok(sb_board_context('00000000-0000-0000-0004-000000000004', null, '00000000-0000-0000-0001-000000000001') is null, '보관 프로젝트는 학생에게 없음');
select pg_temp.ok(sb_board_context('00000000-0000-0000-0004-000000000004', '00000000-0000-0000-0000-00000000000a', null) is not null, '보관 프로젝트도 담임은 봄');
select pg_temp.ok(sb_board_context('00000000-0000-0000-0004-000000000001', null, '00000000-0000-0000-0001-000000000009') is null, '다른 반 학생은 없음');
select pg_temp.ok(sb_board_context('00000000-0000-0000-0004-000000000001', '00000000-0000-0000-0000-00000000000b', null) is null, '다른 교사는 없음');
select pg_temp.ok(sb_card_context('00000000-0000-0000-0006-000000000001', null, '00000000-0000-0000-0001-000000000002') is null, '숨김 칸의 남의 카드는 없음');
select pg_temp.ok((sb_card_context('00000000-0000-0000-0006-000000000001', null, '00000000-0000-0000-0001-000000000001')->>'can_write')::boolean, '내 카드는 씀');
select pg_temp.ok(not (sb_card_context('00000000-0000-0000-0006-000000000002', null, '00000000-0000-0000-0001-000000000001')->>'can_write')::boolean, '읽기 작업장의 내 카드는 못 씀');
select pg_temp.ok(sb_card_context('00000000-0000-0000-0006-000000000009', '00000000-0000-0000-0000-00000000000a', null) is null, '없는 카드는 null');
select pg_temp.ok(
  (select sb_card_context(c.id, '00000000-0000-0000-0000-00000000000a', null)->'card' = to_jsonb(c) from sb_cards c where c.id = '00000000-0000-0000-0006-000000000001')
  and (select sb_board_context(b.id, '00000000-0000-0000-0000-00000000000a', null)->'project' ? 'class_id' from sb_boards b where b.id = '00000000-0000-0000-0004-000000000001'),
  '카드·프로젝트 행이 그대로 담긴다');
select pg_temp.ok(not has_function_privilege('anon', 'public.sb_card_context(uuid,uuid,uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.sb_board_context(uuid,uuid,uuid)', 'execute')
  and has_function_privilege('service_role', 'public.sb_card_context(uuid,uuid,uuid)', 'execute'), 'service_role만 실행');
