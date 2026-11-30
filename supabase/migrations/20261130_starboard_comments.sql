-- 별빛보드 카드 댓글 (2026-11-30 사용자 요청)
-- 되돌리기: 20261130_starboard_comments_down.sql (댓글을 모두 지운다)
--
-- * 교사가 작업장 머리의 💬 아이콘으로 학생 댓글을 켜고 끈다(sb_boards.comments_enabled, 기본 꺼짐).
--   학생 개인 보드는 부모 작업장의 설정을 따른다. 교사는 꺼져 있어도 댓글을 쓸 수 있다(라우트에서 판단).
-- * 댓글은 쓰고 지우기만 한다(수정 없음). 학생은 자기 댓글만, 담임 교사는 모든 댓글을 지운다.
-- * 학생 댓글은 라우트가 간단 검사 + AI 검사(욕설·비방·의미 없는 반복)를 통과해야 저장된다.
--
-- ── RLS 결론 (sb_comments, CLAUDE.md 규칙 3) ──
-- | 동작   | 결론                        |
-- | SELECT | deny-all (라우트에서 처리)  |
-- | INSERT | deny-all (라우트에서 처리)  |
-- | UPDATE | deny-all (수정 기능 없음)   |
-- | DELETE | deny-all (라우트에서 처리)  |
-- 학생은 auth.uid()가 NULL이라 정책으로 표현할 수 없다. 앱은 service role로만 접근하고, 읽기 판정은
-- 아래 sb_get_board_comments가 카드 읽기 규칙(sb_can_read_card)과 가리기 규칙을 그대로 적용한다.

alter table public.sb_boards add column if not exists comments_enabled boolean not null default false;

create table public.sb_comments (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.sb_cards (id) on delete cascade,
  board_id uuid not null references public.sb_boards (id) on delete cascade,
  author_teacher_id uuid references public.teacher_profiles (id) on delete cascade,
  author_student_id uuid references public.students (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 300),
  created_at timestamptz not null default now(),
  check (num_nonnulls(author_teacher_id, author_student_id) = 1)
);
create index sb_comments_card_idx on public.sb_comments (card_id, created_at);
create index sb_comments_board_idx on public.sb_comments (board_id);
create index sb_comments_author_student_idx on public.sb_comments (author_student_id);

alter table public.sb_comments enable row level security;

-- 카드와 같은 작업장인지 확인하고, 다른 사용자 화면에 변경 신호를 남긴다
create or replace function public.sb_comments_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from sb_cards where id = new.card_id and board_id = new.board_id) then
    raise exception 'comment board must match card board' using errcode = '23514';
  end if;
  return new;
end $$;

create trigger sb_comments_before before insert or update on public.sb_comments
for each row execute function public.sb_comments_before();

create or replace function public.sb_comments_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform sb_touch_board(coalesce(new.board_id, old.board_id), 'content');
  return null;
end $$;

create trigger sb_comments_after after insert or delete on public.sb_comments
for each row execute function public.sb_comments_after();

-- 작업장의 카드별 댓글. 읽을 수 없는 카드(가리기 '숨김'·'개수만'의 남의 카드)의 댓글은 담지 않고,
-- 작성자 공개는 카드와 같은 규칙을 쓴다: 교사·내 댓글·교사 댓글·가리기 끔 섹션이면 이름을 보인다.
create or replace function public.sb_get_board_comments(p_board uuid, p_teacher uuid, p_student uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(card_id, list), '{}'::jsonb)
  from (
    select c.card_id,
           jsonb_agg(jsonb_build_object(
             'id', c.id,
             'body', c.body,
             'created_at', c.created_at,
             'is_mine', m.mine,
             'author_role', case when c.author_teacher_id is not null then 'teacher' else 'student' end,
             'author_id', case when m.reveal then coalesce(c.author_student_id, c.author_teacher_id) end,
             'author_name', case when m.reveal then coalesce(st.name, tp.name) end,
             'can_delete', m.teacher or m.mine
           ) order by c.created_at, c.id) as list
    from sb_comments c
    join sb_cards x on x.id = c.card_id
    left join students st on st.id = c.author_student_id
    left join teacher_profiles tp on tp.id = c.author_teacher_id
    join lateral (
      select public.sb_is_board_teacher(c.board_id, p_teacher) as teacher,
             (p_student is not null and c.author_student_id = p_student)
               or (p_teacher is not null and c.author_teacher_id = p_teacher) as mine
    ) t on true
    join lateral (
      select t.teacher, t.mine,
             t.teacher or t.mine or c.author_teacher_id is not null
               or public.sb_column_hide_mode(x.column_id) = 'off' as reveal
    ) m on true
    where c.board_id = p_board
      and public.sb_can_read_card(c.card_id, p_teacher, p_student)
    group by c.card_id
  ) s
$$;

revoke execute on function public.sb_comments_before() from public, anon, authenticated;
revoke execute on function public.sb_comments_after() from public, anon, authenticated;
revoke execute on function public.sb_get_board_comments(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.sb_get_board_comments(uuid, uuid, uuid) to service_role;
