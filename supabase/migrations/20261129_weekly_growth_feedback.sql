-- 학생의 기록 작성 여부와 관계없이 학생·학급·주차마다 피드백 한 건을 저장한다.
begin;

create table if not exists public.weekly_growth_feedback (
  student_id uuid not null references public.students(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  feedback text not null check (char_length(btrim(feedback)) between 1 and 1000),
  primary key (class_id, week_start, student_id)
);

create index if not exists weekly_growth_feedback_student_idx
  on public.weekly_growth_feedback (student_id, class_id, week_start);

-- SELECT / INSERT / UPDATE / DELETE 모두 deny-all. 소유권을 확인한 서버 라우트만 접근한다.
alter table public.weekly_growth_feedback enable row level security;

commit;
