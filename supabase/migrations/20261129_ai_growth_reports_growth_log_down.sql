-- 20261129_ai_growth_reports_growth_log.sql 되돌리기 — 저장된 성장로그 인사이트가 지워진다.
ALTER TABLE ai_growth_reports DROP COLUMN IF EXISTS growth_log_insight;
