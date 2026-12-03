\set ON_ERROR_STOP 1
-- 20261203_starboard_open_board_realtime.sql 확인: sb_open_board가 예전 라우트 조합과 같은지, 권한, 방송
-- 로컬 실행 시 realtime.send를 realtime.sent에 적는 가짜로 만든 뒤 마이그레이션을 적용한다.
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'ok: %', msg; end $$;
insert into teacher_profiles (id, name) values ('00000000-0000-0000-0000-00000000000a','김선생'),('00000000-0000-0000-0000-00000000000b','박선생');
insert into classes (id, teacher_id) values ('00000000-0000-0000-0000-0000000000ca','00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-0000000000cb','00000000-0000-0000-0000-00000000000b');
insert into students (id, class_id, name, student_number) values
 ('00000000-0000-0000-0001-000000000001','00000000-0000-0000-0000-0000000000ca','가',1),
 ('00000000-0000-0000-0001-000000000002','00000000-0000-0000-0000-0000000000ca','나',2),
 ('00000000-0000-0000-0001-000000000009','00000000-0000-0000-0000-0000000000cb','남',1);
insert into sb_projects (id, class_id, teacher_id, title) values ('00000000-0000-0000-0003-000000000001','00000000-0000-0000-0000-0000000000ca','00000000-0000-0000-0000-00000000000a','p');
truncate realtime.sent;
insert into sb_boards (id, project_id, title, comments_enabled) values ('00000000-0000-0000-0004-000000000001','00000000-0000-0000-0003-000000000001','공용', true);
select pg_temp.ok((select count(*) from realtime.sent where topic = 'sb:project:00000000-0000-0000-0003-000000000001' and event = 'board_event' and not private) >= 1, '작업장을 만들면 프로젝트 채널로 방송');
insert into sb_columns (id, board_id, name) values ('00000000-0000-0000-0005-000000000001','00000000-0000-0000-0004-000000000001','c');
insert into sb_cards (id, board_id, column_id, author_student_id, title) values
 ('00000000-0000-0000-0006-000000000001','00000000-0000-0000-0004-000000000001','00000000-0000-0000-0005-000000000001','00000000-0000-0000-0001-000000000001','가카드');
insert into sb_comments (card_id, board_id, author_student_id, body) values ('00000000-0000-0000-0006-000000000001','00000000-0000-0000-0004-000000000001','00000000-0000-0000-0001-000000000002','나의 댓글');
select pg_temp.ok((select payload ? 'board_id' and payload ? 'content_at' and payload ? 'structure_at' and not payload ? 'title'
  from realtime.sent order by ctid desc limit 1), '방송 내용은 작업장 id와 시각뿐');
select pg_temp.ok((select bool_and(payload->>'board_id' = '00000000-0000-0000-0004-000000000001') from realtime.sent), '방송의 작업장 id가 맞다');
insert into sb_criteria (id, teacher_id, name, levels) values ('00000000-0000-0000-0007-000000000001','00000000-0000-0000-0000-00000000000a','협력', '[{"name":"잘함","score":3},{"name":"보통","score":2},{"name":"노력","score":1}]');
insert into sb_board_criteria (board_id, criterion_id, position) values ('00000000-0000-0000-0004-000000000001','00000000-0000-0000-0007-000000000001',0);

\set B '\'00000000-0000-0000-0004-000000000001\''
\set T '\'00000000-0000-0000-0000-00000000000a\''
\set S '\'00000000-0000-0000-0001-000000000002\''
-- 예전 라우트 조합과 같다(학생·교사)
select pg_temp.ok(
  sb_open_board(:B, null, :S, false) =
  jsonb_set(sb_get_board_view(:B, null, :S), '{board,comments_enabled}', 'true')
    || jsonb_build_object('comments', sb_get_board_comments(:B, null, :S), 'content_at', (select content_at from sb_board_events where board_id = :B)),
  '학생: 예전 라우트 조합과 같다');
select pg_temp.ok(
  sb_open_board(:B, :T, null, true) =
  jsonb_set(sb_get_board_view(:B, :T, null), '{board,comments_enabled}', 'true')
    || jsonb_build_object('comments', sb_get_board_comments(:B, :T, null), 'content_at', (select content_at from sb_board_events where board_id = :B)),
  '교사: 예전 라우트 조합과 같다(교사는 rubric 무시)');
select pg_temp.ok(jsonb_array_length(sb_open_board(:B, null, :S, false)->'comments'->'00000000-0000-0000-0006-000000000001') = 1, '댓글이 들어 있다');
select pg_temp.ok((sb_open_board(:B, null, :S, false)->'content_at') is not null and (sb_open_board(:B, null, :S, false)->'content_at') <> 'null', '변경 시각이 들어 있다');
-- 평가 기준(학생, rubric)
select pg_temp.ok((sb_open_board(:B, null, :S, true)->'criteria'->0->>'name') = '협력', 'rubric=1이면 학생이 등록 기준을 본다');
select pg_temp.ok(sb_open_board(:B, null, :S, true)->'criteria' = coalesce(nullif(sb_get_board_view(:B, null, :S)->'criteria', '[]'::jsonb), sb_open_board(:B, null, :S, true)->'criteria'), '화면 함수가 기준을 주면 그대로 쓴다');
-- 권한
select pg_temp.ok(sb_open_board(:B, '00000000-0000-0000-0000-00000000000b', null, false) is null, '다른 교사는 null');
select pg_temp.ok(sb_open_board(:B, null, '00000000-0000-0000-0001-000000000009', false) is null, '다른 학급 학생은 null');
select pg_temp.ok(sb_open_board(:B, null, null, false) is null, '행위자 없으면 null');
update sb_projects set archived_at = now() where id = '00000000-0000-0000-0003-000000000001';
select pg_temp.ok(sb_open_board(:B, null, :S, false) is null, '보관된 프로젝트는 학생에게 null');
select pg_temp.ok(sb_open_board(:B, :T, null, false) is not null, '보관돼도 담임은 본다');
update sb_projects set archived_at = null where id = '00000000-0000-0000-0003-000000000001';
update sb_boards set default_access = 'none' where id = :B;
select pg_temp.ok(sb_open_board(:B, null, :S, false) is null, '접근 none이면 null');
update sb_boards set default_access = 'read' where id = :B;
-- 댓글 설정: 개인 보드는 부모 작업장 것
select pg_temp.ok((sb_open_board(:B, null, :S, false)->'board'->>'comments_enabled')::boolean, '댓글 허용 값을 담는다');
-- 시각이 바뀌지 않는 갱신은 방송하지 않는다
truncate realtime.sent;
update sb_board_events set project_id = project_id where board_id = :B;
select pg_temp.ok((select count(*) from realtime.sent) = 0, '시각이 그대로면 방송 안 함');
-- 권한
select pg_temp.ok(not has_function_privilege('anon','sb_open_board(uuid,uuid,uuid,boolean)','execute')
  and not has_function_privilege('authenticated','sb_open_board(uuid,uuid,uuid,boolean)','execute')
  and has_function_privilege('service_role','sb_open_board(uuid,uuid,uuid,boolean)','execute'), 'sb_open_board는 service_role 전용');
