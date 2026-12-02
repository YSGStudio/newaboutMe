-- 20261202_starboard_board_view_perf.sql 되돌리기 — 20261125_starboard.sql의 원래 정의로 돌린다.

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
        'effective_hide', public.sb_column_hide_mode(c.id),
        'hidden_count', case
          when not v_teacher and public.sb_column_hide_mode(c.id) = 'count'
          then (select count(*) from sb_cards x where x.column_id = c.id
                  and x.author_student_id is distinct from p_student and x.author_teacher_id is null)
          else 0 end
      ) order by c.position, c.id)
      from sb_columns c where c.board_id = p_board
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
        join lateral (
          select public.sb_column_hide_mode(x.column_id) as mode,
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
