-- 이번 주 나의 성장 — 기본 영역 5개 · 기본 행동 문항 20개
-- 행동 문장(statement)은 기획서 3-3 그대로, 목표 문장(goal_text, "~하기")은 기획서에 없어 새로 썼다(H2 확인 대상).
-- class_id가 NULL인 행이 기본 틀이다. 학급이 처음 쓰일 때 lib/growth/behaviors.ts가 그 학급 몫으로 복사하고,
-- 교사는 학급설정 > 나의 성장에서 학급 몫만 고친다. 이 기본 틀은 화면에서 고칠 수 없다.
-- 앞 파일(20261129_weekly_growth.sql)의 RLS deny-all이 이 두 테이블에도 그대로 적용된다.

insert into public.growth_categories (id, code, name, icon, sort_order) values
  (1, 'learning',        '학습과 참여',   '📚', 1),
  (2, 'self_management', '자기관리와 책임', '🗓️', 2),
  (3, 'communication',   '소통과 협력',   '🤝', 3),
  (4, 'challenge',       '성장과 도전',   '🚀', 4),
  (5, 'mind',            '마음과 생활',   '💗', 5)
on conflict (id) do nothing;

insert into public.growth_behaviors (class_id, template_id, category_id, statement, goal_text, sort_order)
select null, null, v.category_id, v.statement, v.goal_text, v.sort_order
from (values
  (1, '수업에 적극적으로 참여했어요.',               '수업에 적극적으로 참여하기',            1),
  (1, '궁금한 내용을 질문했어요.',                   '궁금한 내용 질문하기',                  2),
  (1, '나의 생각을 자신 있게 발표했어요.',           '내 생각을 자신 있게 발표하기',          3),
  (1, '배운 내용을 이해하려고 노력했어요.',          '배운 내용을 이해하려고 노력하기',       4),
  (2, '해야 할 일을 스스로 했어요.',                 '해야 할 일을 스스로 하기',              1),
  (2, '수업 과제를 끝까지 완성했어요.',              '수업 과제를 끝까지 완성하기',           2),
  (2, '시간과 준비물을 잘 관리했어요.',              '시간과 준비물을 잘 관리하기',           3),
  (2, '선생님이 말씀하시기 전에 해야 할 일을 했어요.', '말씀하시기 전에 해야 할 일 먼저 하기', 4),
  (3, '친구의 의견을 끝까지 들었어요.',              '친구의 의견을 끝까지 듣기',             1),
  (3, '친구와 서로 도우며 활동했어요.',              '친구와 서로 도우며 활동하기',           2),
  (3, '내가 맡은 역할을 충실히 했어요.',             '내가 맡은 역할을 충실히 하기',          3),
  (3, '나의 생각을 친구에게 잘 설명했어요.',         '내 생각을 친구에게 잘 설명하기',        4),
  (4, '어려운 일에도 포기하지 않았어요.',            '어려운 일에도 포기하지 않기',           1),
  (4, '새로운 방법에 도전했어요.',                   '새로운 방법에 도전하기',                2),
  (4, '부족한 점을 찾아 개선했어요.',                '부족한 점을 찾아 고쳐 보기',            3),
  (4, '선생님이나 친구의 조언을 받아들였어요.',      '선생님이나 친구의 조언 받아들이기',     4),
  (5, '친구에게 따뜻한 말을 했어요.',                '친구에게 따뜻한 말 하기',               1),
  (5, '나의 감정을 조절하려고 노력했어요.',          '내 감정을 조절하려고 노력하기',         2),
  (5, '다른 사람에게 감사함을 표현했어요.',          '다른 사람에게 고마운 마음 표현하기',    3),
  (5, '학교생활 규칙을 잘 지켰어요.',                '학교생활 규칙 잘 지키기',               4)
) as v(category_id, statement, goal_text, sort_order)
where not exists (select 1 from public.growth_behaviors where class_id is null);

-- 이 파일만 보고도 확인되도록 다시 적는다(멱등). 정책은 두지 않는다 = deny-all.
alter table public.growth_categories enable row level security;
alter table public.growth_behaviors enable row level security;
