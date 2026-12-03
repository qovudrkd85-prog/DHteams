# 한 사람이 여러 팀에 소속 — 설계서

- 작성: 2026-11-10 · 상태: 설계(코드·SQL 미변경) · 방향: 사장 승인 "소속 여러 개 + 지금 보는 팀 1개"
- 표시: [확인함] 파일을 직접 읽음 / [추정] 근거는 있으나 실행·검증 안 함
- 경로 기준: `teams/app/` (예: `supabase/schema-teams.sql`)

## 0. 한 줄 요약

`team_members.team_id` 칸을 **지우지 않고 뜻만 "지금 보는 팀"으로 바꾼다.** 소속은 새 표 `team_memberships`(여러 줄)에 둔다. DB 제약(복합 외래키)으로 "지금 보는 팀은 반드시 내 소속 중 하나"를 보장한다. 그러면 `current_team_id()` 에 기대는 기존 정책·트리거 대부분이 그대로 맞는다.

---

## 1. 현재 구조 — "팀 하나" 가정이 박힌 곳 [확인함]

### 1-1. SQL (`supabase/schema-teams.sql`)

| 종류 | 이름 | 줄 | 팀 하나 가정 | 바꿀 필요 |
|---|---|---|---|---|
| 칸 | `team_members.team_id` | 18, 25-31 | 사람당 팀 1개 | 뜻 변경(활성 팀) |
| 함수 | `current_team_id()` | 34-38 | 내 `team_id` 반환 | 소속 확인 추가 |
| 함수 | `has_team_account()` | 43-49 | `team_id is not null` | 그대로(=활성 팀 있음) |
| 함수 | `is_team_mate(p_member)` | 53-60 | **상대의 team_id = 내 팀** | **바꿈**(상대가 내 활성 팀 소속인지) |
| 함수 | `can_access_project/node`, `layout_in_my_team` | 64-94 | `current_team_id()` 비교 | 그대로 |
| 기본값 | `projects.team_id`, `office_layouts.team_id` | 111-112 | `current_team_id()` | 그대로 |
| 트리거 | `stamp_attendance_team()` | 123-146 | `team_members.team_id` 직접 읽음 | 그대로(활성 팀) |
| 트리거 | `scope_department_event()` | 183-211 | `current_team_id()` | 그대로 |
| 정책 | `teams_scoped` ×6 (projects·office_layouts·nodes·schedules·project_memos·file_logs) | 223-236 | `current_team_id()` | 그대로 |
| 정책 | `accounts_members_read` (team_members) | 238-240 | **상대의 team_id = 내 팀** | **바꿈** |
| 정책 | `accounts_attendance_*` ×3 | 242-254 | `current_team_id()` | 그대로 |
| 정책 | `presence_members_read/insert/update` | 256-267 | `is_team_mate` | **read 에 방 조건 추가** |
| 정책 | `accounts_events_read/create/edit` | 269-288 | 팀 일정=`current_team_id()`, 개인=작성자 | 그대로 |
| 정책 | `teams_read_own` | 294-296 | 내 팀 1개만 보임 | **바꿈**(내 소속 팀 전부) |
| RPC | `claim_office_seat` | 299-347 | `lock_team_actor().team_id` | 그대로 |
| 트리거 | `verify_team_write()` | 350-383 | `team_members.team_id` 직접 읽음 | 그대로 |
| RPC | `create_team` | 443-472 | **이미 팀 있으면 거절**(450-452) | **바꿈** |
| RPC | `join_team` | 474-496 | **이미 팀 있으면 거절**(481-483) | **바꿈** |
| RPC | `leave_team` | 499-527 | 내 team_id 를 null 로 | **바꿈**(소속 줄 삭제) |
| RPC | `regenerate_team_code` | 530-559 | 만든 사람이 아직 팀에 있는지 `team_id` 로 판단(541-543) | **바꿈**(역할로 판단) |

다른 SQL 파일:
- `schema-team-workspace.sql:21` — `team_attendance` 에 `unique (member_id, work_date)`. **사람당 하루 1줄** → 여러 팀이면 충돌(§7 결정 1).
- `schema-office-presence.sql:137` — `team_presence.member_id` 가 기본키. **사람당 위치 1개.** 활성 팀이 1개라 유지 가능.
- `schema-office-presence.sql:206-261` `protect_office_seat_owners` — 팀 가정 없음(자리 주인만 확인). 그대로.
- `schema-accounts.sql:10`, `schema-office-presence.sql:9` — 옛 SQL 재실행 차단 가드(`to_regclass('public.teams')`). 같은 방식의 가드가 `schema-teams.sql` 에도 필요해짐(§3).
- 역할 칸 없음. 팀장 = `teams.created_by`(11줄). `team_members.role` 은 직책 글자(권한 아님).
- 추방 기능 없음(RPC 는 create/join/leave/regenerate 4개뿐).

### 1-2. 앱

| 파일 | 줄 | 내용 |
|---|---|---|
| `src/lib/server-auth.ts` | 125-145 | `team_members.team_id` → `teams` 1건 조회 → `account.team`(1개). 137줄: 만든 사람이 팀에 있는지 `team_id` 로 확인 |
| `src/lib/account/types.ts` | 3-16 | `TeamSpace` 1개, `AccountIdentity.team: TeamSpace \| null` |
| `src/app/api/team/route.ts` | 5-6, 34-38 | action 4개(create/join/leave/regenerate). 전환 없음 |
| `src/app/api/db/[...path]/route.ts` | 5-6, 30-33 | 표 허용목록 + 요청 머리글 허용목록(팀 머리글 없음) |
| `src/components/account/provider.tsx` | 84-94, 158-161, 172-174 | 30초·포커스마다 세션 새로고침, 탭 간 BroadcastChannel, **팀 id 가 바뀌면 화면 전체 다시 그림**(172줄), 팀 없으면 `TeamGate` |
| `src/components/account/team-gate.tsx` | 15-32 | 팀 없을 때 만들기/참가 화면 |
| `src/components/account/team-settings.tsx` | 18-80 | "현재 팀", 초대코드, 나가기 |
| `src/components/account/settings-dialog.tsx` | 95-97 | 설정 창의 팀 탭 |
| `src/components/app-header.tsx` | 25-39 | 상단 줄. 팀 이름·전환 없음 |
| `src/lib/team/workspace.ts` | 17, 100, 116-158 | `TeamMember.team_id`, 팀원 목록, 출퇴근(`onConflict: "member_id,work_date"` 131줄) |
| `src/lib/department-events.ts` | 55, 97-165 | 일정 읽기·쓰기(팀 칸은 서버가 정함) |
| `src/lib/supabase/client.ts` | 10-15 | 브라우저 → `/api/db` 프록시 경유 |

### 1-3. 시험

- `tests/teams-data.cjs` (PGlite, 실제 SQL 실행) — 75줄 "두 번째 팀 만들기 거절", 90줄 "이미 팀 있으면 참가 거절", 65줄 team_id 직접 수정 거절, 164-194줄 나가기·코드 재발급. **뒤집어야 할 단언이 여기 있음.**
- `tests/account-server.cjs` — 가짜 Supabase(72-98줄)가 `member.team_id` 1개로 흉내. 319줄 `account.team` 모양 단언.
- `tests/helpers/account-mock.cjs:20` — 브라우저 시험용 `team` 1개 고정값.
- `scripts/prepare-account-upgrade.cjs:6,30` — `schema-teams.sql` → `artifacts/setup/teams-multi-team-upgrade.sql` 묶음 생성. (이 파일의 "multi-team"은 "팀이 여러 개 존재"라는 뜻. 이번 기능과 이름이 헷갈리므로 새 파일은 `memberships` 로 부른다.)

---

## 2. 목표 스키마

### 2-1. 활성 팀 저장 위치 — 추천: **DB 칸(`team_members.team_id` 재사용)**

| 안 | 장점 | 단점 |
|---|---|---|
| **A. DB 칸(추천)** | RLS 가 그대로 `auth.uid()` 만으로 판단. 기존 함수·트리거 9개 무수정. 데스크톱 앱도 자동으로 따라옴 | 폰·PC 가 같은 활성 팀을 공유 |
| B. 쿠키/머리글 | 기기마다 다른 팀을 동시에 볼 수 있음 | 모든 정책이 요청 머리글을 믿어야 함. 프록시·데스크톱·RPC 경로마다 전달 누락 위험. 변경 범위 큼 |

이유 한 줄: 보안 판단을 DB 한 곳에 두고, 기존 정책을 가장 적게 건드린다.

**A안의 동시 사용 동작(명시):**
- 같은 브라우저의 다른 탭: 전환 즉시 따라옴(BroadcastChannel, provider 91-94줄) → 화면 다시 그림(172줄). [확인함: 기존 동작]
- 폰/PC 동시 사용: 한쪽에서 전환하면 다른 쪽은 **최대 30초 안에**(또는 창에 포커스가 올 때) 같은 팀으로 바뀐다(provider 86-89줄). 기기별로 다른 팀을 동시에 볼 수는 없다.
- 그 30초 사이의 "낡은 화면" 문제: A팀 화면에서 새 과업을 만들면 서버는 활성 팀(B)에 넣는다 → **엉뚱한 팀에 생성**. 대응은 §2-4 "기대 팀 확인".

### 2-2. 새 표와 제약 (스케치 — 실행 금지, 구현 단계에서 확정)

```sql
-- 소속: 사람 × 팀, 여러 줄
create table if not exists public.team_memberships (
  member_id uuid not null references public.team_members(id) on delete cascade,
  team_id   uuid not null references public.teams(id) on delete cascade,
  role      text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (member_id, team_id)
);
create index if not exists team_memberships_team_idx on public.team_memberships (team_id);

-- 기존 데이터 이전 (재실행 안전)
insert into public.team_memberships (member_id, team_id, role)
select m.id, m.team_id, case when t.created_by = m.id then 'owner' else 'member' end
from public.team_members m join public.teams t on t.id = m.team_id
where m.team_id is not null
on conflict do nothing;

-- 핵심 불변식: 활성 팀은 반드시 내 소속. 소속 줄이 지워지면 활성 팀만 자동으로 비움.
-- (id, team_id) 복합 외래키. team_id 가 null 이면 검사 안 함.
alter table public.team_members drop constraint if exists team_members_active_team_fkey;
alter table public.team_members add constraint team_members_active_team_fkey
  foreign key (id, team_id) references public.team_memberships (member_id, team_id)
  on delete set null (team_id);   -- [추정] 칸 지정 SET NULL 은 PostgreSQL 15+ 문법. Supabase·PGlite 판 확인 필요
-- 15 미만이면: team_memberships AFTER DELETE 트리거로 같은 일을 한다.

alter table public.team_memberships enable row level security;
revoke all on table public.team_memberships from public, anon, authenticated;
grant select on table public.team_memberships to authenticated;   -- 쓰기는 RPC 만
grant all on table public.team_memberships to service_role;
```

### 2-3. 함수·정책 변경

```sql
-- 활성 팀: 소속일 때만 값. (외래키가 이미 보장하지만 한 번 더 확인)
create or replace function public.current_team_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select m.team_id from public.team_members m
  where m.user_id = (select auth.uid())
    and exists (select 1 from public.team_memberships s
                where s.member_id = m.id and s.team_id = m.team_id);
$$;

-- 정책 안에서 재귀 없이 쓰는 도우미
create or replace function public.my_team_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select s.team_id from public.team_memberships s
  join public.team_members m on m.id = s.member_id
  where m.user_id = (select auth.uid());
$$;

-- "상대가 내 활성 팀 소속인가" (전: 상대의 team_id = 내 팀)
create or replace function public.is_team_mate(p_member uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team_memberships s
                 where s.member_id = p_member and s.team_id = public.current_team_id());
$$;

-- 팀원 목록: 나 자신 + 내 활성 팀 소속
drop policy if exists accounts_members_read on public.team_members;
create policy accounts_members_read on public.team_members for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_team_mate(id)));

-- 팀 표: 내가 소속된 팀 전부(전환 메뉴용)
drop policy if exists teams_read_own on public.teams;
create policy teams_read_own on public.teams for select to authenticated
  using (id in (select public.my_team_ids()));

-- 소속 표: 내 줄 + 내 활성 팀의 줄
create policy memberships_read on public.team_memberships for select to authenticated
  using (member_id = (select public.current_team_member_id())
         or team_id = (select public.current_team_id()));

-- 위치: 다른 팀 방에 있는 동료의 위치는 안 보임 (팀 간 분리)
drop policy if exists presence_members_read on public.team_presence;
create policy presence_members_read on public.team_presence for select to authenticated
  using (public.is_team_mate(member_id)
         and (layout_id is null or public.layout_in_my_team(layout_id)));
```

주의: `accounts_members_read` 로 `team_members.team_id`(=상대가 지금 보는 팀)가 같은 팀원에게 읽힌다. 다른 팀의 id 가 새는 것이므로 **앱은 팀원 조회에서 `team_id` 를 고르지 않고**(workspace.ts:100 의 `select("*")` 를 칸 지정으로), 가능하면 칸 권한(`revoke select (team_id)`)도 검토. [추정: 칸 권한 변경이 `select("*")` 호출을 깨뜨리므로 앱 수정과 같은 단위에서]

RPC:

| RPC | 바뀌는 동작 | 서명 |
|---|---|---|
| `create_team(p_name)` | "이미 팀 있음" 거절 삭제. 소속 줄(owner) 추가 → 활성 팀을 새 팀으로 → 방 6개 생성 | 유지 |
| `join_team(p_code)` | 거절 삭제. 소속 줄 추가(이미 소속이면 `23514` "이미 이 팀 소속입니다") → 활성 팀을 그 팀으로. 팀에 아무도 없었으면 owner | 유지 |
| `switch_team(p_team uuid)` **신규** | `lock_team_actor()` → 소속 아니면 `42501` → 내 위치(`team_presence`) 삭제 → `team_id := p_team`. 자리(책상)는 팀마다 남김 | 신규 |
| `leave_team()` | **활성 팀**에서 나감: 그 팀 자리 비움·위치 삭제(기존 508-522줄 그대로) → 소속 줄 삭제 → 활성 팀 = 남은 소속 중 가장 최근 가입, 없으면 null | 유지 |
| `regenerate_team_code()` | 권한 판단을 `role = 'owner'` 로. owner 가 한 명도 없으면 누구나(기존 규칙 유지) | 유지 |

서명을 유지하는 이유: PostgREST 는 같은 이름·다른 인자 함수를 헷갈린다. 옛 앱도 그대로 동작한다(§3).

상한: 한 사람 소속 팀 최대 20개(`create_team`/`join_team` 에서 확인) — 목록 폭주 방지용 안전값.

### 2-4. 기대 팀 확인 (낡은 화면의 잘못된 쓰기 방지)

- 브라우저 클라이언트(`src/lib/supabase/client.ts`)가 모든 요청에 `x-teams-team: <화면이 보고 있는 팀 id>` 를 붙인다.
- `/api/db` 프록시가 이 머리글을 Supabase 로 전달한다(허용목록 6줄에 추가).
- `current_team_id()` 에 조건 한 줄: 머리글이 있고 활성 팀과 다르면 **null 반환** → 읽기는 빈 결과, 쓰기는 정책 위반(42501)으로 막힘.

```sql
-- current_team_id() where 절에 추가
and coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-teams-team', m.team_id::text)
    = m.team_id::text
```

- 앱은 42501 을 받으면 세션을 새로고침한다(→ 새 팀 화면으로 다시 그림).
- 머리글이 없으면 지금처럼 동작(데스크톱 앱, 옛 앱 호환).
- [추정] PostgREST 의 `request.headers` 설정값은 문서화된 기능이나 이 프로젝트 Supabase 에서 실측 안 함. M5 에서 시험 DB 로 먼저 확인. 안 되면 대안: 프록시가 쓰기 요청마다 활성 팀을 1회 조회해 다르면 409.

---

## 3. 이전 순서 (무중단 · 되돌림 가능)

원칙: **새 SQL 은 옛 앱과 호환**된다(RPC 이름·서명 유지, `team_members.team_id` 유지). 그래서 "SQL 먼저 → 앱 나중" 이 가능하고, 이는 기존 관례와 같다(`prepare-account-upgrade.cjs:39` "앱 배포 전에 SQL 실행").

| 단계 | 할 일 | 확인 | 되돌리기 |
|---|---|---|---|
| 0 | 실서버 백업: `team_members(id, team_id)`, `teams` 를 SQL Editor 에서 CSV 로 내보내기. 사전 점검 쿼리 실행(아래) | 줄 수 기록 | — |
| 1 | PGlite 시험(`tests/teams-data.cjs` 확장판)으로 새 SQL + 이전 + 되돌림 SQL 전부 통과 | 시험 0 실패 | 코드만 되돌림 |
| 2 | **시험용 Supabase 프로젝트**에 실서버 복사본(또는 같은 모양 자료)으로 실행. 옛 앱 빌드로 로그인·과업·일정·자리 확인 | 옛 앱 정상 | 되돌림 SQL 실습 |
| 3 | **사장 승인** 후 실서버에 `schema-team-memberships.sql` 실행(한 트랜잭션, 오류 시 전부 취소) | 점검 쿼리: 소속 줄 수 = 팀 있는 사람 수 | 되돌림 SQL |
| 4 | 새 앱 배포(Vercel) | 전환 메뉴 동작 | 앱만 이전 배포로(SQL 은 호환이라 그대로 둬도 됨) |
| 5 | 1~2주 뒤 정리(선택): 칸 이름 `team_id` → `active_team_id` 는 **하지 않는 것을 추천**(데스크톱·옛 앱 깨짐, 이득 없음) | — | — |

사전·사후 점검 쿼리:

```sql
-- 전: 팀 있는 사람 수
select count(*) from public.team_members where team_id is not null;
-- 후: 같아야 함
select count(*) from public.team_memberships;
-- 후: 활성 팀이 소속이 아닌 사람 = 0 이어야 함
select count(*) from public.team_members m where m.team_id is not null and not exists
  (select 1 from public.team_memberships s where s.member_id = m.id and s.team_id = m.team_id);
-- 후: owner 없는 팀 목록(만든 사람이 이미 떠난 팀 — 정상일 수 있음, 기록만)
select t.id, t.name from public.teams t where not exists
  (select 1 from public.team_memberships s where s.team_id = t.id and s.role = 'owner');
```

되돌림 SQL(`supabase/rollback-team-memberships.sql` 로 따로 둠 — 스케치):

```sql
begin;
-- 1) 활성 팀 제약 제거 (team_members.team_id 값은 그대로 남음 = 각자 마지막으로 보던 팀)
alter table public.team_members drop constraint if exists team_members_active_team_fkey;
-- 2) 신규 RPC 제거
drop function if exists public.switch_team(uuid);
-- 3) 옛 함수·정책·RPC 본문 복원: schema-teams.sql 의 34-38, 53-60, 238-240, 256-258, 294-296, 443-559 줄 내용을 그대로 붙임
--    (schema-teams.sql 자체엔 재실행 가드를 넣을 것이므로 통째 재실행이 아니라 복원용 사본을 이 파일에 둔다)
-- 4) (결정 1 채택 시) 출퇴근 고유키 복원 — 같은 날 두 팀 기록이 있으면 실패하므로 먼저 확인
-- 5) team_memberships 표는 지우지 않는다(다시 올릴 때 재사용). 정책만 제거.
drop policy if exists memberships_read on public.team_memberships;
drop function if exists public.my_team_ids();
notify pgrst, 'reload schema';
commit;
```

되돌림의 한계(정직하게): 되돌리면 두 번째 이후 소속은 **화면에서 사라진다**(표에는 남음). 그 팀의 자료는 지워지지 않는다.

재실행 가드: 새 SQL 설치 뒤 `schema-teams.sql` 을 다시 돌리면 "팀 하나" 규칙으로 돌아간다. `schema-accounts.sql:10` 과 같은 방식으로 `schema-teams.sql` 맨 위에 `to_regclass('public.team_memberships')` 가드를 넣는다(M1).

---

## 4. 보안

| 항목 | 규칙 | 지키는 곳 |
|---|---|---|
| 소속 아닌 팀으로 전환 | 거절(42501) | `switch_team` 검사 + 복합 외래키(직접 UPDATE 로도 불가) + `team_id` 는 UPDATE 권한 없음(기존, schema-teams 33줄 주석·시험 65줄) |
| 소속 표 직접 쓰기 | 불가 | insert/update/delete 권한 없음, RPC(SECURITY DEFINER)만 |
| 다른 팀 자료 읽기 | 활성 팀 것만. 소속이어도 **지금 안 보는 팀 자료는 안 보임** | 기존 `teams_scoped` 등(무수정) |
| 탈퇴 시 활성 팀 | 남은 소속 중 최근 가입 팀으로, 없으면 null → 팀 만들기/참가 화면 | `leave_team` |
| 소속 줄이 다른 경로로 지워짐(팀 삭제 등) | 활성 팀 자동 null | 외래키 `on delete set null (team_id)` |
| 추방 | **지금 기능 없음.** 만들 경우 `remove_team_member(p_member)`: owner 만, 자기 자신 불가, 대상의 그 팀 자리·위치 정리 후 소속 줄 삭제 → 대상의 활성 팀은 외래키가 비움 | 이번 범위 밖 추천(§7 결정 3) |
| 팀별 역할 | 역할은 `team_memberships.role` (팀마다 다름). 권한 판단은 항상 **활성 팀의 역할**로. `account.team.is_owner` 도 활성 팀 기준 | `regenerate_team_code`, `server-auth.ts` |
| 마지막 팀장 탈퇴 | 다른 팀원이 있으면 **가장 오래된 팀원을 owner 로 승격** 후 나감. 혼자면 팀은 빈 채로 남고(자료 보존), 초대코드로 다시 들어오는 첫 사람이 owner | `leave_team`, `join_team` |
| 초대코드 노출 | 소속 팀 전부의 코드를 볼 수 있게 됨(지금은 1개). 전환 메뉴 조회는 `id,name` 만 고른다 | `server-auth.ts` |
| 동시 요청 | 모든 RPC 가 `lock_team_actor()`(내 줄 FOR UPDATE) 먼저 → 전환과 쓰기 경합은 기존 `verify_team_write` 의 `for key share nowait`(360줄)가 재시도 가능한 오류로 바꿈 | 기존 구조 유지 |
| 개인 일정 | 팀 무관(작성자 기준). 전환·탈퇴에도 그대로 | 기존 정책 272줄(무수정) |

---

## 5. 작업 단위 (TDD · 각각 따로 커밋)

순서: 시험 먼저 실패(RED) → 구현(GREEN). SQL 시험은 PGlite(`tests/teams-data.cjs` 방식), 서버 시험은 가짜 Supabase(`tests/account-server.cjs`).

### M1 — 소속 표·이전·불변식 (SQL)
- 파일: `supabase/schema-team-memberships.sql`(신규), `supabase/schema-teams.sql`(맨 위 재실행 가드만), `tests/team-memberships-data.cjs`(신규), `package.json` `test:data` 에 추가
- 할 일: §2-2 표·이전·외래키·권한, `current_team_id()`·`my_team_ids()`·`is_team_mate()`·정책 4개(§2-3)
- 완료 기준(단언):
  - 옛 자료(팀 있는 사람 3, 없는 사람 1)에 실행 → 소속 3줄, 만든 사람만 owner
  - 두 번 실행해도 줄 수 같음
  - `update team_members set team_id = <비소속 팀>` (서비스 권한으로도) → 외래키 위반
  - 소속 줄 삭제 → 그 사람 `team_id` 만 null, 다른 칸 그대로
  - 설치 뒤 `schema-teams.sql` 재실행 → P0001 거절
  - **옛 `teams-data.cjs` 의 격리 단언(과업·노드·자리·위치·팀원)이 그대로 통과**

### M2 — RPC: 만들기·참가 = 추가, 전환, 나가기 (SQL)
- 파일: 위 SQL 파일, 위 시험 파일, `tests/teams-data.cjs`(75·90줄 단언 뒤집기)
- 완료 기준:
  - alice 가 A 만든 뒤 B 만들기 → 성공, 소속 2줄, 활성 = B
  - bob 이 A·B 코드로 차례로 참가 → 소속 2줄, 같은 코드 재참가 → 23514
  - `switch_team(비소속)` → 42501, `switch_team(A)` → `current_team_id()` = A, 내 `team_presence` 줄 없음
  - A 활성일 때 B 의 과업·방·팀 일정·출퇴근·팀원이 **0건**, 전환하면 반대
  - 개인 일정은 A·B 어디서나 보임
  - carol(A 만 소속)이 보는 팀원 목록에 "지금 B 를 보는 alice" 가 **여전히 있음**
  - alice 가 B 방에 있을 때 carol 에게 alice 위치 줄 안 보임
  - `leave_team()` → 활성 팀 소속 줄 삭제·그 팀 자리만 비움·다른 팀 자리 유지·활성 = 남은 팀
  - owner 나가기 → 가장 오래된 팀원 owner 승격, 혼자였으면 팀 남고 다음 참가자 owner
  - 코드 재발급: A 에선 owner 라 성공, B 에선 member 라 42501
  - 21번째 팀 → 거절

### M3 — 출퇴근 팀별 분리 (SQL + 앱) — §7 결정 1 이 "팀별"일 때만
- 파일: SQL 파일, `src/lib/team/workspace.ts`(131줄 `onConflict` → `member_id,team_id,work_date`), 시험
- 완료 기준: 같은 날 A 출근 후 B 로 전환 → B 에서 출근 성공(2줄), 각 팀에서 자기 팀 줄만 보임

### M4 — 서버: 세션에 팀 목록, 전환 API
- 파일: `src/lib/account/types.ts`(`AccountIdentity.teams: {id,name,is_owner}[]` 추가, `team` 유지), `src/lib/server-auth.ts`(125-145: 소속 목록 조회 추가, 137줄 판단을 역할로), `src/app/api/team/route.ts`(action `switch` + `teamId` uuid 검증), `tests/account-server.cjs`(가짜 서버를 소속 여러 개로), `tests/helpers/account-mock.cjs`
- 완료 기준:
  - `/api/session` 응답: `account.team` = 활성 팀(모양 유지 — 데스크톱 호환), `account.teams` = 소속 전부(초대코드 없음)
  - `POST /api/team {action:"switch", teamId}` → `rpc/switch_team` 호출, 응답의 `account.team.id` 변경
  - `teamId` 가 uuid 아님 → 400(업스트림 호출 없음), RPC 42501 → 403
  - 팀 있는 상태에서 `create`·`join` → 200

### M5 — 기대 팀 확인(§2-4)
- 파일: SQL 파일(`current_team_id()` 한 줄), `src/app/api/db/[...path]/route.ts`(6줄 허용목록), `src/lib/supabase/client.ts`(머리글 부착), `src/components/account/provider.tsx`(42501 → 새로고침 [추정: 오류 처리 위치는 구현 때 확인])
- 완료 기준:
  - PGlite: `set_config('request.headers','{"x-teams-team":"<B>"}')` + 활성 A → `current_team_id()` null, 과업 insert 거절. 머리글 없음 → A
  - 서버 시험: 프록시가 `x-teams-team` 을 업스트림에 전달, 그 외 임의 머리글은 여전히 전달 안 함
  - 시험 Supabase 에서 실측 1회(머리글 방식이 실제로 먹는지). 안 먹으면 프록시 409 대안으로 전환

### M6 — 화면: 상단 [팀 바꾸기] 메뉴
- 파일: `src/components/app-header.tsx`(Teams 로고 옆에 현재 팀 이름 단추 → 펼침 메뉴: 소속 팀 목록(현재 팀 체크) / 구분선 / "초대코드로 참가" / "새 팀 만들기"), `src/components/account/team-switcher.tsx`(신규), `src/components/account/provider.tsx`(`teamAction` 에 switch), `src/components/account/team-gate.tsx`(참가·만들기 폼을 메뉴에서 재사용하도록 분리), `tests/account-browser.cjs` 또는 신규 브라우저 시험
- 규칙: 새 탭·새 단추 줄 추가 금지 — 입구는 이 메뉴 하나. 팀이 1개여도 메뉴는 보임(참가·만들기 입구).
- 완료 기준(브라우저):
  - 메뉴에 소속 팀 2개, 현재 팀 표시
  - 다른 팀 선택 → 팀 방·달력·과업 목록이 그 팀 것으로(화면 다시 그림), 내 정비실 개인 일정은 그대로
  - 팀 있는 상태에서 "초대코드로 참가" → 팀 3개, 새 팀으로 이동
  - 폭 375px 에서 메뉴가 잘리지 않음

### M7 — 팀 설정 문구·나가기
- 파일: `src/components/account/team-settings.tsx`(30·69줄 문구: 나간 뒤 다른 팀으로 이동함을 안내, "만든 사람" → "팀장"), `src/components/account/settings-dialog.tsx`
- 완료 기준: 팀 2개에서 나가기 → 설정 창 닫히고 남은 팀 화면. 팀 1개에서 나가기 → 팀 만들기/참가 화면(기존 동작)

### M8 — 묶음·문서
- 파일: `scripts/prepare-account-upgrade.cjs`(묶음 `teams-memberships-upgrade.sql` 추가), `supabase/rollback-team-memberships.sql`, `supabase/README.md`(실행 순서)
- 완료 기준: PGlite 에서 "설치 → 되돌림 → 옛 `teams-data.cjs` 단언 통과 → 재설치" 한 바퀴

의존: M1 → M2 → (M3) → M4 → M5 → M6 → M7 → M8. M3·M5 는 빼도 나머지가 동작한다.

---

## 6. Work Organizer(데스크톱) 연동

현재 [확인함] (`work-organizer/desktop/src/main/teams/`):
- `teamsClient.ts:2,118-136` — `/api/session` 과 `/api/db` 프록시만 사용(Supabase 직접 호출 없음). `teamsClient.ts:18` 세션에서 `team: {id, name} | null` 을 읽음.
- `teamsEvents.ts:166,183` — **쓰기는 개인 일정(`visibility: 'private'`)만.** 읽기는 `department_events`·`schedules`·`projects`(`teamsIpc.ts:123-136`).
- RPC 호출 없음(프록시가 RPC 를 막음, db route 12-13줄).

영향:
- 개인 일정 읽기·쓰기: **영향 없음**(팀 무관).
- 팀 일정·과업 일정 읽기: **웹에서 지금 보는 팀의 것**이 나온다. 웹에서 팀을 바꾸면 데스크톱 내용도 다음 조회 때 바뀐다. 데스크톱엔 전환 수단이 없다.
- `account.team` 모양을 유지하므로(M4) 데스크톱 코드는 **수정 없이 동작**. [추정: 데스크톱은 다른 세션이 수정 중이라 최신 코드 기준 재확인 필요]
- `x-teams-team` 머리글을 안 보내므로 M5 의 확인은 데스크톱에 적용되지 않음(=지금과 같은 동작).

대응(이번 범위): 코드 변경 없음. 데스크톱 화면에 "DH Teams 에서 보는 팀: ○○" 이름 표시만 권장(이미 `team.name` 을 받음). 통합 달력에서 **모든 소속 팀 일정을 한꺼번에** 보려면 별도 읽기 전용 경로(예: `my_team_events(start,end)` RPC + 전용 API)가 필요 — "팀 간 완전 분리"와 부딪히므로 §7 결정 4.

데스크톱 담당 세션에 전달할 한 줄: "`/api/session` 의 `account.team` 은 계속 활성 팀 1개. 새로 `account.teams` 배열이 생기지만 안 써도 됨."

---

## 7. 사장 결정이 필요한 것

1. **출퇴근 기록을 팀별로 따로 둘까?** — 추천: **팀별로 따로**(M3). 이유: 지금 구조(하루 1줄)는 A팀에 출근한 날 B팀에서 출근이 막히고 오류가 난다. 대안: 출퇴근은 사람 기준 1줄로 하고 모든 소속 팀에 보이게(정책 변경 더 큼).
2. **폰·PC 가 같은 "지금 보는 팀"을 공유해도 될까?** — 추천: **공유(DB 칸)**. 이유: 보안 판단이 DB 한 곳에 남고 변경이 가장 작다. 한쪽에서 바꾸면 다른 쪽도 30초 안에 바뀐다. 기기별로 다른 팀을 동시에 보려면 B안(범위 2배 이상).
3. **팀장의 팀원 내보내기(추방)를 이번에 넣을까?** — 추천: **이번엔 빼고 다음 단계**. 이유: 지금도 없는 기능이고, 소속 구조가 먼저 안정돼야 한다. 구조는 추방을 받을 수 있게 만들어 둔다(§4).
4. **통합 달력/데스크톱에서 모든 소속 팀 일정을 한눈에 볼까?** — 추천: **이번엔 활성 팀만**. 이유: "팀 간 완전 분리"를 먼저 지키고, 통합 보기는 읽기 전용 별도 경로로 나중에 추가하는 편이 안전하다.

(결정 없이 기본값으로 진행하는 것: 팀장 혼자 나가면 가장 오래된 팀원이 팀장 / 빈 팀은 자료 보존 / 소속 상한 20 / 직책(`role` 글자)은 사람 기준 그대로 / 만들기·참가 직후 그 팀으로 이동.)

---

## 8. 위험 상위 3개

1. **낡은 화면에서 엉뚱한 팀에 쓰기** — 다른 기기에서 전환한 뒤 30초 안에 과업·방·팀 일정을 만들면 새 활성 팀에 들어간다. 대응: M5(기대 팀 확인). M5 의 머리글 방식은 [추정]이라 시험 DB 실측이 선행. M5 를 미루면 이 위험은 그대로 남는다.
2. **"상대의 team_id" 로 판단하던 곳을 하나라도 놓침** — `is_team_mate`, `accounts_members_read`, `regenerate_team_code` 541줄, `server-auth.ts` 137줄. 놓치면 다른 팀을 보고 있는 동료가 목록에서 사라지거나(이름 빈칸·자리 주인 표시 깨짐) 권한 판단이 틀린다. 대응: M2 의 "다른 팀 보는 동료가 여전히 보인다" 단언.
3. **실서버 이전·되돌림** — 복합 외래키의 `set null (칸)` 문법이 DB 판에 따라 안 될 수 있고[추정], 되돌리면 두 번째 소속이 화면에서 사라진다. 대응: 시험 Supabase 에서 설치→옛 앱 확인→되돌림까지 실습한 뒤에만 실서버(사장 승인), 실행 전 CSV 백업.

확인 못 한 것(미검증): Supabase PostgreSQL 판 번호, PostgREST `request.headers` 실동작, Realtime 사용 여부(`src` 에서 `.channel(` 검색 0건 → 미사용 [추정]), 데스크톱 최신 수정본.

---

## 9. 구현 기록 (2026-11-11, Opus)

설계대로 M1~M8 순서. 시험은 전부 로컬(PGlite·가짜 Supabase). 어떤 Supabase 에도 적용·접속하지 않음.

| 단위 | 커밋 | 시험 | 결과 |
|---|---|---|---|
| M1 소속 표·이전·불변식 | `6313e34` | `node tests/team-memberships-data.cjs` (RED: SQL 없음 ENOENT, 재실행 가드 없음 "Missing expected rejection") / `node tests/teams-data.cjs` | 통과 |
| M2 RPC 만들기·참가·전환·나가기 | `f4209ab` | RED: 옛 create_team 이 외래키 위반 / 위 시험 + `node tests/teams-data.cjs --memberships` | 통과 |
| M3 출퇴근 팀별 | `d8492fd` | RED: `on conflict (member_id, team_id, work_date)` 맞는 키 없음 | 통과 |
| M4 세션 팀 목록·전환 API | `ef5c338` | `tests/account-server.cjs` 확장(가짜 서버에 소속 여러 개). 빌드 금지로 미실행 → 타입검사만 | 미실행 |
| M5 기대 팀 확인 | `680c766` | RED: 머리글 B·활성 A 인데 A 반환 / PGlite 통과. 프록시 전달 시험은 account-server.cjs(미실행) | SQL 통과 |
| M6 상단 팀 바꾸기 메뉴 | `e48f385` | 신규 `tests/team-switcher.cjs`(브라우저). 빌드 금지로 미실행 | 미실행 |
| M7 팀 설정 문구·나가기 | `f097c49` | team-switcher.cjs 에 "팀 여러 개에서 나가기" 추가(미실행) | 미실행 |
| M8 묶음·되돌림·문서 | `dd8c289` (+ `ed6800a`: 다른 세션의 미커밋 test:data 항목이 섞여 들어간 것을 커밋에서만 뺌) | RED: 되돌림 SQL 없음 ENOENT / `node tests/teams-data.cjs --rollback`(설치→되돌림→옛 단언→재설치) + 묶음 파일 PGlite 실행 확인 | 통과 |

설계와 다르게 한 것(최소 수정):
- 출퇴근 고유키 변경(M3)은 옛 앱의 출근 버튼과 호환되지 않음(PostgREST on_conflict 가 키를 못 찾음). "SQL 먼저 → 앱 바로" 순서로 짧게 줄이고 README 에 적음.
- 만들기·참가도 전환처럼 내 위치(team_presence)를 지움(다른 팀 방에 캐릭터가 남지 않게). 공통 도우미 `move_to_team`, 상한 `check_team_limit`(20개, 23514).
- `join_team` 이 팀 줄을 FOR UPDATE 로 잠금(빈 팀에 둘이 동시에 들어와 둘 다 팀장이 되는 것 방지). `leave_team` 도 같은 순서로 잠금.
- 되돌림 SQL 은 소속 표를 지우지 않고 `team_memberships_rolled_back` 으로 이름을 바꿈(설계: 표 그대로 둠). 이유: 표를 그대로 두면 되돌린 동안 나간 팀의 소속 줄이 재설치 때 되살아남 + `schema-teams.sql` 재실행 가드가 영원히 막힘. 같은 날 두 팀 출근 기록이 있으면 되돌림이 멈춤.
- 머리글 확인(M5)은 프록시가 uuid 모양일 때만 전달. 403 을 받으면 화면이 세션을 다시 읽음(`teams:team-check` 이벤트).
- 서버 세션: 소속 표가 없는 DB(SQL 미적용)면 옛 방식(만든 사람=팀장)으로 활성 팀 1개만 목록에.
- M7 `settings-dialog.tsx` 는 바꿀 문구가 없어 그대로.
- 팀원 목록 `team_id` 칸 노출(§2-3 주의)은 이번에 손대지 않음 — 남은 위험.

전체 확인: `npm run test:data` exit 0, PASS 15줄(내 것: teams-data 3모드, team-memberships-data 4묶음). 타입검사(`tsc --noEmit`, src 만) 내 파일 오류 0 — 남은 3건(RouteContext·LayoutProps·PageProps)은 Next 자동 생성 타입이 없어서 나는 기존 오류. eslint(바꾼 파일 15개) 0.
`npm run db:prepare` 로 만든 `teams-memberships-upgrade.sql` → `teams-memberships-rollback.sql` → 다시 upgrade 를 PGlite 에서 차례로 실행해 오류 없음.

미실행(빌드 금지 지시로 대기): `tests/account-server.cjs`(M4·M5 서버), `tests/team-switcher.cjs`(M6·M7 브라우저). 빌드 뒤 `TEST_BASE_URL=http://127.0.0.1:3015 node tests/team-switcher.cjs` 와 사본 폴더에서 `node tests/account-server.cjs` 를 돌려야 함. 이 둘은 RED 를 따로 보지 못함(빌드 1회 규칙).

원격 적용 순서(사장 승인 필요, 아직 안 함): §3 표 0~4 그대로. 파일은 `artifacts/setup/teams-memberships-upgrade.sql`, 되돌림은 `teams-memberships-rollback.sql`. 시험용 Supabase 실측 항목: PostgreSQL 판(15+), `request.headers` 머리글 동작(M5), 옛 앱 출근 버튼이 SQL~앱 배포 사이에 막히는 시간.

### 9-1. 빌드·서버·브라우저 시험과 리뷰 반영 (2026-11-11 오후)

- 사본 `E:\개인 FIle\01_Projects\_scratch\dh-teams-multiteam\appbuild`(.env 파일 제외, node_modules 정션). 1차 빌드(M1~M8 커밋 상태):
  - `node tests/account-server.cjs` PASS (가짜 Supabase만 사용, SUPABASE_URL 을 loopback 가짜로 덮음)
  - `TEST_BASE_URL=http://127.0.0.1:3015 node -r slow-env.cjs tests/team-switcher.cjs` PASS (아래 환경 문제 때문에 slow-env 사용)
  - 이 PC 환경 문제: Playwright 라우트(mock)를 하나라도 걸면 첫 화면 로드가 ~34초(라우트 없으면 2.7초). 기존 `account-browser.cjs` 도 같은 30초 시간초과로 실패 → 코드 문제 아님. 시험 파일은 그대로 두고 `node -r _scratch\dh-teams-multiteam\slow-env.cjs`(Playwright 기본 시간초과만 늘림)로 실행.
- 리뷰(SQL `review-sql.md` H0/M3/L6, 앱 `review-app.md` H1/M6/L6) 반영:
  - SQL 커밋 `cbef79d`: 옛 화면의 나가기·코드 재발급 거절(`check_screen_team`), 위치는 같은 팀을 보고 있는 동료끼리만(`is_viewing_my_team`, 방 밖 포함), 이전된 소속 joined_at=프로필 생성 시각, 출퇴근 키 `nulls not distinct`, 팀 행 잠금 `for no key update`, PG15 미만이면 설치 중단. 되돌림 SQL 도 새 함수 제거.
  - 앱 커밋 `c5ea1aa`: 출근 upsert 42P10 이면 옛 키로 재시도(SQL 적용 전·되돌린 뒤에도 출근 가능), /api/team 나가기·재발급이 화면의 팀을 머리글로 보냄, 프록시가 잘못된 팀 머리글은 400, 403 세션 재확인 3초 간격, 세션 응답과 같은 단계에서 머리글 팀 설정, getAccount 조회 2단 병렬, 팀 메뉴를 disclosure 패턴(열면 현재 팀에 포커스, Escape 로 단추에 복귀, aria-current)·폰(640px 미만)은 화면 폭 패널로.
  - 확인: 같은 날 두 팀 출근 시 workspace.ts 의 "오늘 기록 다시 읽기"는 RLS 가 지금 보는 팀 줄만 보여 줘 1줄 — PGlite 단언 추가(코드 수정 불필요).
  - 미반영(남은 위험): 다른 기기 전환 뒤 옛 화면의 읽기는 조용히 빈 목록(30초·포커스 새로고침까지), 전환 순간 디바운스 중인 메모 저장 유실 가능, 다른 탭 전환 시 알림 없음, team_members.team_id 가 같은 팀원에게 읽힘, 팀 삭제 경로의 되돌림 보정(L4) — 팀 삭제 기능이 없어 보류.
- 2차 빌드(리뷰 반영 후) 시험: `node -r slow-start.cjs tests/account-server.cjs` PASS, `TEST_BASE_URL=http://127.0.0.1:3015 node -r slow-env.cjs tests/team-switcher.cjs` PASS(375·320px), 같은 서버 `tests/account-browser.cjs` PASS(회귀). `slow-start.cjs` 는 이 PC 에서 next start 가 30초 넘게 걸려(시험의 시작 대기 27초 초과) 연결 거부 재시도만 1.5초 늦춤. 시험 파일은 수정 안 함. PGlite: team-memberships-data 4묶음, teams-data 3모드 PASS.
- 시험은 가짜 서버만 사용: account-server 는 SUPABASE_URL 을 loopback 가짜로 덮고, 브라우저 시험은 /api/session·/api/team·/rest/v1 전부 가로챔. 사본에서 .env 파일은 복사하지 않음.
