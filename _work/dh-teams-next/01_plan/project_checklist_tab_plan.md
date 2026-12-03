# 과업 할 일(체크리스트) 탭 — 설계서

작성 2026-11-17 · 설계만(코드 수정·빌드·Supabase 접속 안 함) · 표시 없는 줄 번호는 [확인함], 나머지는 [추정] 표기
결국 원하는 것: 팀 달력 옆 탭에서 과업을 누르면 그 과업의 할 일 체크리스트가 펼쳐지고, 적은 것이 팀 달력에도 보인다.
끝난 기준: C1~C5 시험 전부 통과 + 기존 `test:data` 0 실패 + 사장이 실앱에서 체크→취소선·회색, 날짜 준 항목이 팀 달력에 뜨는 것 확인.

## 1. 현황 [확인함]
- 과업 = `projects` 표(`src/lib/types.ts:7-15`), 팀 구분은 `projects.team_id`(`supabase/schema-teams.sql:29`), 접근 판정 `can_access_project()`(`schema-teams.sql:73`).
- 과업 일정 = `schedules` 표(`types.ts:87-104`, `supabase/schema-schedules.sql:6-16`). **`due_date` 가 not null**(10줄), `done`·`kind`·`sort_order` 있음(`schema-schedule-blocks.sql:3-7`).
- 팀 달력 = `src/components/department-calendar.tsx`. 팀 일정(`listDepartmentEvents`)과 과업 마감(`listProjectDeadlines`)을 같이 읽음(208-216줄). 과업 마감은 `schedules` 중 `kind='todo'`만(`src/lib/project-deadlines.ts:51-88`).
- 달력 표시: 칸마다 칩 3개까지 + "+n건 더 보기"(`department-calendar.tsx:740-743`), 휴대폰은 점(786-792). 완료는 이미 흐림+취소선(`team/deadline-items.tsx:25,50`). 아래 목록은 과업별 묶음(`team/month-deadline-list.tsx:54`). 과업 색은 `projectToneMap`(`project-deadlines.ts:126`).
- 탭: `HubView = "team" | "garage"`(`src/lib/team/rooms.ts:3`), 저장값이 garage 가 아니면 전부 team 으로 읽음(`rooms.ts:16`). 탭 단추 목록 `team/hub-tabs.tsx:9-12`, 화면 전환 `src/app/page.tsx:241-258`.
- 자료 통로: 브라우저는 `/api/db` 만 거침(`src/lib/supabase/client.ts:17`), 허용 표 목록은 `src/app/api/db/[...path]/route.ts:5`. **새 표는 여기 추가해야 읽힘.**
- 본보기: 한 줄=한 항목 표가 이미 있음 — `supabase/schema-memo-items.sql`(작성자 서버 도장·RLS·휴지통), `src/lib/memo-items.ts`, 시험 `tests/memo-items.cjs`.

## 2. 자료 — 새 표 1개 추천
- `schedules` 재사용은 **안 함**: 날짜 없는 할 일을 못 담음. `due_date` 를 비울 수 있게 바꾸면 `listSchedules`(`src/lib/queries.ts:223-234`, 날짜 범위 없이 전부 읽음)를 쓰는 과업 달력·주간판·옛 탭이 깨짐. `project_memo_items` 는 월 단위라 맞지 않음.
- 사장이 Supabase SQL Editor 에서 실행(재실행 안전). 파일로 둘 곳: `supabase/schema-checklist-items.sql`, `supabase/rollback-checklist-items.sql`.
```sql
begin;
create table if not exists public.project_checklist_items (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  content text not null check (char_length(btrim(content)) between 1 and 300),
  done boolean not null default false,
  due_date date,
  sort_order double precision not null default 0,
  created_by uuid references public.team_members (id) on delete set null,
  creator_name text check (creator_name is null or char_length(creator_name) <= 100),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz);
create index if not exists project_checklist_items_list_idx on public.project_checklist_items (project_id, sort_order, created_at) where deleted_at is null;
create index if not exists project_checklist_items_due_idx on public.project_checklist_items (due_date) where deleted_at is null and due_date is not null;
create or replace function public.stamp_project_checklist_item() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if (select auth.uid()) is not null then
      new.created_by := public.current_team_member_id();
      new.creator_name := (select m.name from public.team_members as m where m.id = new.created_by);
    end if;
    new.updated_at := clock_timestamp();
  else
    new.created_by := old.created_by; new.creator_name := old.creator_name;
    new.project_id := old.project_id; new.created_at := old.created_at;
    new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  end if;
  return new;
end; $$;
revoke all on function public.stamp_project_checklist_item() from public, anon, authenticated;
drop trigger if exists project_checklist_items_stamp on public.project_checklist_items;
create trigger project_checklist_items_stamp before insert or update on public.project_checklist_items for each row execute function public.stamp_project_checklist_item();
-- 권한 걸이: 지금은 "같은 팀이면 편집". 역할 기능이 이 함수 본문만 바꾸면 viewer 가 막힘. 이미 있으면 건드리지 않음.
do $$ begin
  if to_regprocedure('public.can_edit_project(uuid)') is null then
    execute 'create function public.can_edit_project(p_project uuid) returns boolean language sql stable security definer set search_path = '''' as ''select public.can_access_project(p_project)''';
    execute 'revoke all on function public.can_edit_project(uuid) from public, anon, authenticated';
    execute 'grant execute on function public.can_edit_project(uuid) to authenticated, service_role';
  end if;
end $$;
alter table public.project_checklist_items enable row level security;
revoke all on table public.project_checklist_items from public, anon, authenticated;
grant select, insert, update on table public.project_checklist_items to authenticated;  -- delete 없음: 지우기는 deleted_at
grant all on table public.project_checklist_items to service_role;
drop policy if exists teams_scoped on public.project_checklist_items;
create policy teams_scoped on public.project_checklist_items for all to authenticated
  using (public.can_access_project(project_id)) with check (public.can_edit_project(project_id));
notify pgrst, 'reload schema';
commit;
-- 되돌리기(rollback-checklist-items.sql): 적어 둔 할 일이 사라짐. can_edit_project 는 역할 기능이 쓸 수 있어 남김.
drop table if exists public.project_checklist_items;
drop function if exists public.stamp_project_checklist_item();
```
- 표가 아직 없을 때(PGRST205/42P01)는 탭에 "준비 중" 안내만(`memo-items.ts:42-46` 방식). 달력은 조용히 건너뜀.

## 3. 화면
- 탭 이름 **"과업 할 일"**(설명 "과업별 체크리스트"), id `tasks`, 순서: 우리 팀 방 · 과업 할 일 · 내 정비실. 새 단추는 이 탭 하나뿐.
- 본문(왼쪽 큰 칸): 과업 줄 목록 = 색 점(달력과 같은 색) + 과업명 + "3/7" + 가장 가까운 날짜. 누르면 그 아래 펼침(한 번에 하나, 마지막 펼친 과업 기억). 오른쪽 열(과업 목록·검색)은 그대로.
- 항목 줄: 체크칸 · 글 · (있으면) 날짜 칩 · 작성자 작은 글씨. 체크 → `line-through text-slate-400`. 맨 아래 입력칸에서 Enter = 추가. 글 누르면 그 자리 수정(Enter 저장, Esc 취소). 날짜 칩 누르면 날짜 고르기. × = 지우기(휴지통식 `deleted_at`, 5초 "되돌리기").
- 완료 항목: **누른 순간엔 제자리**(휴대폰에서 줄이 튀면 잘못 누름), 과업을 다시 펼칠 때 아래로 모음. 순서 바꾸기(끌기)는 1차에서 안 함 — `sort_order` 칸만 준비.
- 휴대폰: 한 열, 줄 높이 44px 이상, 날짜는 기기 기본 날짜 고르기, 탭 3개가 넘치지 않게 설명 글은 `sm` 미만에서 숨김(`hub-tabs.tsx:50`). 앱 안 덮개·새 창 없음.

## 4. 팀 달력 연결 (3단 원칙: 과업 층에 넣음, 새 층·새 필터 없음)
- **날짜 있는 항목만** 달력 칸에 뜸. `ProjectDeadline` 모양으로 바꿔(`source: "check"` 추가) 기존 과업 마감과 합침 → 과업 색·범례 건수·과업 필터·"+n건 더 보기"·아래 과업별 목록이 그대로 적용. 제목 앞 ☐/☑ 로 구분, 완료는 기존대로 흐림+취소선.
- 날짜 없는 열린 항목은 칸에 안 뜨고, 달력 아래 과업별 목록의 그 과업 묶음 끝에 **"날짜 없는 할 일 n건"** 한 줄(누르면 이 탭의 그 과업으로). 칩을 눌러도 같은 곳으로(`/?tab=tasks&project=<id>` [추정: 기존 focus 링크 방식 `page.tsx:60-62` 을 따름]).
- 읽기는 `department-calendar.tsx:208-216` 의 `Promise.all` 에 한 줄 추가, 실패해도 달력은 뜸(과업 마감과 같은 방식).

## 5. 권한 걸이(역할 기능과 만나는 점)
- DB: 위 `can_edit_project()` 하나. 역할 기능은 이 함수 본문만 "viewer 면 false" 로 바꿈.
- 화면: `ChecklistTab` 의 `canEdit` 값 하나(지금은 항상 true, `page.tsx` 에서 넘김). false 면 체크칸 `disabled`, 입력칸·×·날짜 고르기 숨김. 현재 팀 역할은 owner/member 둘뿐(`schema-team-memberships.sql:22`).

## 6. 작업 단계 (Opus 작은 일감, 각 단계 시험 먼저)
| 단계 | 파일 | 시험 먼저 | 끝난 기준 |
|---|---|---|---|
| C1 SQL | 새 `supabase/schema-checklist-items.sql`, `rollback-checklist-items.sql` | `tests/teams-data.cjs` 방식 새 `tests/checklist-data.cjs`: 다른 팀 insert 거절, 작성자 위조 불가, delete 불가 | 로컬 DB 시험 통과(실 DB 는 사장 적용) |
| C2 자료 함수 | 새 `src/lib/checklist-items.ts`(목록·추가·수정·체크·지우기·되돌리기·표 없음 오류·날짜 범위 읽기), `api/db/[...path]/route.ts:5` 에 표 이름 1개 추가 | 새 `tests/checklist-items.cjs`(`memo-items.cjs` 가짜 클라이언트 방식) | 시험 통과, 입력 객체 안 바꿈 |
| C3 탭 뼈대 | `lib/team/rooms.ts:3,16`, `team/hub-tabs.tsx:9-12,50`, `app/page.tsx:241-258` | `tests/rooms.cjs` 에 "tasks 저장→tasks 읽음, 모르는 값→team" | 탭 3개, 새로고침해도 유지 |
| C4 체크리스트 화면 | 새 `src/components/team/checklist-tab.tsx`, `checklist-project.tsx`(각 300줄 이하) | 새 `tests/checklist-tab.cjs`(브라우저): 추가→체크→취소선·회색→수정→지우기·되돌리기, `canEdit=false` 잠김, 폭 390px | 시험 통과 |
| C5 달력 연결 | `lib/project-deadlines.ts`(합치는 순수 함수), `department-calendar.tsx:208-216`, `team/deadline-items.tsx:15-33`, `team/month-deadline-list.tsx` | `tests/project-deadlines.cjs` 에 합치기·정렬·날짜 없는 건수, `department-dashboard.cjs` 에 칩 표시 | 시험 통과 + `test:data` 0 실패 |
- 순서: C1 → C2 → (C3 ∥ C4) → C5. C3·C4 는 파일이 달라 동시에 가능, C5 는 C2·C4 뒤.
- "역할 + 초대 메일" 기능과 겹침: 그쪽은 `account/team-settings.tsx`·`api/team/route.ts`·`schema-team-memberships` 계열, 이쪽은 손대지 않음 → **파일 겹침 없음**. 만나는 곳 2개: ① `can_edit_project` 함수 이름(누가 먼저 적용해도 안전하게 "없을 때만 생성"), ② `page.tsx` 의 `canEdit` 한 줄(역할 기능이 나중에 값만 바꿈). `page.tsx` 를 그쪽도 고치면 C3 을 먼저 끝내고 넘김.
- 범위 밖 발견(고치지 않음): `project_memo_items` 가 `/api/db` 허용 목록(`route.ts:5`)에 없음 → 월 주요사항 항목이 404 로 막힐 수 있음 [추정, 실행 미검증].
