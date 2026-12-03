# DH Teams 다인 사용(10~20명) 정리 설계서 (11-11, Fable 설계 / Opus 구현)

- 기준: 코드·SQL 파일만 읽음(화면 미실행, 서버·DB 미접속). 줄번호는 2026-11-11 현재 파일 기준.
- 앱 경로 기준: `E:\개인 FIle\01_Projects\04_작업정리도구\teams\app`.
- 구현 전 필독: `AGENTS.md` — Next.js 16 은 `node_modules/next/dist/docs/` 먼저. 이 설계는 클라이언트 컴포넌트·쿼리만 바꿈.
- 검증: `npm run lint`, `npm run test:data`, 빌드+브라우저 시험은 인수인계의 사본 빌드 절차로.
- 사장 결정: D1 확정. D2~D7 은 사장 "진행" 받고. DB 단계(D6·D7)는 SQL 파일만, 적용은 사장.

## A. 문제 목록 (손상=자료 손상, 막힘=실사용 막힘, 가독=가독성)

| # | 화면 / 파일:줄 | 10~20명일 때 증상 | 분류 | 처리 |
|---|---|---|---|---|
| 1 | 허브 과업 목록 D-n 배지 page.tsx:318 (+:17, :62, :260-264) | 과업마다 한 줄씩 늘어 360px 상자(:276) 안 보이는 과업 수 감소. 마감은 범례 칩·이달 과업 일정에 이미 있음 | 가독 | D1 |
| 2 | 월 주요사항 month-memo.tsx:140-149, queries.ts:287-300 | 조건 없는 upsert, 800ms 자동저장 → 동시 편집 시 통째 덮어씀 | 손상 | D5 → D7 |
| 3 | month-memo.tsx:71-100 | 진입·월 전환 때 1회만 읽음 → 옛 내용 위에 타이핑하면 #2 | 막힘 | D5 |
| 4 | ui/textarea.tsx:10 field-sizing-content + month-memo.tsx:143 (4000자) | 입력칸 무한 증가로 "이번 달 할 일" 밀림. 작성자 칼럼 없음(schema-memos.sql:6-12) | 가독 | D5 높이, D7 항목형 |
| 5 | 과업 일정 수정 queries.ts:255-261, schedule-calendar.tsx:149-154 | 4칸 조건 없는 update. schedules 에 updated_at 없음(schema-schedules.sql:6-16) | 손상 | D6 (DB) |
| 6 | 과업 달력 schedule-calendar.tsx:111-113 | 진입 시 1회 로드 | 막힘 | D4 |
| 7 | 허브 과업 목록 page.tsx:92-99 | 1회 로드 → 동료 새 과업 마감이 팀 달력에서 빠짐(department-calendar.tsx:233-236) | 막힘 | D2 |
| 8 | 과업 달력 날짜 칸 schedule-calendar.tsx:301-344 | 건수 제한 없음 → 하루 10건이면 주 줄 전체 늘어남 (팀 달력은 3건+더 보기 :705-747) | 가독 | D3 |
| 9 | "이번 달 할 일" schedule-calendar.tsx:366-411 | 완료까지 전부 카드 나열, 지난 표시 없음 | 가독 | D3 |
| 10 | 완료 체크 schedule-calendar.tsx:165-178 | 응답을 상태에 반영 안 함 → D6 뒤 옛 updated_at 으로 엉뚱한 충돌 | 손상(예방) | D6 포함 |
| 11 | 등록자 필터 project-deadlines.ts:78-88, department-calendar.tsx:257-266 | 담당 빈칸 숨김·건수 어긋남 | 가독 | 기록만 |
| 12 | 과업 색 8개 project-deadlines.ts:91-100,116-128 | 9개부터 색 반복 | 가독 | 기록만 |
| 13 | 범례 칩 calendar-legend.tsx:36-66 | 과업 20~30개면 가로 스크롤 길어짐, 0건 칩 섞임 | 가독 | 기록만 |
| 14 | 이달 과업 일정 month-deadline-list.tsx:63-108 | 건수 제한 없음, PC 기본 펼침 | 가독 | 기록만 |
| 15 | 팀 방 접속자 team/team-room.tsx:208-212 | 20명이면 칩 4~5줄 | 가독 | 기록만 |
| 16 | 과업 달력 전체 로드 queries.ts:223-234 | 기간 조건 없음, 해 지나면 느려짐 | 막힘(장기) | 기록만 |
| 17 | 팀 달력 마감 로드 project-deadlines.ts:49-72 | 쪽 나눔 없음, 서버 행 상한 넘으면 잘림 [모름] | 손상(낮음) | 기록만 |
| 18 | 파일 트리 project-workspace.tsx:102-117,218-235 | 1회 로드, 폴더 삭제는 아는 하위 id 만(:170-171) | 손상(낮음) | 기록만 |
| 19 | 파일 이력 log-table.tsx:106-108 | 자동 갱신 없음 | 막힘(낮음) | 기록만 |
| 20 | 과업 수정 project-workspace.tsx:241-245 | 3칸 조건 없는 update, 드묾 | 손상(낮음) | 기록만 |
| 21 | 허브 과업 번호 page.tsx:306-308 | 순번이라 추가 때마다 바뀜 | 가독 | 기록만 |

문제 없음 확인: 팀 달력 날짜 칸(3건+더 보기, 폰 점 5개), 근무 카드(max-h 스크롤, team/panel.tsx:77,167), 팀 일정 저장 충돌 검사(department-events.ts:138-156).

## B. 구현 단계 (작은 순, 단계마다 독립 커밋. D1~D5 DB 없음, D6·D7 SQL 파일 필요)

갱신 시험 공통: 30초 대기 대신 `page.evaluate(() => window.dispatchEvent(new Event("focus")))`.

### D1. 허브 과업 목록 D-n 배지 제거 (확정)
정리 범위 = 코드 삭제(useUpcomingDeadlines·UpcomingBadge 는 page.tsx 만, badgeDeadlineByProject·nextDeadlineByProject 는 그 훅만 사용). 허브 schedules 90일 요청 1건도 사라짐.
- 시험 먼저 tests/department-dashboard.cjs: :195-203 교체 → 과업 링크 대기 후 `[data-testid="project-upcoming"]` 0개, project-list 안 "다가오는 일정을 불러오지" 0. :31 soonLabel 삭제(:199 만 사용; soon·soonDay 는 :286 등 유지). :60 주석에서 배지 언급 제거, s5·s6 자료 유지.
- page.tsx: :17 import 에서 UpcomingBadge·useUpcomingDeadlines 제거(ProjectFocusListener·useFocusTarget 유지), :62 삭제, :260-264 삭제, :318 삭제, :63-64 toneMap 삭제, :36 projectToneMap·toneFor import 삭제, :5 useMemo 제거(다른 사용처 grep 확인).
- team/project-deadline-filter.tsx: :18-21 상수 2개, :40-62 useUpcomingDeadlines, :98-128 UpcomingBadge 삭제. import 정리(cn, dDayLabel, badgeDeadlineByProject, projectTone, ProjectDeadline, ProjectTone 제거; useState·useEffect·dateKey·listProjectDeadlines·addDays 유지).
- lib/project-deadlines.ts: :166-196 nextDeadlineByProject·badgeDeadlineByProject 삭제(daysUntil·dDayLabel 유지). tests/project-deadlines.cjs 가 이 둘을 단언하면 같이 정리.

### D2. 허브 과업 목록 자동 갱신
- 시험 department-dashboard.cjs 데스크톱 구간 끝(:496 폰 전환 직전): mock projects 에 p4, schedules 에 p4 오늘 마감 push → focus → `aside a[href="/projects/p4?view=schedule"]` 와 `[data-project-chip="p4"]` 새로고침 없이 나타남. 끝나면 pop + focus 로 원상복구(:305 칩 3개 단언 영향 없게).
- page.tsx: `reload(background=false)`, 배경 실패 시 목록 유지·setLoadError 안 건드림. `version` ref 로 늦은 응답 버림, handleCreate 성공 시에도 +1. 같은 내용이면 배열 유지(`sameProjects` id·name·code·description). 30초 + focus, visibilityState visible 일 때만 (use-team-workspace.ts:47-56 모양).

### D3. 과업 달력 날짜 칸 3건 제한 + "이번 달 할 일" 접힘
- 단위 시험 새 tests/schedule-view.cjs (project-deadlines.cjs:8-23 방식 transpile+vm), package.json test:data 끝에 추가. 새 src/lib/schedule-view.ts: `capCell(items, limit)`→{shown,hidden}; `splitMonthItems(items, today)`→{open(날짜순), done}; `isOverdue(item, today)` 미완료+지난 날짜만.
- 브라우저 tests/project-workspace.cjs: mock schedules(:32) 오늘 5건 추가(1건 done), s1 은 0번 유지. PATCH(:67-70)는 `id=eq.` 로 찾게. `[data-day="<today>"]` 에 3개+"+2건 더 보기" → 누르면 5개, 일정 추가 창 안 열림. `[data-testid="month-todo"]` 미완료만, "완료 1건 보기" 누르면 완료 표시. 기존 :176-183 `.first()` 그대로 통과.
- schedule-calendar.tsx: `expandedDay` 상태(월 바꾸면 null), 칸(:271) `data-day`, :302 capCell(…, expanded ? Infinity : 3), "+n건 더 보기"/"접기" 단추 `stopPropagation` 필수(칸 클릭=추가 :279). 이번 달 할 일(:353-413) testid, 미완료만 날짜순 12건 넘으면 "+n건 더 보기", 완료는 "완료 n건 보기/숨기기"(showDone), 지난 미완료 날짜 text-rose-700 + "지남" + data-overdue="true".

### D4. 과업 달력 자동 갱신
- 시험 project-workspace.cjs: 달력 연 상태에서 mock 에 "동료가 추가한 일정" push → focus → 나타남. 수정 창 열고 제목 입력 뒤 focus → 입력값 유지·창 유지.
- schedule-calendar.tsx: reload 요청 번호 ref, `mutating` ref(toggleDone·submitEdit·remove 앞뒤 ±1), 30초+focus 조건 = 보이는 화면 && edit===null && mutating===0. 배경 실패는 토스트 없음(background 인자). 달력 아래 "함께 쓰는 일정 · 30초마다 자동 갱신"(department-calendar.tsx:889-891 문구와 통일).

### D5. 월 주요사항 글 한 칸 안전장치 (DB 없음; D7 후퇴 화면)
project_memos.updated_at 이미 있음(schema-memos.sql:10) → "읽은 updated_at 과 같을 때만 저장".
- mock 먼저(project-workspace.cjs:74-87): memos = Map<month,{content,updated_at}>, GET 은 둘 다(select content,updated_at 단언), POST 는 행 있으면 409 {code:"23505"}, PATCH 는 updated_at=eq. 다르면 json null / 같으면 저장 후 {updated_at}. :150 POST→PATCH, :142·:158·:169 `.content` 로. holdSave·failSave·nextLoad 유지.
- 새 단언: ① 충돌 — 입력 중 mock 을 "동료 글"+새 updated_at 으로 → blur → "다른 팀원이 먼저 수정했습니다", 내 글 유지, "동료가 저장한 내용" 상자에 동료 글, mock 은 동료 글. "내 글로 저장" → mock 내 글. 다시 충돌 → "동료 내용 사용" → 입력칸 동료 글. ② 갱신 — 포커스 없고 저장할 것 없을 때 mock 바꾸고 focus → 입력칸 바뀜. ③ 높이 — 100줄이어도 높이 ≈240px 이하.
- queries.ts :272-300 교체: `MemoSnapshot {content; updatedAt: string|null}`, `MemoConflictError(latest)`, `getMemoSnapshot`, `saveMemoChecked(projectId, month, content, base)` → base null 이면 insert…select("updated_at").single(), 23505 면 최신 읽고 충돌; 아니면 update…eq("updated_at", base).select("updated_at").maybeSingle(), null 이면 충돌. 옛 getMemo·saveMemo 삭제(사용처 month-memo.tsx 만).
- month-memo.tsx: 모듈 `bases` Map, queueSave 가 실행 시점 bases 읽어 saveMemoChecked, 성공 시 갱신. 상태 "conflict" + latest. 충돌 시 자동저장 멈춤(pending 유지), 읽기 전용 "동료가 저장한 내용"(max-h-32 overflow-y-auto) + 임시 단추 2개("내 글로 저장"=bases←latest.updatedAt 후 flush / "동료 내용 사용"). 쉬는 동안 갱신 30초+focus(보임 && pending null && 상태 saving·conflict·error 아님 && activeElement 아님), onBlur 에서도 1회. Textarea `max-h-60 overflow-y-auto`, 머리줄에 n줄 표시.

### D6. 과업 일정 동시 수정 충돌 검사 (DB 필요)
SQL 새 파일 supabase/schema-schedules-updated-at.sql (재실행 가능, 적용은 사장):
```sql
-- 과업 일정 동시 수정 보호: updated_at 칼럼과 자동 갱신 트리거. 기존 자료는 바꾸지 않습니다.
begin;
alter table public.schedules add column if not exists updated_at timestamptz not null default now();

create or replace function public.touch_schedule()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end;
$$;
revoke all on function public.touch_schedule() from public, anon, authenticated;
drop trigger if exists schedules_touch on public.schedules;
create trigger schedules_touch before update on public.schedules
  for each row execute function public.touch_schedule();
commit;
```
- RLS 그대로(teams_scoped schema-teams.sql:240). greatest 관례 = schema-team-workspace.sql:125. supabase/README.md 파일 표(:58 근처) 한 줄.
- 후퇴: 칼럼 없으면 updated_at 없음 → 조건 없이 저장(옛 동작). 배포·SQL 순서 무관.
- 자료 시험 새 tests/collab-data.cjs (PGlite, team-memberships-data.cjs:1-48 틀), test:data 추가: 두 번 실행 OK / 기존 행 updated_at 채워짐 / update 마다 커짐(연속 2회) / 옛 값 조건 update 0행 / 다른 팀 update 불가.
- 브라우저: mock 일정 updated_at, PATCH 에 updated_at=eq. 불일치 json null. 충돌 → 토스트 "다른 팀원이 이 일정을 먼저 수정했습니다", 창 유지·내 입력 유지·칩은 동료 제목, 재저장 성공. 완료 체크 직후 수정 충돌 없음. updated_at 없는 일정은 PATCH URL 에 조건 없음.
- 코드: types.ts:87-98 Schedule `updated_at?: string`. queries.ts:255-261 `ScheduleConflictError`, `updateSchedule(id, patch, expectedUpdatedAt?)` → 있으면 .eq("updated_at").is("deleted_at", null).select().maybeSingle(), null 이면 충돌; 없으면 .select().single(). schedule-calendar.tsx submitEdit(:149-154) 에 edit.target.updated_at 전달, 충돌 시 토스트 "다른 팀원이 이 일정을 먼저 수정했습니다. 최신 내용을 확인한 뒤 다시 저장해 주세요." + reload + edit.target 만 최신으로(삭제됐으면 창 닫고 "삭제된 일정입니다"). toggleDone(:165-178) 조건 없이 저장하되 돌아온 행으로 상태 교체.

### D7. 월 주요사항 항목형 전환 (DB 필요, C 추천안)
SQL 새 파일 supabase/schema-memo-items.sql (재실행 가능, project_memos 는 남김):
```sql
-- 월 주요사항을 한 줄 = 한 항목으로 나눕니다. 기존 project_memos 는 그대로 둡니다(되돌리기용).
begin;
create table if not exists public.project_memo_items (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects (id) on delete cascade,
  month        text not null check (month ~ '^[0-9]{4}-[0-9]{2}$'),
  content      text not null check (char_length(btrim(content)) between 1 and 4000),
  created_by   uuid references public.team_members (id) on delete set null,
  creator_name text check (creator_name is null or char_length(creator_name) <= 100),
  created_at   timestamptz not null default clock_timestamp(),
  updated_at   timestamptz not null default clock_timestamp(),
  deleted_at   timestamptz
);
create index if not exists project_memo_items_list_idx
  on public.project_memo_items (project_id, month, created_at desc) where deleted_at is null;

-- 작성자는 서버가 찍습니다(위조 방지). 수정해도 최초 작성자는 유지됩니다.
create or replace function public.stamp_project_memo_item()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if (select auth.uid()) is not null then
      new.created_by := public.current_team_member_id();
      new.creator_name := (select m.name from public.team_members as m where m.id = new.created_by);
    end if;
    new.updated_at := clock_timestamp();
  else
    new.created_by := old.created_by;
    new.creator_name := old.creator_name;
    new.project_id := old.project_id;
    new.month := old.month;
    new.created_at := old.created_at;
    new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  end if;
  return new;
end;
$$;
revoke all on function public.stamp_project_memo_item() from public, anon, authenticated;
drop trigger if exists project_memo_items_stamp on public.project_memo_items;
create trigger project_memo_items_stamp before insert or update on public.project_memo_items
  for each row execute function public.stamp_project_memo_item();

alter table public.project_memo_items enable row level security;
revoke all on table public.project_memo_items from public, anon, authenticated;
grant select, insert, update on table public.project_memo_items to authenticated;  -- delete 없음: 지우기는 deleted_at
grant all on table public.project_memo_items to service_role;
drop policy if exists teams_scoped on public.project_memo_items;
create policy teams_scoped on public.project_memo_items for all to authenticated
  using (public.can_access_project(project_id)) with check (public.can_access_project(project_id));

-- 기존 글을 줄 단위로 옮깁니다. 이미 항목이 있는 (과업, 월)은 건너뜁니다.
-- 화면이 최신순이므로 원래 위쪽 줄이 위에 오도록 시각을 1ms 씩 거꾸로 줍니다.
insert into public.project_memo_items (project_id, month, content, creator_name, created_at, updated_at)
select m.project_id, m.month,
       btrim(regexp_replace(line.body, '^\s*[-•*·]\s*', '')),
       '이전 메모',
       m.updated_at - (line.ord * interval '1 millisecond'),
       m.updated_at - (line.ord * interval '1 millisecond')
from public.project_memos as m
cross join lateral regexp_split_to_table(m.content, E'\r?\n') with ordinality as line(body, ord)
where btrim(regexp_replace(line.body, '^\s*[-•*·]\s*', '')) <> ''
  and not exists (
    select 1 from public.project_memo_items as i
    where i.project_id = m.project_id and i.month = m.month
  );
commit;
```
- 선행: current_team_member_id() (schema-accounts.sql:42-48), can_access_project() (schema-teams.sql:73).
- 되돌리기 supabase/rollback-memo-items.sql: `drop table if exists public.project_memo_items; drop function if exists public.stamp_project_memo_item();` → 앱은 D5 화면으로.
- 후퇴: 목록 조회가 PGRST205 / 42P01 (department-events.ts:77 판정) 이면 D5 편집기.
- 자료 시험 collab-data.cjs 추가: 두 번 실행 중복 없음 / "- 가\n\n나\n" → 항목 2개 '이전 메모', created_at desc 로 가→나 / 남의 created_by·creator_name 넣어도 본인 값 / update 로 created_by·month·project_id 안 바뀌고 updated_at 커짐 / 다른 팀 select 0·insert·update 42501 / delete 권한 없음.
- 단위: src/lib/memo-items.ts 의 `foldItems(items, limit, expanded)`→{shown, hiddenCount} (supabase client 가짜 주입은 project-deadlines.cjs:16-19 방식).
- 브라우저 project-workspace.cjs: **mock 이 모르는 표에 [] 반환(:88) → 먼저 `itemsMissing=true` 기본, 그때 404 {code:"PGRST205"}** (기존 구간 = 후퇴 회귀 시험). 그 뒤 itemsMissing=false, 항목 8건(작성자 2명) 다시 열기: 글 한 칸 없음, `[data-testid="memo-items"]` 5개+"3건 더 보기", 줄마다 작성자, 입력 Enter → POST 본문에 created_by·creator_name 없음 → 맨 위 새 항목, 수정 중 mock updated_at 바꾸고 저장 → "다른 팀원이 이 항목을 먼저 고쳤습니다" + 입력 유지, 지우기 → 사라짐 → 토스트 "되돌리기" 복구, 동료 항목 push + focus → 나타남.
- 코드: 새 src/lib/memo-items.ts (MemoItem, MemoItemsUnavailableError, MemoItemConflictError, listMemoItems(deleted_at null, created_at desc), addMemoItem({project_id,month,content} 만), updateMemoItem(.eq updated_at → null 충돌), setMemoItemDeleted(같은 조건), foldItems). month-memo.tsx: MonthMemo 가 listMemoItems 먼저, Unavailable 이면 MonthMemoEditor(D5), 아니면 MonthMemoItems(길면 month-memo-items.tsx 분리). 최신순 기본 5건 + "n건 더 보기/접기", 줄 = 내용(line-clamp-2 break-words, title 전문) + 작성자·월/일 text-[11px]. 맨 아래 한 줄 입력(maxLength 300, aria-label "<월> 주요사항 추가") Enter 추가. 줄 누르면 편집, Enter·blur 저장, Esc 취소. 휴지통 아이콘 hover·focus 때만 → sonner "되돌리기". 30초+focus(보임 && editing null && !busy), 요청 번호 ref. 800ms 자동저장·saves·bases 는 MonthMemoEditor 안에서만.

화면(D7):
```
📌 2026년 11월 주요사항  12건
 • 중간보고 11/20 발주처 제출 (초안 11/15까지)      김민수 · 11/03   🗑
 • 주민설명회 장소 확정 — 면사무소 2층              이지은 · 11/05
 • …(최신 5건)
 ▾ 7건 더 보기
 [ 한 줄 추가 (Enter) ………………………………………… ]
```

## C. 고정 메모 방안
| | 안 1 글 한 칸 + 높이 제한 + 충돌 검사 (D5) | 안 2 항목형 새 표 (D7) |
|---|---|---|
| 덮어쓰기 | 막지만 충돌 안내가 잦고 사람이 합쳐야 함 | 줄=행, 같은 줄 동시 수정만 충돌 |
| 누가 썼나 | 없음 | 줄마다 작성자·날짜(서버가 찍음) |
| 길어질 때 | 240px 안 스크롤 | 최신 5건 + 더 보기 |
| DB | 불필요 | 새 표 + 기존 글 옮기기 |
| 작업량 | 작음 | 중간 |

추천: 안 2. 네 문제(길어짐·덮어쓰기·작성자·늦은 반영)를 구조로 없앰. 안 1 은 SQL 적용 전 후퇴 화면으로 필요해 D5 로 먼저 넣으므로 버리는 작업 없음.

## D. 위험·가정
1. 실 DB 상태 모름(감사 C-1). D7 SQL 선행 함수 없으면 begin…commit 전체 취소.
2. D7 적용 뒤 새로고침 안 한 탭은 옛 project_memos 에 씀 → 항목형에 안 보임. 사용자 적을 때 적용 + 팀에 새로고침 공지. project_memos 는 남음.
3. 옮기기는 줄마다 항목으로 쪼갬(빈 줄 버림, 앞 `- • * ·` 뗌). 원문은 남음.
4. D5 의 project_memos.updated_at 은 클라이언트 시계 값 — 같은 밀리초 충돌은 못 잡음(매우 낮음). 배포 전 열린 옛 탭은 조건 없이 덮어씀.
5. updated_at 문자열 왕복 [추정] — 팀 일정이 같은 방식으로 운영 중. 실 DB 확인 아님.
6. 30초 갱신 요청 증가: 허브 +1, 과업 화면 일정 1 + 메모 1. Supabase 한도 [모름]. realtime 은 범위 밖.
7. "내 글" 강조는 하지 않음(useAccount 모양 미확인).
8. 팀원 누구나 남의 항목 수정·삭제(팀 일정과 같음). 휴지통 화면 미포함 — 기록만.
9. project-workspace.cjs 는 D3~D7 이 모두 건드림. 단계마다 브라우저 시험 회귀 확인.
10. office.tsx·world-art.tsx·healing/* 범위 밖. A 표 #11~#21 기록만.

새 파일: src/lib/schedule-view.ts, src/lib/memo-items.ts, src/components/month-memo-items.tsx(선택), tests/schedule-view.cjs, tests/collab-data.cjs, supabase/schema-schedules-updated-at.sql, supabase/schema-memo-items.sql, supabase/rollback-memo-items.sql.
