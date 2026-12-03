\set ON_ERROR_STOP 1
-- 20261203c_starboard_counts_at.sql 확인
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'ok: %', msg; end $$;
create or replace function pg_temp.ev() returns sb_board_events language sql as $$ select * from sb_board_events where board_id = '00000000-0000-0000-0004-000000000001' $$;
insert into teacher_profiles (id, name) values ('00000000-0000-0000-0000-00000000000a','김선생'),('00000000-0000-0000-0000-00000000000b','박선생');
insert into classes (id, teacher_id) values ('00000000-0000-0000-0000-0000000000ca','00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-0000000000cb','00000000-0000-0000-0000-00000000000b');
insert into students (id, class_id, name, student_number) values
 ('00000000-0000-0000-0001-000000000001','00000000-0000-0000-0000-0000000000ca','가',1),
 ('00000000-0000-0000-0001-000000000009','00000000-0000-0000-0000-0000000000cb','남',1);
insert into sb_projects (id, class_id, teacher_id, title) values ('00000000-0000-0000-0003-000000000001','00000000-0000-0000-0000-0000000000ca','00000000-0000-0000-0000-00000000000a','p');
insert into sb_boards (id, project_id, title) values ('00000000-0000-0000-0004-000000000001','00000000-0000-0000-0003-000000000001','공용');
insert into sb_columns (id, board_id, name) values ('00000000-0000-0000-0005-000000000001','00000000-0000-0000-0004-000000000001','a'), ('00000000-0000-0000-0005-000000000002','00000000-0000-0000-0004-000000000001','b');

create temp table snap as select * from pg_temp.ev();
insert into sb_cards (id, board_id, column_id, author_student_id, title) values ('00000000-0000-0000-0006-000000000001','00000000-0000-0000-0004-000000000001','00000000-0000-0000-0005-000000000001','00000000-0000-0000-0001-000000000001','카드');
select pg_temp.ok((select (e).counts_at > s.counts_at and (e).content_at = (e).counts_at from (select pg_temp.ev() e) x, snap s), '카드 생성: 카드 수 시각과 내용 시각이 함께 오른다');
select pg_temp.ok((select payload ? 'counts_at' and payload->>'counts_at' = payload->>'content_at' from realtime.sent order by ctid desc limit 1), '방송에 counts_at이 실린다');

truncate snap; insert into snap select * from pg_temp.ev();
update sb_cards set title = '고침' where id = '00000000-0000-0000-0006-000000000001';
select pg_temp.ok((select (e).counts_at = s.counts_at and (e).content_at > s.content_at from (select pg_temp.ev() e) x, snap s), '본문 수정: 내용 시각만');

truncate snap; insert into snap select * from pg_temp.ev();
insert into sb_comments (card_id, board_id, author_student_id, body) values ('00000000-0000-0000-0006-000000000001','00000000-0000-0000-0004-000000000001','00000000-0000-0000-0001-000000000001','댓글');
select pg_temp.ok((select (e).counts_at = s.counts_at and (e).content_at > s.content_at from (select pg_temp.ev() e) x, snap s), '댓글: 내용 시각만');

truncate snap; insert into snap select * from pg_temp.ev();
update sb_cards set column_id = '00000000-0000-0000-0005-000000000002' where id = '00000000-0000-0000-0006-000000000001';
select pg_temp.ok((select (e).counts_at > s.counts_at from (select pg_temp.ev() e) x, snap s), '섹션 이동: 카드 수 시각');

truncate snap; insert into snap select * from pg_temp.ev();
update sb_columns set hide_applies = true where id = '00000000-0000-0000-0005-000000000002';
select pg_temp.ok((select (e).counts_at > s.counts_at from (select pg_temp.ev() e) x, snap s), '섹션 가리기 적용: 카드 수 시각');

truncate snap; insert into snap select * from pg_temp.ev();
delete from sb_cards where id = '00000000-0000-0000-0006-000000000001';
select pg_temp.ok((select (e).counts_at > s.counts_at from (select pg_temp.ev() e) x, snap s), '카드 삭제: 카드 수 시각');

truncate snap; insert into snap select * from pg_temp.ev();
update sb_boards set hide_mode = 'hidden' where id = '00000000-0000-0000-0004-000000000001';
select pg_temp.ok((select (e).structure_at > s.structure_at from (select pg_temp.ev() e) x, snap s), '작업장 설정: 지금처럼 구조 시각');

-- sb_project_events
\set P '\'00000000-0000-0000-0003-000000000001\''
select pg_temp.ok(jsonb_array_length(sb_project_events(:P, '00000000-0000-0000-0000-00000000000a', null)) = 1, '담임은 시각 목록');
select pg_temp.ok((sb_project_events(:P, null, '00000000-0000-0000-0001-000000000001')->0) ?& array['board_id','content_at','structure_at','counts_at'], '학생도 같은 모양');
select pg_temp.ok(sb_project_events(:P, '00000000-0000-0000-0000-00000000000b', null) is null, '다른 교사는 null');
select pg_temp.ok(sb_project_events(:P, null, '00000000-0000-0000-0001-000000000009') is null, '다른 반 학생은 null');
select pg_temp.ok(sb_project_events(:P, null, null) is null, '아무도 아니면 null');
update sb_projects set archived_at = now() where id = :P;
select pg_temp.ok(sb_project_events(:P, null, '00000000-0000-0000-0001-000000000001') is null, '보관 프로젝트는 학생에게 null');
select pg_temp.ok(sb_project_events(:P, '00000000-0000-0000-0000-00000000000a', null) is not null, '보관 프로젝트도 담임은 봄');
select pg_temp.ok(sb_project_events('00000000-0000-0000-0003-000000000009', '00000000-0000-0000-0000-00000000000a', null) is null, '없는 프로젝트는 null');
select pg_temp.ok(not has_function_privilege('anon', 'public.sb_project_events(uuid,uuid,uuid)', 'execute')
  and has_function_privilege('service_role', 'public.sb_project_events(uuid,uuid,uuid)', 'execute'), 'service_role만 실행');
