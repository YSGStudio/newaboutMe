-- 20261129_weekly_growth.sql · 20261129_weekly_growth_seed.sql 되돌리기
-- 주의: 주간 성장 기록(목표·행동 응답·성찰일기)과 학급별 문항 설정을 모두 지운다. 먼저 백업한다.
drop table if exists public.weekly_reflections;
drop table if exists public.weekly_behavior_responses;
drop table if exists public.weekly_goals;
drop table if exists public.weekly_growth;
drop table if exists public.growth_behaviors;
drop table if exists public.growth_categories;
drop function if exists public.weekly_goals_limit();
drop function if exists public.growth_touch_updated_at();
alter table public.classes drop column if exists growth_enabled;
