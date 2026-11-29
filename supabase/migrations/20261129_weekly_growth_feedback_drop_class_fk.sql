-- 장애 수정(2026-11-29): 학생 로그인 직후 모든 학생 API가 401
--
-- 원인: weekly_growth_feedback이 students·classes 양쪽을 FK로 가리키고, 그 두 열이 모두 PK에 들어 있어
-- PostgREST가 이 테이블을 students↔classes 다대다 "중간 테이블"로 인식했다.
-- 그러자 앱 곳곳의 students(... classes(...)) 임베드(학생 세션 확인 lib/student-session.ts 포함)가
-- PGRST201 "more than one relationship was found"로 실패했고, 세션 확인 실패가 401로 나갔다.
--
-- 수정: class_id → classes FK를 뺀다(열은 그대로). 학생이 지워지면 student_id FK cascade로 행도 지워지고,
-- 학급 삭제는 학생 삭제로 이어지므로 정리 동작은 같다. 권한 확인은 원래도 라우트가 한다(RLS deny-all 그대로).
--
-- 교훈: students와 classes를 함께 FK로 가리키는 새 테이블은 두 FK 열을 PK(또는 PK의 일부)로 같이 두지 않는다.
alter table public.weekly_growth_feedback drop constraint if exists weekly_growth_feedback_class_id_fkey;
notify pgrst, 'reload schema';

-- RLS: 이 테이블은 20261129_weekly_growth_feedback.sql에서 켜 두었고 정책은 없다(deny-all). 다시 적는다(멱등).
alter table public.weekly_growth_feedback enable row level security;
