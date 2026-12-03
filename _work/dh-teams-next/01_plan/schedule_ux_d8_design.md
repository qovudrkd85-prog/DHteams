# 일정 관리 구조 + 지구별 주간 할 일(D8~) 설계서 (11-11, Fable 설계 / Opus 구현)

- 기준: 코드·SQL 파일만 읽음(화면 미실행, DB 미접속). 줄번호는 11-11 현재(D1 반영된 상태) 파일 기준 — D2~D7 이 끝나면 밀리므로 **적어 둔 앵커 글자로 grep 해서 위치를 다시 잡을 것**.
- 전제: `multiuser_design.md` D1~D7 완료 상태 위에 얹는다(D3 `schedule-view.ts`·expandedDay·showDone, D4 30초 갱신·mutating ref, D6 `updated_at`·`ScheduleConflictError` 를 그대로 씀). D1~D7 은 바꾸지 않는다.
- 감사(`schedule_sharing_audit.md`) 내용은 되풀이하지 않고 번호만 인용.
- 범위 밖: office.tsx, world-art.tsx, healing/*.

## 0. 먼저 결론 (팀장 추천안과 다른 점 3개)

| 팀장 추천 | 판정 | 근거 |
|---|---|---|
| D8 = schedules 위의 보기, 새 표 없음 | **유지(조건부)** — 새 표는 안 만들되 schedules 에 칼럼 2개(`kind`, `sort_order`) 추가 | 사장 추가 요구("/" 블록: 제목·텍스트·글머리·번호)는 일정이 아님. 그래도 한 날짜 칸 안에서 할 일과 섞여 순서대로 놓여야 하고 "/"로 종류를 바꿔야 함 → 표가 둘이면 순서 합치기·종류 바꾸기가 삭제+추가 2번(중간 실패 시 줄 사라짐). 한 표면 PATCH 1번, RLS·휴지통·D4 갱신·D6 충돌 검사 전부 재사용 |
| [월\|주] 토글을 "이번 달 할 일" 안에 | **변경** — 맨 위 머리줄(월 이동 단추 줄)에 두고 **달력 격자 자리**를 주간판으로 바꿈 | "이번 달 할 일"은 6주 격자(칸 min-h-24 ×6 ≈ 600px, schedule-calendar.tsx:274)와 월 주요사항(:350) 아래(:353)에 있음 → 주간판을 주로 쓰는 사람은 들어올 때마다 스크롤. 머리줄 토글도 새 탭·입구·상시 단추가 아님(기존 줄 안 2칸 토글) [확인함] |
| 하루 5건 + "+n건" | **안 함** → 완료 접기 + 칸 안 스크롤 | 블록형은 "제목 → 그 아래 항목" 묶음이라 5줄에서 자르면 제목만 남고 내용이 숨음. 대신 완료한 할 일은 주 단위로 접고(D3 showDone 재사용), PC 는 칸 max-h + 스크롤 |
| 작은 등록자 이름 | **변경** → 담당(assignee) 이름 | schedules 에 등록자 칼럼이 없음(schema-schedules.sql:6-16, types.ts:87-98). 있는 건 자유 입력 담당뿐 [확인함] |
| D4 30초 갱신·D6 충돌 재사용, 폰 = 요일 세로 쌓기 | 유지 | — |

## A. 사용자 입장 걸어보기

### A1. 팀장 — 팀 전체 한눈에
- 여는 곳: 허브 `/` → 팀 달력이 바로 보임(0번 클릭). 과업별은 범례 칩 1번(department-calendar.tsx:536-546), 사람별은 등록자 선택 2번(:569-587) [확인함].
- 빠진 것·헷갈리는 것
  1. 주 단위가 없음. 달력은 월 격자, "이달 과업 일정"도 월 전체(month-deadline-list.tsx:38-110) [확인함, 감사 ③].
  2. "이달 과업 일정" 줄에 **담당 이름이 안 나옴** — 날짜·제목·D-n 만(month-deadline-list.tsx:84-106). 누가 하는지 보려면 날짜를 눌러 아래 목록까지 내려가야 함 [확인함].
  3. 사람별 필터가 담당 빈칸을 숨김(project-deadlines.ts:77-87, 감사 ②). 날짜 칸에서 빨리 붙인 일정은 담당이 비기 쉬워 사람별로 보면 빠짐 [확인함 코드 / 실사용 빈도 모름].
  4. 과업 달력에 붙인 건 전부 "과업 마감" 칩으로 팀 달력에 올라옴(종류 구분 없음, project-deadlines.ts:54-60). 메모성 줄을 적을 곳이 월 주요사항뿐 [확인함].

### A2. 팀원 — 여러 과업에 걸친 내 한 주
- 여는 곳: 허브 → 등록자 "내 일정" 선택(2번) → 월 달력 + 이달 과업 일정. 완료 체크는 날짜 선택 → 아래 목록 → 과업 링크(deadline-items.tsx:41) → 과업 달력에서 체크 = 3~4번 [확인함].
- 빠진 것
  1. "내 일정" 선택이 새로고침·재방문마다 풀림(department-calendar.tsx:132 `useState("all")`) [확인함].
  2. 이번 주만 보는 방법 없음(A1-1 과 같음).
  3. 이름이 담당 칸 글자와 정확히 같아야 내 것으로 잡힘(project-deadlines.ts:84, 감사 D "이름 일치 의존") [확인함].
  4. 팀 달력에서 바로 완료 체크 불가 — 의도된 규칙("수정은 과업 화면 한 곳", project-deadlines.ts:5-6). 유지.

### A3. 과업 담당 — 한 지구의 한 주
- 여는 곳: 허브 과업 목록 클릭 1번 → `/projects/<id>?view=schedule`(page.tsx 과업 링크) → 과업 달력.
- 할 일 1건 추가 = 날짜 칸 클릭 → 창에서 제목 입력 → 저장 = 3동작, 5건이면 15동작(schedule-calendar.tsx:279, 419-519) [확인함].
- 빠진 것
  1. 주간 보기 없음. "이번 달 할 일"은 날짜 구분 없는 카드 나열(:366-411; D3 뒤에도 날짜순 목록일 뿐 요일 칸 아님) [확인함].
  2. 하루 안 순서를 못 정함 — 만든 순서 고정(queries.ts:231-232 due_date, created_at) [확인함].
  3. 제목·설명 줄 같은 "일정 아닌 글"을 날짜에 적을 수 없음(A1-4).
  4. 달력은 일요일 시작(schedule-calendar.tsx:25, :50), 사장 요구 주간판은 월~일 → 두 보기의 주 시작이 다름. 주간판만 월요일 시작, 월 격자는 안 바꿈(가정, D-5).

## B. 구조 추천 (하나)

```
허브 /  ─ 팀 달력(월)            : 팀 일정 + 모든 과업의 "할 일" 줄(읽기 전용)   ← 전체를 보는 곳
          └ 이달 과업 일정 [이달|이번 주] 접힘 목록 : 과업별 묶음 + 담당 이름   ← 팀장·팀원의 "이번 주"
          └ 등록자 "내 일정"(기억됨)                 : 위 둘을 내 것만으로       ← "내 일정" = 필터, 화면 아님
과업 화면 ─ 00_업무일정 머리줄 [월|주]
          ├ 월: 달력 격자 + 월 주요사항 + 이번 달 할 일 (D1~D7 그대로)
          └ 주: 월~일 7칸 주간판(할 일·제목·텍스트·글머리·번호) + 월 주요사항   ← 적고 고치는 곳
```
원칙: **적는 곳은 과업 화면 하나, 팀 달력은 모아 보는 곳.** 주간판의 "할 일" 줄 = schedules 행 그대로라 월 격자·팀 달력에 자동으로 나옴. 제목·텍스트·글머리·번호 줄은 주간판에서만 보임.

| 항목 | 판정 | 이유 |
|---|---|---|
| 과업 화면 [월\|주] 토글 + 주간판(할 일) — D8 | **한다** | 사장 요청. DB 없이 바로 가능 |
| schedules `kind`·`sort_order` + 달력 거름 — D9 | **한다** | 블록 요구의 바탕. 화면보다 먼저 배포해 옛 탭 오염 창을 줄임 |
| 블록 종류 표시 + Markdown 단축 + 줄 사이 끼워 넣기 — D10 | **한다** | 사장 "기능들을 살려야" |
| "/" 블록 메뉴(↑↓ Enter Esc, 글자 거름) — D11 | **한다** | 사장 화면 캡처 요구 |
| 팀 달력 "이번 주" 토글·담당 이름·"내 일정" 기억·빠른 추가 담당 자동 — D12 | **한다** | A1-1·2·3, A2-1·2 를 새 화면 없이 해결 |
| "내 일정" 전용 화면/탭 | **안 함** | 입구 추가 금지. 필터 기억 + 이번 주 토글로 충분 |
| 팀 달력 자체의 주간 격자 | **보류** | 이번 주 목록으로 대부분 해결. 쓰고도 부족하면 그때 |
| 팀 달력에서 바로 완료 체크 | **안 함** | "수정은 과업 화면 한 곳" 규칙 유지(동시 수정 지점이 늘어남) |
| 줄 순서 바꾸기 Alt+↑/↓ | **보류** | sort_order 가 있어 PATCH 2번이면 되지만 필수 아님. D11 뒤 사장이 원하면 |
| 줄 끌어 옮기기(요일·주 사이) | **보류** | 터치·스크롤·충돌 처리 큼. 날짜 바꾸기는 줄 상세 창에 날짜 칸 추가가 더 쌈(원하면 별도) |
| 들여쓰기(하위 항목), 제목4, AI 노트, HTML 임베드, 토글·콜아웃 | **안 함** | 범위 밖. 들여쓰기는 칼럼·정렬 규칙이 하나 더 필요 |
| 등록자(created_by) 칼럼 추가 | **보류** | 담당 자동 채움(D12)으로 "누구 것" 해결. 위조 방지까지 필요해지면 D7 방식 트리거로 |
| 알림·realtime | **안 함(기록만)** | 감사 D 그대로 |

### 자료 구조 결정: schedules 에 칼럼 2개 (새 표 아님)
- `kind text not null default 'todo'` — todo / text / h1 / h2 / h3 / bullet / number. 기존 행은 전부 todo.
- `sort_order double precision not null default 0` — 한 (과업, 날짜) 안 순서. 정렬 = sort_order, created_at. 기존 행은 0 이라 지금 순서(만든 순) 유지. 맨 아래 추가 = 그 날 최대값+1, 사이 추가 = 앞뒤 값의 가운데.
- 번호 목록의 숫자는 저장 안 함 — 화면에서 연속된 number 줄을 1부터 셈(동시 추가에도 안 꼬임).
- 달력 오염 막기: 팀 달력 조회에 `kind = 'todo'` 조건(서버), 과업 월 격자·이번 달 할 일·"남은 일" 수는 화면에서 todo 만. 
- 새 표 안과 비교: 새 표는 "옛 화면이 블록을 일정으로 잘못 보는 일"이 구조적으로 없지만, 순서 합치기·종류 바꾸기 2단 저장·RLS/트리거/휴지통/충돌 검사 새로 만들기(D7 크기)가 든다. 한 표의 약점(새로고침 안 한 옛 탭이 제목 줄을 마감 칩으로 봄)은 **D9(거름) 먼저 배포 → D10(블록 만들기) 나중 배포** 순서로 "D9 배포 전부터 열려 있던 탭"으로만 줄어들고, 자료 손상이 아니라 표시 문제.
- 칼럼 없을 때 후퇴: 주간판은 할 일만(D8 동작), "/" 메뉴·단축 꺼짐, 저장 본문에 kind·sort_order 를 넣지 않음.

### 주간판 화면
```
00_업무일정  남은 일 7건  [팀 달력에서 보기]            [월|주]  ‹  11월 9일~15일  ›  [이번 주]
┌ 월 9 ─────┬ 화 10 ────┬ 수 11(오늘) ┬ 목 12 ┬ 금 13 ┬ 토 14 ┬ 일 15 ┐
│ 현장조사    │ ☐ 수문자료 │ 보고서       │       │       │       │       │   ← h2
│ ☐ 측량 김민수│   요청 이지은│ • 목차 확정  │       │       │       │       │   ← 할 일 / 글머리
│ ☑ 차량 예약 │           │ 1. 초안      │       │       │       │       │   ← 번호
│ [+ 추가, /] │ [+ 추가, /]│ [+ 추가, /]  │  …    │       │       │       │
└───────────┴───────────┴─────────────┴───────┴───────┴───────┴───────┘
완료 3건 보기 · 함께 쓰는 일정 · 30초마다 자동 갱신
```
- 폰(sm 미만): 요일 7개를 세로로 쌓음, 오늘 칸으로 자동 스크롤, 줄 높이 40px 이상. PC: 7칸 격자, 칸 `max-h-[28rem] overflow-y-auto`.
- 토글 값은 localStorage `dh-teams:schedule-view`(month|week) 에 기억. 기본 month → 기존 시험 영향 없음.
- 주 이동은 주간판 전용 상태(weekStart). 주 모드에서 월 주요사항은 그 주 월요일이 속한 달. "이번 달 할 일" 목록은 주 모드에서 숨김(중복).
- 줄 표시: 할 일 = 체크박스 + 제목 + 담당 이름(text-[11px], 있을 때만) + 색 테두리 / h1·h2·h3 = 굵기·크기만 다름 / bullet "•" / number "n." / text 그대로. 완료 = 취소선, 지난 미완료 = D3 `isOverdue` 표시 재사용.

### 키보드 동작 (줄 = 한 줄 입력칸. contentEditable 안 씀 — 한글 입력·시험이 단순)
| 위치 | 키 | 동작 |
|---|---|---|
| 요일 맨 아래 추가칸 | 글자 + Enter | 지금 종류(기본 할 일)로 줄 추가, 추가칸 비우고 포커스 유지. 종류는 할 일·글머리·번호면 이어감, 제목·텍스트면 할 일로 돌아감 |
| 추가칸(빈칸) | Enter 또는 Backspace | 종류가 할 일이 아니면 할 일로 되돌림. 그 외 아무 일 없음 |
| 추가칸·수정칸 맨 앞 | `# ` `## ` `### ` `- `(`* `) `1. ` `[] `(`[ ] `) | 그 글자를 지우고 종류를 h1/h2/h3/bullet/number/todo 로 바꿈(D10) |
| 빈 추가칸·빈 수정칸 | `/` | 블록 메뉴 열림. 이어 친 글자로 거름(`/제목`, `/할`, 영문 별칭 h1·todo·text·bullet·num). ↑↓ 이동(끝에서 돌아감), Enter 선택(종류 바뀌고 `/글자` 지움), Esc 닫음(글자는 남김), 맞는 항목 0개면 자동 닫힘(D11) |
| 줄 글자 클릭 | — | 그 줄이 수정칸으로. 수정 중에만 줄 끝에 [상세][휴지통] 아이콘(할 일만 상세 = 기존 창: 담당·메모·색) |
| 수정칸 | Enter | 저장. D10 부터는 바로 아래에 새 빈 줄 초안(같은 요일, 앞뒤 가운데 sort_order) |
| 수정칸 | Esc / blur | 취소 / 저장 |
| 수정칸(빈칸) | Backspace 또는 Enter | 줄 삭제(deleted_at) + 토스트 "되돌리기" |
| 모든 Enter·↑↓ | 한글 조합 중(`isComposing`) | 무시 — 안 하면 한글 마지막 글자가 두 번 들어가거나 줄이 2개 생김 |

### 10~20명 동시 사용
- 줄 = 행이라 같은 줄을 동시에 고칠 때만 충돌. 수정 저장은 D6 `updateSchedule(id, patch, updated_at)` → 충돌 시 D6 토스트 문구, 내 입력 유지, 줄은 동료 내용으로 갱신. 완료 체크는 D6 대로 조건 없이 저장 후 돌아온 행으로 교체.
- 30초+포커스 갱신(D4): 추가칸·수정칸 글자는 목록과 별도 상태라 갱신이 지우지 않음. 갱신을 건너뛰는 조건은 D4 그대로(`mutating>0`, 상세 창 열림).
- 둘이 같은 날 맨 아래에 동시에 추가 → sort_order 같음 → created_at 으로 순서 결정(둘 다 남음). 수정 중인 줄을 동료가 지움 → D6 "삭제된 일정입니다".
- 팀원 누구나 남의 줄 수정·삭제(지금 일정과 같음). 삭제는 휴지통(queries.ts:356-361)에서 복구 — 블록 줄도 거기 나옴.

## C. 구현 단계 (작은 순, 단계마다 독립 커밋, 시험 먼저)

브라우저 시험은 `project-workspace.cjs` 를 D3~D7 이 계속 고치므로 **새 파일 `tests/schedule-week.cjs`**(자체 mock, project-workspace.cjs:17-89 틀 복사) 로 분리, `scripts/test-browser.cjs:7` suites 에 추가. 갱신 시험은 focus 이벤트(D 공통 방식).

### D8. [월|주] 토글 + 주간판(할 일만) — DB 없음
- 단위 시험 먼저 새 `tests/week-view.cjs`(project-deadlines.cjs:8-23 방식, test:data 끝에 추가) → 새 `src/lib/week-view.ts`
  - `weekStart("2026-11-11")`→"2026-11-09"(수→월), 일요일 "2026-11-15"→"2026-11-09", 월요일은 자기 자신; 연말 "2027-01-01"→"2026-12-28".
  - `weekDays(start)` 7개 연속 키(월 넘김 포함); `shiftWeek(start, ±1)` ±7일; `weekLabel(start)`→"11월 9일~15일", 달 걸치면 "11월 30일~12월 6일".
  - `groupWeek(items, start)`→ 요일 키 7개 Map, 주 밖 항목 제외, 입력 배열 안 바꿈.
- 브라우저 `schedule-week.cjs`(mock: 이번 주 수요일 3건(1건 done, 1건 담당 "이지은"), 다음 주 1건)
  1. 처음엔 월 격자 보임. 머리줄 "주" 누르면 `[data-testid="week-board"]` 에 `[data-week-day]` 7개, 첫 칸이 월요일, 오늘 칸 `data-today="true"`. 새로고침 뒤에도 주 모드(localStorage).
  2. 수요일 칸에 미완료 2줄 + 담당 "이지은" 글자, "완료 1건 보기" 누르면 3줄.
  3. 목요일 추가칸에 "측량 준비" + Enter → POST 1번, 본문 `due_date`=목요일·`title`="측량 준비", **kind·sort_order 키 없음**, 창 안 열림, 줄 나타남, 추가칸 비고 포커스 유지. 빈칸 Enter → POST 없음.
  4. 체크박스 클릭 → PATCH `{done:true}`. 줄 글자 클릭 → 수정칸, 고치고 Enter → PATCH title, URL 에 `updated_at=eq.`(D6). mock 의 updated_at 을 바꾼 뒤 저장 → D6 토스트, 입력 유지.
  5. "›" → 라벨 다음 주, 다음 주 항목 보임. "이번 주" → 복귀.
  6. 추가칸에 글자 치는 중 mock 에 동료 줄 push + focus → 동료 줄 나타나고 내 글자 유지.
  7. 뷰포트 390px: 요일 칸 7개의 x 좌표가 모두 같음(세로 쌓기), 가로 스크롤 없음(`scrollWidth<=clientWidth`).
  8. "월" 누르면 격자 복귀, 방금 추가한 줄이 그 날짜 칸에 보임.
- 코드
  - `schedule-calendar.tsx` 머리줄(:209-249, 앵커 `00_업무일정`): `view` 상태(localStorage, 읽기 실패 시 month), `role="group" aria-label="달력 보기"` 2칸 토글(department-calendar.tsx:555-566 모양). 주 모드면 ‹ › 가 주 이동, 가운데 `weekLabel`, "오늘"→"이번 주".
  - 격자(:251-348, 앵커 `grid grid-cols-7`)를 `view==="month"` 로 감싸고, 주 모드는 새 `src/components/schedule-week.tsx` 의 `<ScheduleWeek>`(파일 800줄 넘지 않게 분리). props: `days`, `byDate`, `todayKey`, `showDone`, `onAdd(day,title)`, `onToggle`, `onRename(item,title)`, `onOpenDetail(item)`, `onRemove(item)`.
  - 저장 함수는 달력 쪽 것을 재사용: `submitEdit` 의 create/update 부분을 `addQuick(day, title)`·`rename(item, title)` 로 뽑아 mutating ref(D4)·충돌 처리(D6)를 공유. 삭제 토스트 "되돌리기" = `updateSchedule(id,{deleted_at:null})` 는 ScheduleInput 에 없으므로 queries.ts 에 `restoreSchedule(id)` 한 줄 추가(앵커 `deleteSchedule`).
  - "이번 달 할 일" 섹션(:353, D3 뒤 `data-testid="month-todo"`)은 `view==="month"` 일 때만.
- DB: 없음.

### D9. `kind`·`sort_order` 칼럼 + 달력 거름 (DB 필요, 화면 변화 없음)
새 파일 `supabase/schema-schedule-blocks.sql`(재실행 가능, 적용은 사장, D6 SQL 뒤 아무 때나):
```sql
-- 주간 할 일의 줄 종류(할 일·텍스트·제목·글머리·번호)와 하루 안 순서. 기존 일정은 전부 '할 일'로 남습니다.
begin;
alter table public.schedules add column if not exists kind text not null default 'todo';
alter table public.schedules drop constraint if exists schedules_kind_check;
alter table public.schedules add constraint schedules_kind_check
  check (kind in ('todo', 'text', 'h1', 'h2', 'h3', 'bullet', 'number'));
alter table public.schedules add column if not exists sort_order double precision not null default 0;
create index if not exists schedules_day_order_idx
  on public.schedules (project_id, due_date, sort_order, created_at) where deleted_at is null;
commit;
```
되돌리기 `supabase/rollback-schedule-blocks.sql`: 블록 줄을 휴지통으로 보낸 뒤 칼럼 삭제.
```sql
begin;
update public.schedules set deleted_at = now() where kind <> 'todo' and deleted_at is null;
drop index if exists public.schedules_day_order_idx;
alter table public.schedules drop constraint if exists schedules_kind_check;
alter table public.schedules drop column if exists kind, drop column if exists sort_order;
commit;
```
- RLS·트리거 변경 없음(teams_scoped, D6 touch_schedule 그대로). `supabase/README.md` 파일 표에 2줄.
- 자료 시험 `tests/collab-data.cjs`(D6 에서 만든 PGlite 파일)에 추가: 두 번 실행 OK / 기존 행 kind='todo'·sort_order=0 / kind='h9' insert 거부(23514) / kind·sort_order update 시 updated_at 커짐 / 다른 팀은 블록 줄도 select 0.
- 단위 시험 새 `tests/week-blocks.cjs` → 새 `src/lib/week-blocks.ts`: `isTodo(row)`(kind 없거나 'todo' → true), `orderDay(items)`(sort_order→created_at, sort_order 없으면 0, 원본 안 바꿈), `nextOrder(items)`(빈 날 1, 아니면 최대+1), `orderBetween(a,b)`(가운데; b 없으면 a+1).
- 브라우저 `department-dashboard.cjs` 에 단언 추가: schedules GET URL 에 `kind=eq.todo` 포함. mock 이 그 요청에 400 `{code:"42703"}` 을 한 번 주면 → 조건 없는 요청으로 다시 불러 마감 칩이 그대로 보임(후퇴).
- 코드
  - `types.ts:87-98` Schedule 에 `kind?: ScheduleKind`, `sort_order?: number`; `export type ScheduleKind = "todo"|"text"|"h1"|"h2"|"h3"|"bullet"|"number"`.
  - `project-deadlines.ts:54-60`(앵커 `.from("schedules")`): 모듈 변수 `kindColumn: boolean|null`. null·true 면 `.eq("kind","todo")` 붙여 조회, 오류 code 가 `PGRST204`/`42703`(department-events.ts:83 관례)이면 false 로 두고 조건 없이 1회 재조회. 재조회 결과는 `isTodo` 로 한 번 더 거름.
  - `schedule-calendar.tsx`: `todoItems = schedules.filter(isTodo)` 를 만들어 `byDate`(:117), `todoCount`(:126), `monthItems`(:129) 가 이것만 쓰게. 주간판에는 전체를 `orderDay` 로.
  - `queries.ts` `listSchedules`(:223-235) 는 그대로(select * — 칼럼 있으면 따라옴). `ScheduleInput`(:237-240)에 `kind`·`sort_order` 추가(선택).
- 후퇴: 칼럼 없으면 위 재조회 + 화면은 D8 동작. 배포·SQL 순서 무관.

### D10. 블록 종류 표시 + Markdown 단축 + 줄 사이 끼워 넣기 (D9 SQL 적용 뒤 켜짐)
- 단위(`week-blocks.cjs` 추가): `parseShortcut("# 가")`→{kind:"h1",text:"가"}; `"## "`h2, `"### "`h3, `"- "`·`"* "`bullet, `"1. "`number, `"[] "`·`"[ ] "`todo; `"#가"`(띄어쓰기 없음)·`"가 # "`(맨 앞 아님)→null. `numberLabels(items)`: [number,number,text,number]→[1,2,null,1]. `stickyKind("bullet")`→"bullet", `stickyKind("h1")`→"todo". `shouldHandleKey({isComposing:true})`→false, keyCode 229→false.
- 브라우저(`schedule-week.cjs`, mock 일정에 kind·sort_order 넣은 구간 추가)
  1. 추가칸 "## 현장조사" + Enter → POST 본문 kind="h2", title="현장조사", sort_order = 그 날 최대+1. 화면에 `[data-kind="h2"]`, 체크박스 없음.
  2. "- 목차" Enter 뒤 바로 "세부" Enter → 둘 다 bullet(이어감). 빈칸 Enter → placeholder 가 할 일로 복귀.
  3. "1. 가" "나" → 표시 "1." "2.".
  4. 월 모드로 바꾸면 그 날짜 칸·이번 달 할 일·"남은 일" 수에 블록 줄 없음.
  5. 할 일 줄 수정칸 맨 앞에 "# " 입력 → Enter → PATCH `{kind:"h1", done:false, title}`.
  6. 첫 줄 수정칸에서 Enter → 바로 아래 빈 초안, 글자+Enter → POST sort_order 가 앞뒤 값 사이.
  7. 칼럼 없음 구간(mock 행에 kind 없음 + POST 에 kind 있으면 400 PGRST204): "## 가" Enter → POST 본문에 kind 없음, title="## 가" 그대로(할 일로 저장).
- 코드: `schedule-calendar.tsx` 에 `blocksReady = schedules.some((s) => s.kind !== undefined)` + 목록이 비면 `select("kind").limit(1)` 탐침 1회(queries.ts 새 `hasScheduleKind()`, 오류 PGRST204/42703 → false, 세션 동안 기억). `schedule-week.tsx`: 요일별 초안 `{kind, text, after?: id}`, onChange 에서 `blocksReady && parseShortcut`, 줄 표시 분기(`data-kind`), `numberLabels`. `addQuick(day, title, kind?, sortOrder?)` 는 blocksReady 일 때만 두 키를 본문에 넣음. 종류를 todo 아닌 것으로 바꿀 때 `done:false` 같이 보냄.
- DB: D9 것 사용(새 SQL 없음).

### D11. "/" 블록 메뉴
- 단위(`week-blocks.cjs`): `BLOCK_MENU` 7개 순서 = 할 일 목록, 텍스트, 제목1, 제목2, 제목3, 글머리 기호 목록, 번호 매기기 목록. `filterMenu("")` 7개, `filterMenu("제목")` 3개, `filterMenu("h2")` 1개, `filterMenu("할")` 1개, `filterMenu("zz")` 0개. `moveIndex(0,-1,7)`→6, `moveIndex(6,1,7)`→0. `slashQuery("/제목")`→"제목", `slashQuery("가/")`→null.
- 브라우저: 빈 추가칸에 "/" → `[role="listbox"][aria-label="블록 종류"]` 에 option 7개, 첫 항목 `aria-selected="true"`. "제목" 더 치면 3개. ↓ 1번 + Enter → 메뉴 닫힘, 입력칸 비고 placeholder "제목2". "보고서" Enter → POST kind="h2". 다시 "/" → Esc → 메뉴 닫히고 입력값 "/" 그대로. "/zz" → 메뉴 없음. 메뉴 열린 채 Enter 는 줄을 만들지 않음(POST 0). 글자 있는 칸에서 "/" → 메뉴 안 열림. 칼럼 없음 구간: "/" 쳐도 메뉴 없음. 390px: 메뉴가 화면 밖으로 안 나감(right ≤ innerWidth).
- 코드: `schedule-week.tsx` 안 작은 `BlockMenu`(입력칸 아래 absolute, `role="listbox"`/`option`, 입력칸 `aria-activedescendant`, 마우스 클릭 선택은 `onMouseDown preventDefault` 로 포커스 유지). 열림 조건 = `blocksReady && slashQuery(text) !== null && 결과>0`. 키 처리 순서: 조합 중 무시 → 메뉴 열림이면 ↑↓/Enter/Esc 를 메뉴가 먼저 가져감 → 아니면 줄 동작.
- DB: 없음.

### D12. 팀 달력: "이번 주" 토글·담당 이름·"내 일정" 기억·빠른 추가 담당 자동 (DB 없음)
- 단위(`project-deadlines.cjs` 추가): 새 `deadlinesInWeek(deadlines, today)`(week-view 의 weekStart 사용 — import 는 가짜 require 에 `@/lib/week-view` 추가) → 이번 주 월~일 것만, 원본 유지.
- 브라우저 `department-dashboard.cjs`: "이달 과업 일정" 머리에 `[이달|이번 주]`(펼쳤을 때만 보임) → "이번 주" 누르면 다음 주 마감 줄(s 자료 중 하나) 사라지고 건수 글자 바뀜. 줄에 담당 이름 글자 보임(담당 있는 자료). 등록자 "내 일정" 선택 → 새로고침 → 여전히 "내 일정"(`localStorage dh-teams:calendar-creator`; 저장값이 지금 명단에 없으면 all). `schedule-week.cjs`: 계정 mock 이름 "김담당" 일 때 추가칸 Enter → POST 본문 assignee="김담당"; 계정 못 읽으면 null.
- 코드: `month-deadline-list.tsx:38-58`(머리 단추 옆, `open` 일 때만 2칸 토글; 단추 안에 단추 넣지 말 것 — 머리 단추와 형제로) + 줄(:84-106)에 `deadline.assignee` text-[11px] 추가. `department-calendar.tsx:132` 초기값·setter 를 localStorage 와 묶음(`fixedScope` 일 땐 안 씀), 'mine'·'all'·'unassigned' 만 기억(사람 id 는 팀 바뀌면 무의미). `schedule-calendar.tsx` `addQuick` 이 `useAccount().account?.member.name ?? null` 을 assignee 로(이름 출처 방식은 use-team-workspace.ts:59-63 과 같음). 상세 창으로 만든 일정은 지금처럼 빈칸 기본.
- DB: 없음.

## D. 위험·가정
1. **옛 탭 오염**: D10 배포 뒤에도 D9 배포 전부터 열려 있던 탭은 제목·글머리 줄을 "과업 마감" 칩으로 봄(표시만, 자료는 정상). 순서 = D9 코드 배포 → SQL 적용 → 하루 뒤 D10 배포 + 새로고침 공지. D7 위험 2 와 같은 종류.
2. 누락 칼럼 오류 코드가 `42703`(조건·정렬)·`PGRST204`(본문 키)라는 것은 앱의 기존 관례(department-events.ts:83)에서 가져옴. 실 서버 응답은 미확인 [추정] → D9 적용 전 사장 PC 에서 팀 달력 마감 칩이 그대로 보이는지 1회 확인.
3. 한글 조합 중 Enter 처리는 Playwright 로 재현이 어려워 단위 시험(`shouldHandleKey`)만 있음. **사장이 실제 한글로 "가나다 Enter" 5줄 쳐 보는 확인 필요**(D8·D10·D11 각 1회) [미검증 예정].
4. 제목 200자 제한(schema-schedules.sql:9)이 텍스트 줄에도 걸림. 입력칸 `maxLength=200`. 긴 글은 월 주요사항(D7)에. 늘리려면 check 변경 SQL 필요 — 보류.
5. 주간판은 월요일 시작, 월 격자는 일요일 시작(A3-4). 사장이 월 격자도 월요일로 원하면 별도 작은 단계(WEEKDAYS·buildMonthCells 2곳).
6. `listSchedules` 는 과업의 전 기간을 읽음(multiuser A#16 기록만). 블록 줄이 늘면 더 빨리 무거워짐 — 과업당 수천 줄 전까지 문제없다고 봄 [추정]. 넘으면 기간 조건 추가.
7. sort_order 가운데 값은 같은 자리 약 50번 연속 끼워 넣기 전까지 정밀도 충분 [추정]. 동률은 created_at 으로 풀려 순서가 뒤집히는 정도.
8. 빠른 추가의 담당 자동 채움(D12)은 "내가 적은 건 내 일" 가정. 팀장이 남의 일을 적으면 상세 창에서 담당을 바꿔야 함. 사장이 싫으면 D12 에서 그 한 줄만 빼면 됨(다른 항목과 독립).
9. 휴지통 창에 블록 줄도 일정으로 섞여 나옴(queries.ts:356-361). 표시 구분은 기록만.
10. D8~D11 이 `schedule-calendar.tsx` 를 계속 건드림 → D3·D4·D6 커밋이 끝난 뒤 시작(동시 수정 금지). 주간판 본체는 새 파일이라 겹침은 머리줄·저장 함수뿐.
11. 토글 위치(머리줄)는 팀장 추천(이번 달 할 일 안)과 다름. 사장이 "아래 영역"을 원하면 `<ScheduleWeek>` 를 그 섹션 안에 넣기만 하면 되고 나머지 설계는 같음.

새 파일: src/lib/week-view.ts, src/lib/week-blocks.ts, src/components/schedule-week.tsx, tests/week-view.cjs, tests/week-blocks.cjs, tests/schedule-week.cjs, supabase/schema-schedule-blocks.sql, supabase/rollback-schedule-blocks.sql.

## E. 비서실장 기본값 + 노션 템플릿 참고 (11-11 밤, 사장 변경 가능)
- 토글 위치: 머리줄(설계 추천) 기본. 빠른 추가 담당: 내 이름 자동 기본(지울 수 있음).
- 참고: 노션 "팀 프로젝트 관리" 템플릿(sparky1543.notion.site/team-project) = 맨 위 공지 상자 + 팀장·팀원 줄 + 왼쪽 링크(팀원 정보·규칙·회의록·자료실·산출물) + TO DO 표 하나를 [목록|타임라인|캘린더] 보기로 전환, 속성 상태(시작 전/진행 중/완료)·기간(시작→끝)·담당자.
- 반영 판단: "자료 하나, 보기 여러 개"는 우리 구조(적는 곳 하나, 달력은 모아 보기)와 같음 → 유지. 공지 상자 = 월 주요사항(D7)으로 대체. 상태 3단·기간(시작→끝)·타임라인 보기는 보류(schedules 는 날짜 1개 + done; 공정표 모듈과 겹침) — 사장 요청 시 D13 로 설계.
