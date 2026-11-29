-- AI 성장 리포트에 "성장로그 인사이트"(② 지금의 모습)를 저장한다.
-- 성장로그(주간 행동 자기평가·성찰일기)를 AI 입력에 넣으면서 결과 칸이 하나 늘었다.
-- 기록이 없는 학생·통합 이전 분석은 NULL이다. 되돌리기: 20261129_ai_growth_reports_growth_log_down.sql
ALTER TABLE ai_growth_reports
  ADD COLUMN IF NOT EXISTS growth_log_insight TEXT;

-- RLS
-- ai_growth_reports는 20260629_ai_growth_reports.sql에서 RLS가 켜져 있고 정책은 없다(deny-all 의도).
-- 컬럼 추가는 이 결론을 바꾸지 않는다. 이 파일만 보고도 확인되도록 다시 적는다(멱등).
--   SELECT / INSERT / UPDATE / DELETE — deny-all (라우트에서 requireTeacherStudent 후 service role)
ALTER TABLE ai_growth_reports ENABLE ROW LEVEL SECURITY;
