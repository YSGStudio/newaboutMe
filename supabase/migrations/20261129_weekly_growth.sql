-- 이번 주 나의 성장(주간 성장) 1단계 — 스키마 + RLS
-- PRD: .dev/thisweek/prd (12).md
-- 되돌리기: 20261129_weekly_growth_down.sql (주간 성장 데이터를 모두 지운다)
--
-- PRD와 다른 점 (저장소 확인 결과, CLAUDE.md 우선):
-- - 사용자 테이블은 profiles가 아니라 students(학생) · teacher_profiles(교사) · classes(학급)다.
--   student_id → students.id, class_id → classes.id.
-- - 학생은 Supabase Auth 사용자가 아니어서 auth.uid()가 항상 NULL이다. PRD의 "학생 본인만" RLS 정책은
--   표현할 수 없으므로 만들지 않는다. 권한 확인은 라우트(lib/growth/access.ts)가 맡는다.
-- - 행동 문항은 학급별로 교사가 고칠 수 있다(사용자 추가 요청). class_id가 NULL인 20행이 기본 틀이고,
--   학급이 처음 쓰일 때 그 학급 몫으로 복사한다(template_id로 원본을 기억, (class_id, template_id) 유일).
-- - 기능은 학급별 스위치 classes.growth_enabled로 켠다(기본 꺼짐).
--
-- ── RLS 결론 (이 파일의 모든 새 테이블, CLAUDE.md 규칙 3) ──
-- | 동작   | 결론                        |
-- | SELECT | deny-all (라우트에서 처리)  |
-- | INSERT | deny-all (라우트에서 처리)  |
-- | UPDATE | deny-all (라우트에서 처리)  |
-- | DELETE | deny-all (라우트에서 처리)  |
-- 앱은 service role로만 접근한다(RLS 우회). 정책을 두지 않아 anon 키 경로는 닫혀 있다.
-- growth_categories·growth_behaviors도 같다 — 학생·교사 화면은 라우트를 거쳐 읽는다.
-- 교사용 permissive 정책(auth.uid() = classes.teacher_id)도 2단계 대시보드가 라우트로 읽으므로 두지 않는다.

-- ─────────────────────────────────────────────
-- 학급 스위치
-- ─────────────────────────────────────────────

alter table public.classes add column if not exists growth_enabled boolean not null default false;

-- ─────────────────────────────────────────────
-- 영역 · 행동 문항
-- ─────────────────────────────────────────────

create table public.growth_categories (
  id smallint primary key,
  code text not null unique,
  name text not null,
  icon text not null,
  sort_order smallint not null
);

create table public.growth_behaviors (
  id uuid primary key default gen_random_uuid(),
  -- NULL이면 기본 틀(시드 20행). 값이 있으면 그 학급 몫.
  class_id uuid references public.classes (id) on delete cascade,
  -- 학급 몫이 어느 기본 문항에서 복사됐는지. 교사가 새로 추가한 문항은 NULL.
  template_id uuid references public.growth_behaviors (id) on delete set null,
  category_id smallint not null references public.growth_categories (id),
  statement text not null check (char_length(btrim(statement)) between 1 and 80),
  goal_text text not null check (char_length(btrim(goal_text)) between 1 and 50),
  sort_order int not null default 0,
  is_active boolean not null default true,
  -- 교사가 지운 문항. 지난 응답이 이 행을 가리키므로 행은 남긴다.
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (class_id is not null or template_id is null)
);
create index growth_behaviors_class_idx on public.growth_behaviors (class_id, category_id, sort_order);
-- 같은 학급에서 기본 문항 복사가 동시에 일어나도 한 번만 들어가게 한다(insert ... on conflict do nothing).
create unique index growth_behaviors_class_template_uniq on public.growth_behaviors (class_id, template_id);

-- ─────────────────────────────────────────────
-- 주간 기록
-- ─────────────────────────────────────────────

create table public.weekly_growth (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  class_id uuid not null references public.classes (id) on delete cascade,
  -- 주차 키 = 그 주 월요일(Asia/Seoul). lib/growth/week.ts의 getWeekStart와 같은 값.
  week_start date not null check (extract(isodow from week_start) = 1),
  status text not null default 'goals_set' check (status in ('goals_set', 'reflecting', 'completed')),
  current_step smallint not null default 1 check (current_step between 1 and 4),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, week_start)
);
create index weekly_growth_class_week_idx on public.weekly_growth (class_id, week_start);

create table public.weekly_goals (
  id uuid primary key default gen_random_uuid(),
  weekly_growth_id uuid not null references public.weekly_growth (id) on delete cascade,
  behavior_id uuid references public.growth_behaviors (id) on delete set null,
  goal_text text not null check (char_length(btrim(goal_text)) between 1 and 50),
  source text not null check (source in ('recommended', 'custom', 'repeat_last_week', 'carried_from_reflection')),
  sort_order smallint not null default 0,
  self_check text check (self_check in ('well', 'some', 'try_more', 'no_chance')),
  created_at timestamptz not null default now()
);
create index weekly_goals_growth_idx on public.weekly_goals (weekly_growth_id, sort_order);

create table public.weekly_behavior_responses (
  weekly_growth_id uuid not null references public.weekly_growth (id) on delete cascade,
  behavior_id uuid not null references public.growth_behaviors (id) on delete cascade,
  -- 미응답은 행이 없는 상태로 둔다(rarely와 구분).
  response text not null check (response in ('often', 'sometimes', 'rarely', 'no_chance')),
  updated_at timestamptz not null default now(),
  primary key (weekly_growth_id, behavior_id)
);

create table public.weekly_reflections (
  weekly_growth_id uuid primary key references public.weekly_growth (id) on delete cascade,
  best_action text not null default '' check (char_length(best_action) <= 300),
  improve_action text not null default '' check (char_length(improve_action) <= 300),
  next_action text not null default '' check (char_length(next_action) <= 300),
  updated_at timestamptz not null default now()
);

-- ─────────────────────────────────────────────
-- 트리거
-- ─────────────────────────────────────────────

-- 주당 목표는 최대 3개. 라우트도 검증하지만 마지막 보장은 DB가 한다.
create or replace function public.weekly_goals_limit()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if (select count(*) from public.weekly_goals where weekly_growth_id = new.weekly_growth_id) >= 3 then
    -- P0001(기본값)로 내면 lib/api-error.ts가 문구를 그대로 학생에게 보여 준다.
    raise exception '목표는 3개까지 정할 수 있어요.';
  end if;
  return new;
end;
$$;

create trigger weekly_goals_limit_trg
  before insert on public.weekly_goals
  for each row execute function public.weekly_goals_limit();

create or replace function public.growth_touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger growth_behaviors_touch before update on public.growth_behaviors
  for each row execute function public.growth_touch_updated_at();
create trigger weekly_growth_touch before update on public.weekly_growth
  for each row execute function public.growth_touch_updated_at();

-- ─────────────────────────────────────────────
-- RLS (위 결론 표: 정책 없음 = deny-all)
-- ─────────────────────────────────────────────

alter table public.growth_categories enable row level security;
alter table public.growth_behaviors enable row level security;
alter table public.weekly_growth enable row level security;
alter table public.weekly_goals enable row level security;
alter table public.weekly_behavior_responses enable row level security;
alter table public.weekly_reflections enable row level security;

-- 트리거 함수는 직접 호출할 일이 없다.
revoke execute on function public.weekly_goals_limit() from public, anon, authenticated;
revoke execute on function public.growth_touch_updated_at() from public, anon, authenticated;
