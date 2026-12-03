-- 별빛보드 권한 확인을 DB 왕복 한 번으로 (2026-12-03)
-- 되돌리기: 20261203b_starboard_access_context_down.sql
--
-- 왜: 학생 20명 부하 시험에서 카드 저장·사진·댓글 한 번마다 라우트가 권한을 확인하느라 Supabase를
--   카드 조회 → 작업장·프로젝트 조회 → 학생 접근 → 카드 읽기 → 카드 쓰기로 5번 불렀다(lib/starboard/access.ts loadCard).
--   5명 시험 로그에서 이 경로(약 108번)가 작업장 화면 다시 받기(29번)보다 많았다.
--
-- 무엇: 판단 규칙은 그대로 두고, 라우트가 차례로 부르던 조회를 함수 하나로 묶는다.
-- 1) sb_board_context — 작업장 + 프로젝트 + 접근 수준. 볼 수 없으면 null.
--    교사: 그 프로젝트의 담임일 때만 'teacher'. 학생: sb_student_access(학급·보관·권한 표·개인 보드 규칙)가 'none'이 아닐 때.
-- 2) sb_card_context — 위 + 카드 + 쓰기 가능 여부. 카드를 읽을 수 없으면(sb_can_read_card) null.
--    읽기·쓰기 판단은 기존 sb_can_read_card·sb_can_write_card를 그대로 부른다.
--
-- RLS: 새 테이블 없음. 권한: 다른 sb_ 함수처럼 service_role만 실행한다.

create or replace function public.sb_board_context(p_board uuid, p_teacher uuid, p_student uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_board sb_boards;
  v_project sb_projects;
  v_access text;
begin
  select * into v_board from sb_boards where id = p_board;
  if v_board.id is null then
    return null;
  end if;
  select * into v_project from sb_projects where id = v_board.project_id;
  if p_teacher is not null then
    if v_project.teacher_id is distinct from p_teacher then
      return null;
    end if;
    v_access := 'teacher';
  else
    v_access := public.sb_student_access(p_board, p_student);
    if v_access is null or v_access = 'none' then
      return null;
    end if;
  end if;
  return jsonb_build_object('board', to_jsonb(v_board), 'project', to_jsonb(v_project), 'access', v_access);
end $$;

create or replace function public.sb_card_context(p_card uuid, p_teacher uuid, p_student uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_card sb_cards;
  v_ctx jsonb;
begin
  select * into v_card from sb_cards where id = p_card;
  if v_card.id is null then
    return null;
  end if;
  v_ctx := public.sb_board_context(v_card.board_id, p_teacher, p_student);
  if v_ctx is null or not public.sb_can_read_card(p_card, p_teacher, p_student) then
    return null;
  end if;
  return v_ctx || jsonb_build_object(
    'card', to_jsonb(v_card),
    'can_write', public.sb_can_write_card(p_card, p_teacher, p_student)
  );
end $$;

revoke all on function public.sb_board_context(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.sb_card_context(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.sb_board_context(uuid, uuid, uuid) to service_role;
grant execute on function public.sb_card_context(uuid, uuid, uuid) to service_role;
