/**
 * 기능 on/off 플래그.
 *
 * 코드와 데이터를 지우지 않고 화면에서만 내리고 싶을 때 씁니다.
 * 여기 값을 바꾸면 그대로 다시 켜지고 다시 내려갑니다.
 */

/**
 * 평가피드백(과정중심평가) — 켜짐(관리자 전용 보관 모드).
 *
 * 배움성찰이 이 기능을 이어받아 한동안 전체 화면에서 내려가 있었습니다.
 * 이제 새 자료를 입력하지는 않지만 이미 쌓인 자료를 계속 열어볼 수 있도록,
 * **관리자 계정과 그 관리자가 담임인 학급의 학생에게만** 탭을 다시 보여줍니다.
 * 일반·유료 교사와 그 학급 학생에게는 그대로 보이지 않습니다.
 *
 * **자료는 하나도 지우지 않았습니다.** eval_rubrics · eval_reports · eval_report_items ·
 * eval_report_images · eval_report_links · eval_reflections · eval_parent_comments
 * 테이블과 eval-images 버킷의 파일은 그대로 있고, API 라우트도 남아 있습니다.
 *
 * 참고: 성찰 뱃지 누적 횟수는 lib/badges.ts에서 평가피드백과 배움성찰을 합산하므로,
 * 탭이 보이지 않는 학생도 이미 받은 뱃지와 진행도는 그대로 유지됩니다.
 *
 * 되돌리려면 — 모두에게 열려면 EVAL_FEEDBACK_ADMIN_ONLY를 false로,
 * 다시 전체에서 내리려면 EVAL_FEEDBACK_ENABLED를 false로 바꿉니다.
 */
export const EVAL_FEEDBACK_ENABLED = true;

/** 평가피드백을 관리자 계정(과 그 학급 학생)에게만 보여줄지. @see EVAL_FEEDBACK_ENABLED */
export const EVAL_FEEDBACK_ADMIN_ONLY = true;

/**
 * 평가피드백을 볼 수 있는 역할인지 판단합니다.
 *
 * - 교사 화면 — 로그인한 교사의 role을 넘깁니다.
 * - 학생 화면 — 학급 담임(`classes.teacher_id`)의 role을 넘깁니다. `lib/eval-access.ts` 참고.
 *
 * 이 함수는 화면 노출 판단용입니다. 권한 확인의 1차 책임은 라우트에 있으므로
 * `app/api/eval/**`에서도 같은 조건을 다시 확인합니다.
 */
export function canSeeEvalFeedback(role: string | null | undefined): boolean {
  if (!EVAL_FEEDBACK_ENABLED) return false;
  if (!EVAL_FEEDBACK_ADMIN_ONLY) return true;
  return role === 'admin';
}

/**
 * 별빛보드 카드 체크리스트 — 화면에서만 내림 (2026-11-26)
 *
 * 왜 내렸나: 원본 클래스보드에서 옮겨 온 카드별 할 일 목록인데, 별빛로그 수업에서는 쓰지 않아
 * 카드 창을 단순하게 하려고 사용자 요청으로 감췄습니다.
 *
 * 감춘 곳: 카드 창(components/starboard/CardModal.tsx)의 체크리스트 칸,
 * 칸반 카드(components/starboard/Kanban.tsx) 아래의 "☑ 완료/전체" 표시.
 *
 * **자료는 지우지 않았습니다.** sb_cards.checklist 컬럼과 저장된 항목은 그대로이고,
 * 카드를 저장할 때도 기존 항목을 그대로 다시 보냅니다(지워지지 않음).
 *
 * 되돌리려면 — 이 값을 true로 바꿉니다.
 */
export const STARBOARD_CHECKLIST_ENABLED = false;

/**
 * 별빛보드 카드 라벨·마감일 — 화면에서만 내림 (2026-11-26)
 *
 * 왜 내렸나: 원본 클래스보드에서 옮겨 온 칸인데 수업에서 쓰지 않아, 카드 수정 화면을 단순하게 하려고
 * 사용자 요청으로 감췄습니다.
 *
 * 감춘 곳: 카드 수정 화면의 "라벨(쉼표로 구분)"·"마감일" 칸, 카드 읽기 화면과 칸반 카드의 라벨 칩·"마감 날짜" 표시
 * (components/starboard/CardModal.tsx, Kanban.tsx).
 *
 * **자료는 지우지 않았습니다.** sb_cards.labels · due_date 컬럼과 저장된 값은 그대로이고,
 * 카드를 저장할 때도 기존 값을 그대로 다시 보냅니다(지워지지 않음).
 *
 * 되돌리려면 — 이 값을 true로 바꿉니다.
 */
export const STARBOARD_CARD_LABELS_DUE_ENABLED = false;

/**
 * 별빛보드 — 학생 화면에서 내림 (2026-12-06)
 *
 * 왜 내렸나: 수업 중 반 전체가 별빛보드를 함께 쓰면 카드 하나가 바뀔 때마다 모든 학생 화면이
 * 보드를 다시 받아 Supabase 컴퓨트가 포화되고(2026-12-03·12-04), 학생 로그인까지 함께 멈췄다.
 * 근본 대책(변경 내용을 방송에 실어 다시 받기 없애기, 컴퓨트 상향)이 정해질 때까지 사용자 요청으로 내렸다.
 *
 * 내린 곳: 학생 화면(app/student/page.tsx)의 `별빛보드` 탭, 학생 세션으로 부르는 `/api/starboard/**` 전부(403).
 * 라우트에서도 막는다 — 탭만 감추면 라우트는 열려 있다(CLAUDE.md RLS 섹션과 같은 이유).
 *
 * 그대로인 것: sb_* 테이블·Storage·카드와 평가 기록. 배움성찰 결과물에 붙인 작업장 근거(StarboardEvidence)는
 * 배움성찰 라우트를 거치므로 이 플래그와 상관없이 그대로 보인다.
 *
 * 되돌리려면 — 이 값을 true로 바꿉니다.
 */
export const STARBOARD_STUDENT_ENABLED = false;

/**
 * 별빛보드 — 교사는 읽기만 (2026-12-06)
 *
 * 왜: STARBOARD_STUDENT_ENABLED와 같은 때 사용자 요청으로. 교사는 지금까지 쌓인 프로젝트·카드·평가를 열어 볼 수만 있다.
 *
 * 막은 곳: 교사 별빛보드 화면의 만들기·고치기·지우기·옮기기·설정·평가 저장 버튼(components/starboard/*, useSb().readOnly),
 * 교사 세션으로 부르는 `/api/starboard/**`의 쓰기 요청(GET이 아닌 요청, 단 읽기용 POST인 counts·signed-urls는 허용 — 403).
 *
 * 막지 않은 것: 배움성찰에서 교사가 성취수준·피드백을 저장할 때 연결된 작업장 평가에 따라 적는 미러
 * (lib/starboard/learning-sync.ts의 mirrorQuietly). 배움성찰 기능이고, 막으면 두 화면의 평가가 서로 어긋난다.
 *
 * 되돌리려면 — 이 값을 false로 바꿉니다.
 */
export const STARBOARD_TEACHER_READ_ONLY = true;

/**
 * 성장리포트의 AI 분석 — 내림 (2026-12-24)
 *
 * 왜 내렸나: 사용자 요청. AI 감정 패턴 분석은 학부모용 기록집(BookletModal)에서만 쓴다.
 *
 * 내린 곳: 성장리포트(components/teacher/StatsDashboard.tsx)의 "전체 분석하기"·개별 AI 성장 리포트(홀란드 포함)·
 * PDF의 AI 부분, 그리고 라우트 `/api/ai/growth-report/**`·`/api/ai/holland-report/**`(403).
 *
 * 그대로인 것: 저장된 분석 결과(ai_growth_reports 등), 학부모용 기록집의 감정 분석, `AI생성` 탭.
 *
 * 되돌리려면 — 이 값을 true로 바꿉니다.
 */
export const GROWTH_REPORT_AI_ENABLED: boolean = false;
