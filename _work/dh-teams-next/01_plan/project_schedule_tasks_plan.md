# 과업 안 할 일·왼쪽 빠른 추가·일정 공유 — 구현 지시서 (11-18)

- 설계: Fable(읽기 전용, 코드·SQL 파일 기준, 화면 미실행). 구현: Opus.
- 결국 원하는 것: 과업 화면(00_업무일정) 안에서 그 과업 할 일을 보고 체크하고, 왼쪽 패널에서 바로 할 일·주요사항을 적는다. 일정 공유는 있는 것부터 확인하고 빈틈만 메운다.
- 금지: office.tsx·world-art.tsx 수정, DB/SQL 변경, 새 버튼 여러 개, 기존 동작 다시 만들기. R1~R3 모두 **DB 변경 없음**.
- 표시: [확인함] 파일을 직접 읽음 / [추정] 근거는 있으나 미실행.

## 0. 기존에 이미 있는 기능 (다시 만들지 말 것)

| 기능 | 위치 | 상태 |
|---|---|---|
| 과업 할 일(체크·고치기·날짜·지우기+되돌리기·충돌 검사) | team/checklist-tab.tsx, team/checklist-project.tsx, lib/checklist-items.ts | [확인함] |
| 완료 표시 = 취소선 + 연회색 | lib/checklist-items.ts:129 `doneTextClass`, checklist-project.tsx:67 | [확인함] 이미 있음 |
| 펼칠 때 미완료 먼저·완료 아래로, 체크해도 줄이 안 튐 | checklist-items.ts:148-159, checklist-tab.tsx:91-94 | [확인함] |
| 날짜 넣은 할 일이 팀 달력에 보임 | department-calendar.tsx:224 `listCalendarChecklistItems` | [확인함] |
| 월 주요사항(한 줄=한 항목, Enter 추가) | month-memo.tsx:66-101, month-memo-items.tsx:262-281 | [확인함] |
| 과업 일정 월/주 보기, 완료 숨기기(주), 30초+포커스 자동 갱신 | schedule-calendar.tsx:110,153-171,588 | [확인함] (11-11 감사 3번의 "자동 갱신 없음"은 해소됨) |
| 과업 → "팀 달력에서 보기" 연결 | schedule-calendar.tsx:537, app/page.tsx:61 | [확인함] |
| 팀 일정 공유(같은 팀만) + 과업 마감 합쳐 보기 | department-calendar.tsx, app/page.tsx:255-256 | [확인함] |
| 개인 일정 "나만 보기" / 팀 일정 전환(작성자만) | department-calendar.tsx:989-1005 | [확인함] |
| 내 정비실 = 내 개인 일정 달력 | team/garage.tsx:17-21 `fixedScope="private"` | [확인함] |
| 팀 달력 "내 일정 · 이름" 필터, 범위 팀/통합 | department-calendar.tsx:610-629 | [확인함] |
| 팀별 분리(RLS) | supabase/schema-teams.sql, schema-project-checklist.sql:63-65 | SQL 파일 [확인함] / 실 DB [모름] |

### 프록시 TABLES 점검 (스크린샷 3 오류 재발 방지) [확인함]
- route.ts:5 TABLES 13개. 브라우저가 쓰는 표: projects, nodes, file_logs, schedules(queries.ts:426-431 TABLE 포함), project_memos, office_layouts, department_events, team_members, team_attendance, team_presence, project_members, project_checklist_items(checklist-items.ts:29 상수), project_memo_items → **빠진 표 없음.**
- teams, team_memberships 는 서버 파일(api/team/route.ts:50, lib/server-auth.ts:133-153)에서만 씀 → 프록시 대상 아님.
- 보고만: lib/queries.ts:197 `addMemberByEmail` 은 `.rpc()` 라 프록시가 막지만(경로 4칸) 부르는 곳이 없음(죽은 코드). 고치지 말 것.
- eaee918 은 아직 push 안 됨 → 배포 화면은 push 전까지 같은 오류. push 는 사장 승인 필요.

## R1. 00_업무일정 안에 그 과업 할 일 표시

- 목표: 과업 화면 달력 아래(월·주 둘 다)에 "과업 할 일" 상자. 밖의 과업 할 일 탭과 **같은 표·같은 줄 컴포넌트**.
- 바꿀 파일
  1. `src/lib/checklist-items.ts` :63-73 아래에 `listProjectChecklistItems(projectId)` 추가 (listChecklistItems + `.eq("project_id", projectId)`).
  2. 새 파일 `src/components/team/use-checklist.ts` — checklist-tab.tsx 의 상태·동작을 **그대로 옮김**(로직 수정 금지): :52-54,58 (items/unavailable/loadError/busyIds), :67-76 load, :95-101 replace/setBusy/fail, :103-139 add/patch/remove. 인자 `{ projectId?: string; onBeforeChange?: (projectId: string) => void }` — projectId 있으면 listProjectChecklistItems, 없으면 listChecklistItems. `onBeforeChange` 자리에 탭의 keepOrder 연결. 반환 `{ items, unavailable, loadError, busyIds, load, add, patch, remove }`.
  3. `src/components/team/checklist-tab.tsx` — 위 훅을 쓰도록만 교체. openId/order/focus/화면(:141-198)은 그대로.
  4. 새 파일 `src/components/project-checklist.tsx` (~70줄) — `{ projectId, refreshKey? }`. `useChecklist({ projectId })` + 순서 스냅샷(openOrder/arrangeItems, 탭 :57,:92-94 와 같은 방식) + `<ChecklistProject>` 재사용. 머리줄: ListChecks 아이콘 "과업 할 일" + `완료/전체`(checklistSummary). unavailable/loadError 문구는 탭 :148-154 와 동일. `refreshKey` 바뀌면 load().
  5. `src/components/schedule-calendar.tsx:721` `<MonthMemo …/>` 바로 위에 `<ProjectChecklist projectId={projectId} refreshKey={refreshKey} />`. canEdit 은 app/page.tsx:66 과 같이 `true`(권한은 DB 가 막음, schema-project-checklist.sql:64-65).
- DB 변경: 없음.
- 완료 기준: (1) 과업 화면에서 추가·체크·날짜·삭제 → 홈 "과업 할 일" 탭에 같은 내용. 반대도 동일. (2) 다른 과업 항목은 안 보임. (3) `npm run test:data`, `tests/project-checklist-browser.cjs` 0 실패. (4) `npm run build` 통과.
- 위험: 3번이 동작 중인 탭을 건드림 → 옮기기만, 브라우저 시험으로 회귀 확인. data-testid(`checklist-tab`, `checklist-project-<id>`, `checklist-item`, `checklist-body`) 유지 [확인함: 시험이 씀].

## R2. 완료 항목 숨기기 (선택지는 하나만)

- 판단: 취소선·연회색은 이미 있음 → 색 고르기 같은 설정은 **안 만든다**(비용 대비 효과 낮음). 기본 = 취소선+연회색, 추가 = "완료 숨기기" 토글 하나.
- 바꿀 파일: `src/components/team/checklist-project.tsx` :123-147 — 완료가 1건 이상일 때만 목록 위 오른쪽에 글자 버튼 `완료 n건 숨기기` ↔ `완료 n건 보기`. `items.filter(i => !hideDone || !i.done)`. 상태는 localStorage `teams-checklist-hide-done` (읽기/쓰기 try/catch, checklist-tab.tsx:29-37 방식). 공용 컴포넌트라 홈 탭·과업 화면 둘 다 한 번에 적용.
- DB 변경: 없음.
- 완료 기준: 숨기면 완료 줄만 사라지고 머리줄 `완료/전체` 숫자는 그대로. 새로고침 뒤에도 유지. 완료 0건이면 버튼 안 보임. 모두 완료+숨김이면 "완료 n건 보기"만 남음(빈 안내문 대신).
- 위험: 숨김 상태에서 체크하면 줄이 바로 사라짐 → 잘못 눌러도 "완료 n건 보기"로 복구 가능. 시험 `data-done` 셀렉터 영향 없음 [추정] — 브라우저 시험으로 확인.

## R3. 왼쪽 "구성" 패널에서 할 일·주요사항 빠른 추가 (입구 1개)

- 목표: 왼쪽 패널 `00_업무일정` 버튼 바로 아래에 입력 한 줄. 앞에 2칸 전환 `[할 일 | 주요사항]`, Enter 로 저장. 버튼 추가 없음(+폴더·+파일 줄은 그대로).
- "주요과제"는 코드에 따로 없음 [확인함: grep 0건] → **주요사항(project_memo_items)과 같은 것으로 가정.** 다르면 사장 확인 필요.
- 바꿀 파일
  1. `src/lib/checklist-items.ts` — `addChecklistItemAtEnd(projectId, content)` 추가: listProjectChecklistItems → nextSortOrder → addChecklistItem.
  2. 새 파일 `src/components/project-quick-add.tsx` (~60줄) — `{ projectId, onAdded }`. 할 일 → addChecklistItemAtEnd. 주요사항 → `addMemoItem`(lib/memo-items.ts:68, 입력 모양은 :16-22 확인 후 사용), month = **오늘의 달**. 성공 토스트: "할 일에 추가했어요" / "11월 주요사항에 추가했어요". 한글 입력 중 Enter 무시(`isComposing`, checklist-project.tsx:158 방식). 실패는 toast.error, 입력값 유지. placeholder: "적고 Enter".
  3. `src/components/project-workspace.tsx:332` (`00_업무일정` 버튼 닫는 태그 뒤, ScrollArea 앞)에 `<ProjectQuickAdd projectId={projectId} onAdded={() => { setScheduleRevision(r => r + 1); setSelectedId(SCHEDULE_ID); }} />` — 저장 후 오른쪽이 업무일정으로 바뀌어 결과가 바로 보임.
  4. 오른쪽 갱신: `schedule-calendar.tsx:721` `<MonthMemo … refreshKey={refreshKey} />`; `month-memo.tsx` :19 props 에 `refreshKey?`, :97 effect deps 에 추가, :101 `<MonthMemoItems key={refreshKey} …>`. **:67 의 Loader key 와 MonthMemoEditor(옛 통짜 메모) 는 건드리지 말 것** — 저장 대기열 보호. ProjectChecklist 는 R1 의 refreshKey 로 갱신.
- DB 변경: 없음.
- 완료 기준: 왼쪽에서 할 일 추가 → 오른쪽 "과업 할 일" 맨 아래에 뜸. 주요사항 추가 → "○월 주요사항"에 뜸(달력이 다른 달이면 토스트의 달로 이동해 확인). 파일 이력 화면에서 추가해도 업무일정으로 넘어가며 보임. `tests/memo-items.cjs`, `tests/project-workspace.cjs` 0 실패.
- 위험: (1) refreshKey 는 project-workspace.tsx:451 에서도 오름 → 그때 주요사항 목록이 다시 그려져 **아래 메모에서 고치던 글이 닫힐 수 있음** [추정]. :451 이 무엇인지 확인하고, 문제면 주요사항용 번호를 따로 둔다. (2) 달력이 다른 달을 볼 때 주요사항은 오늘 달에 들어감 → 토스트에 달을 꼭 표기. (3) 폰에서는 왼쪽 패널이 위에 쌓임 → 입력 한 줄이라 높이 영향 작음.

## R4. 팀·개인 일정 공유 — 코드 추가 없이 확인만

- 판단: 팀 공유·개인 비공개·전환·과업 마감 합치기·자동 갱신은 **이미 다 있음**(0번 표). 새로 만들 것 없음. 남은 것은 "실제로 되는지" 확인.
- 할 일(코드 수정 없음)
  1. 계정 2개(같은 팀) + 1개(다른 팀)로 화면 확인: 팀 일정 등록 → 같은 팀 30초 안에 보임 / 다른 팀 안 보임. "나만 보기" → 본인만. 과업 일정·날짜 넣은 할 일 → 팀 달력에 보임.
  2. 실 DB 정책 확인은 사장이 직접(읽기 전용 SQL, schedule_sharing_audit.md 맨 아래 "사장 실행용 확인 SQL"). Claude 는 실행하지 않음.
- DB 변경: 없음(확인 결과 옛 공개 정책이 남아 있으면 그때 별도 지시).
- 완료 기준: 위 3가지 시나리오 결과를 표로 보고(됨/안 됨 + 화면 문구).
- 사장에게 물을 것 1개: "개인 일정 공유"가 **팀원 개인 일정을 서로 보는 것**이면 → 지금도 "팀 일정"으로 등록하고 "내 일정 · 이름" 필터로 보면 됨. 내 정비실에서 바로 팀 공유로 바꾸는 것을 원하면 department-calendar.tsx:401-402,:989 의 고정 범위 설계를 바꿔야 함(작지만 설계 변경) → 요청 시 R5.

## 보류 (기록만, 지금 안 함)
- 팀 일정에 과업 연결 칸(project_id) 없음 — DB 변경 필요.
- 알림·실시간(realtime) 없음 — 30초 주기로 충분한지 사용 후 판단.
- 할 일 순서 끌어 옮기기, 할 일 담당자 — 요청 없음.
- 과업 화면 읽기 권한자 잠금: 홈 탭도 `canEdit = true` 고정(app/page.tsx:66) → 같은 수준 유지, 저장은 DB 가 거부.

## 순서·검증
- R1 → R2 → R3 순서(각각 따로 커밋 가능). R4 는 R1~R3 뒤 한 번에.
- 단계마다: `npm run lint`, `npm run test:data`, 끝에 `npm run build` + `npm run test:browser` 1회. 실패 0 이어야 완료.
- 화면 확인은 로컬에서 과업 1개로: 홈 탭 ↔ 과업 화면 왕복.
