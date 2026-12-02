-- 별빛보드 보드 화면 조회 함수 가볍게 하기 (2026-12-02)
-- 되돌리기: 20261202_starboard_board_view_perf_down.sql
--
-- 왜: 운영 DB(Micro)에서 sb_get_board_view가 평균 418ms · 호출 3,159회로 DB 시간을 가장 많이 썼다.
-- 카드마다 sb_column_hide_mode()(security definer SQL 함수라 인라인되지 않음)를 부르고,
-- 칼럼마다 같은 함수를 두 번씩 불렀다. 수업 중 학생 전원이 이걸 반복해 CPU 여유분이 바닥나면
-- 로그인·대시보드까지 함께 느려졌다.
--
-- 무엇: 가리기 모드를 칼럼·카드 조회 안에서 join으로 계산한다. 판단식은 sb_column_hide_mode와 같고,
-- 반환 JSON 모양·가리기 규칙은 바뀌지 않는다. create or replace라 execute 권한(service_role만)도 그대로다.
-- 새 테이블이 없어 RLS 변경 없음.

create or replace function public.sb_get_board_view(p_board uuid, p_teacher uuid, p_student uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_teacher boolean := public.sb_is_board_teacher(p_board, p_teacher);
  v_viewer uuid;
  v_access text;
  v_board sb_boards;
  v_eval_board uuid;
  v_show_criteria boolean;
  v_peer_review boolean;
  v_owner_name text;
  v_card_fields jsonb;
  v_result jsonb;
begin
  if v_teacher then
    v_access := 'teacher';
    v_viewer := p_teacher;
  else
    v_access := public.sb_student_access(p_board, p_student);
    if v_access = 'none' then
      return null;
    end if;
    v_viewer := p_student;
  end if;
  select * into v_board from sb_boards where id = p_board;
  v_eval_board := public.sb_evaluation_board(p_board);
  select show_criteria, peer_review into v_show_criteria, v_peer_review from sb_boards where id = v_eval_board;
  select name into v_owner_name from students where id = v_board.owner_student_id;
  -- 학생 개인 보드는 부모 작업장의 카드 형식을 따른다
  if v_board.kind = 'personal' then
    select card_fields into v_card_fields from sb_boards where id = v_board.parent_id;
  end if;
  v_card_fields := coalesce(v_card_fields, v_board.card_fields, '[]'::jsonb);

  select jsonb_build_object(
    'board', jsonb_build_object(
      'id', v_board.id, 'project_id', v_board.project_id, 'parent_id', v_board.parent_id,
      'title', v_board.title, 'kind', v_board.kind, 'owner_id', v_board.owner_student_id,
      'owner_name', v_owner_name,
      'default_access', case when v_teacher then v_board.default_access end,
      'hide_mode', v_board.hide_mode, 'revealed', v_board.revealed,
      'show_criteria', v_board.show_criteria,
      'auto_personal', v_board.auto_personal,
      'card_fields', v_card_fields,
      'peer_review', coalesce(v_peer_review, false),
      'viewer_id', v_viewer,
      'access', v_access,
      'can_write', v_teacher or v_access = 'edit',
      'evaluation_board_id', v_eval_board,
      'has_personal_children', exists (select 1 from sb_boards where parent_id = p_board and kind = 'personal')
    ),
    'columns', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'stage', c.stage, 'position', c.position, 'color', c.color,
        'hide_applies', c.hide_applies, 'member_id', c.member_student_id,
        'effective_hide', c.mode,
        'hidden_count', case
          when not v_teacher and c.mode = 'count'
          then (select count(*) from sb_cards x where x.column_id = c.id
                  and x.author_student_id is distinct from p_student and x.author_teacher_id is null)
          else 0 end
      ) order by c.position, c.id)
      from (
        -- 칼럼 가리기 모드(sb_column_hide_mode와 같은 판단). 이 칼럼들은 모두 p_board 소속이라 v_board로 바로 계산한다.
        select col.*, case
                 when v_board.kind = 'personal' or v_board.revealed or not col.hide_applies then 'off'
                 else v_board.hide_mode end as mode
        from sb_columns col where col.board_id = p_board
      ) c
    ), '[]'::jsonb),
    'cards', coalesce((
      select jsonb_agg(card order by (card ->> 'position')::double precision, card ->> 'created_at')
      from (
        select jsonb_build_object(
          'id', x.id, 'column_id', x.column_id, 'title', x.title, 'body', x.body, 'fields', x.fields,
          'labels', to_jsonb(x.labels), 'due_date', x.due_date, 'checklist', x.checklist,
          'position', x.position, 'created_at', x.created_at, 'updated_at', x.updated_at,
          'is_mine', m.mine,
          'author_id', case when m.reveal then coalesce(x.author_student_id, x.author_teacher_id) end,
          'author_name', case when m.reveal then coalesce(st.name, tp.name) end,
          'author_number', case when m.reveal then st.student_number end,
          'author_role', case when m.reveal then case when x.author_teacher_id is not null then 'teacher' else 'student' end end,
          'can_edit', v_teacher or (m.mine and v_access = 'edit'),
          'attachments', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', a.id, 'type', a.type, 'name', a.name, 'storage_path', a.storage_path,
              'thumb_path', a.thumb_path, 'url', a.url, 'size', a.size, 'page_count', a.page_count,
              'preview', case when a.type = 'link' then (
                select jsonb_build_object('title', lp.title, 'description', lp.description,
                  'image_url', lp.image_url, 'site_name', lp.site_name, 'ok', lp.ok)
                from sb_link_previews lp where lp.url_hash = encode(sha256(convert_to(a.url, 'UTF8')), 'hex')
              ) end
            ) order by a.created_at)
            from sb_attachments a where a.card_id = x.id
          ), '[]'::jsonb)
        ) as card
        from sb_cards x
        left join students st on st.id = x.author_student_id
        left join teacher_profiles tp on tp.id = x.author_teacher_id
        -- 카드마다 가리기 모드 함수를 부르지 않고 join으로 한 번에 계산한다.
        -- 카드의 칼럼 → 그 칼럼의 보드를 따라가므로 함수와 결과가 같다(칼럼이 없으면 null).
        left join sb_columns hc on hc.id = x.column_id
        left join sb_boards hb on hb.id = hc.board_id
        join lateral (
          select case
                   when hc.id is null then null
                   when hb.kind = 'personal' or hb.revealed or not hc.hide_applies then 'off'
                   else hb.hide_mode end as mode,
                 (p_student is not null and x.author_student_id = p_student)
                   or (v_teacher and x.author_teacher_id = p_teacher) as mine
        ) h on true
        join lateral (
          select h.mine,
                 v_teacher or h.mine or h.mode = 'off' or x.author_teacher_id is not null as reveal
        ) m on true
        where x.board_id = p_board
          and (v_teacher or m.mine or x.author_teacher_id is not null or h.mode in ('off', 'anonymous'))
      ) s
    ), '[]'::jsonb),
    'criteria', case when v_teacher or v_show_criteria or v_peer_review then coalesce((
      select jsonb_agg(jsonb_build_object('id', cr.id, 'name', cr.name, 'description', cr.description,
                                          'levels', cr.levels) order by bc.position, cr.name)
      from sb_board_criteria bc join sb_criteria cr on cr.id = bc.criterion_id
      where bc.board_id = v_eval_board
    ), '[]'::jsonb) else '[]'::jsonb end,
    'my_evaluation', case when v_teacher then null else (
      select jsonb_build_object(
        'levels', e.levels, 'feedback', e.feedback, 'updated_at', e.updated_at,
        'criteria', coalesce((
          select jsonb_agg(jsonb_build_object('id', cr.id, 'name', cr.name, 'description', cr.description,
                                              'levels', cr.levels) order by bc.position, cr.name)
          from sb_criteria cr left join sb_board_criteria bc on bc.criterion_id = cr.id and bc.board_id = v_eval_board
          where e.levels ? cr.id::text
        ), '[]'::jsonb))
      from sb_evaluations e
      where e.board_id = v_eval_board and e.student_id = p_student and e.published
        and (v_board.kind = 'shared' or v_board.owner_student_id = p_student)
    ) end
  ) into v_result;
  return v_result;
end $$;
