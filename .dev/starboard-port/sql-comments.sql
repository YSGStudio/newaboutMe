\set ON_ERROR_STOP 1
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'ok: %', msg; end $$;
create or replace function pg_temp.fails(q text, pat text, msg text) returns void language plpgsql as $$
begin begin execute q; exception when others then
  if sqlerrm like '%'||pat||'%' then raise notice 'ok: % (%)', msg, sqlerrm; return; end if;
  raise exception 'FAIL: % wrong error %', msg, sqlerrm; end;
  raise exception 'FAIL: % did not fail', msg; end $$;
insert into teacher_profiles (id, name) values ('00000000-0000-0000-0000-00000000000a','김선생'),('00000000-0000-0000-0000-00000000000b','박선생');
insert into classes (id, teacher_id) values ('00000000-0000-0000-0000-0000000000ca','00000000-0000-0000-0000-00000000000a');
insert into students (id, class_id, name, student_number) values
 ('00000000-0000-0000-0001-000000000001','00000000-0000-0000-0000-0000000000ca','가',1),
 ('00000000-0000-0000-0001-000000000002','00000000-0000-0000-0000-0000000000ca','나',2),
 ('00000000-0000-0000-0001-000000000003','00000000-0000-0000-0000-0000000000ca','다',3);
insert into sb_projects (id, class_id, teacher_id, title) values ('00000000-0000-0000-0003-000000000001','00000000-0000-0000-0000-0000000000ca','00000000-0000-0000-0000-00000000000a','p');
insert into sb_boards (id, project_id, title) values ('00000000-0000-0000-0004-000000000001','00000000-0000-0000-0003-000000000001','공용'), ('00000000-0000-0000-0004-000000000002','00000000-0000-0000-0003-000000000001','다른');
insert into sb_columns (id, board_id, name) values ('00000000-0000-0000-0005-000000000001','00000000-0000-0000-0004-000000000001','c'), ('00000000-0000-0000-0005-000000000002','00000000-0000-0000-0004-000000000002','c');
insert into sb_cards (id, board_id, column_id, author_student_id, title) values
 ('00000000-0000-0000-0006-000000000001','00000000-0000-0000-0004-000000000001','00000000-0000-0000-0005-000000000001','00000000-0000-0000-0001-000000000001','가카드');
select pg_temp.ok((select comments_enabled from sb_boards limit 1) = false, '댓글은 기본 꺼짐');
insert into sb_comments (card_id, board_id, author_student_id, body) values ('00000000-0000-0000-0006-000000000001','00000000-0000-0000-0004-000000000001','00000000-0000-0000-0001-000000000002','나의 댓글');
insert into sb_comments (card_id, board_id, author_teacher_id, body) values ('00000000-0000-0000-0006-000000000001','00000000-0000-0000-0004-000000000001','00000000-0000-0000-0000-00000000000a','선생님 댓글');
select pg_temp.fails($$insert into sb_comments (card_id, board_id, author_student_id, body) values ('00000000-0000-0000-0006-000000000001','00000000-0000-0000-0004-000000000002','00000000-0000-0000-0001-000000000002','x')$$, 'must match', '다른 작업장 id로 댓글 거부');
select pg_temp.fails($$insert into sb_comments (card_id, board_id, author_student_id, body) values ('00000000-0000-0000-0006-000000000001','00000000-0000-0000-0004-000000000001','00000000-0000-0000-0001-000000000002','   ')$$, 'check', '빈 댓글 거부');
select pg_temp.fails($$insert into sb_comments (card_id, board_id, author_student_id, body) values ('00000000-0000-0000-0006-000000000001','00000000-0000-0000-0004-000000000001','00000000-0000-0000-0001-000000000002',repeat('가',301))$$, 'check', '301자 거부');
select pg_temp.fails($$insert into sb_comments (card_id, board_id, body) values ('00000000-0000-0000-0006-000000000001','00000000-0000-0000-0004-000000000001','x')$$, 'check', '작성자 없는 댓글 거부');
\set C '\'00000000-0000-0000-0006-000000000001\''
\set B '\'00000000-0000-0000-0004-000000000001\''
select pg_temp.ok(jsonb_array_length(sb_get_board_comments(:B, null, '00000000-0000-0000-0001-000000000003')->:C) = 2, 'off: 다른 학생도 댓글 2개를 본다');
select pg_temp.ok((select bool_and(c->>'author_name' is not null) from jsonb_array_elements(sb_get_board_comments(:B, null, '00000000-0000-0000-0001-000000000003')->:C) c), 'off: 작성자 이름 보임');
select pg_temp.ok((sb_get_board_comments(:B, null, '00000000-0000-0000-0001-000000000002')->:C->0->>'can_delete')::boolean and not (sb_get_board_comments(:B, null, '00000000-0000-0000-0001-000000000003')->:C->0->>'can_delete')::boolean, '학생은 자기 댓글만 지울 수 있다');
select pg_temp.ok((select bool_and((c->>'can_delete')::boolean) from jsonb_array_elements(sb_get_board_comments(:B, '00000000-0000-0000-0000-00000000000a', null)->:C) c), '담임은 모든 댓글을 지울 수 있다');
select pg_temp.ok(sb_get_board_comments(:B, '00000000-0000-0000-0000-00000000000b', null) = '{}'::jsonb, '다른 교사는 댓글 0건');
update sb_boards set hide_mode = 'hidden' where id = :B;
select pg_temp.ok(sb_get_board_comments(:B, null, '00000000-0000-0000-0001-000000000003') = '{}'::jsonb, 'hidden: 남의 카드 댓글은 안 보임');
select pg_temp.ok(jsonb_array_length(sb_get_board_comments(:B, null, '00000000-0000-0000-0001-000000000001')->:C) = 2, 'hidden: 내 카드 댓글은 보임');
update sb_boards set hide_mode = 'anonymous' where id = :B;
select pg_temp.ok((select count(*) from jsonb_array_elements(sb_get_board_comments(:B, null, '00000000-0000-0000-0001-000000000003')->:C) c where c->>'author_name' is null and c->>'author_id' is null) = 1, 'anonymous: 학생 댓글 작성자만 가림(교사 댓글은 보임)');
select pg_temp.ok((select count(*) from jsonb_array_elements(sb_get_board_comments(:B, null, '00000000-0000-0000-0001-000000000002')->:C) c where c->>'author_name' = '나') = 1, 'anonymous: 내 댓글은 내 이름');
update sb_boards set hide_mode = 'off' where id = :B;
do $$ declare t0 timestamptz; begin
  select content_at into t0 from sb_board_events where board_id = '00000000-0000-0000-0004-000000000001';
  insert into sb_comments (card_id, board_id, author_student_id, body) values ('00000000-0000-0000-0006-000000000001','00000000-0000-0000-0004-000000000001','00000000-0000-0000-0001-000000000003','다의 댓글');
  perform pg_temp.ok((select content_at > t0 from sb_board_events where board_id = '00000000-0000-0000-0004-000000000001'), '댓글을 쓰면 다른 화면에 변경 신호');
end $$;
delete from students where id = '00000000-0000-0000-0001-000000000003';
select pg_temp.ok((select count(*) from sb_comments) = 2, '학생 삭제: 그 학생 댓글도 지워짐');
delete from sb_cards where id = :C;
select pg_temp.ok((select count(*) from sb_comments) = 0, '카드 삭제: 댓글도 지워짐');
select pg_temp.ok((select relrowsecurity from pg_class where relname='sb_comments') and (select count(*) from pg_policies where tablename='sb_comments') = 0, 'RLS 켜짐·정책 0');
select pg_temp.ok(not has_function_privilege('anon','sb_get_board_comments(uuid,uuid,uuid)','execute') and has_function_privilege('service_role','sb_get_board_comments(uuid,uuid,uuid)','execute'), '댓글 함수는 service_role 전용');
