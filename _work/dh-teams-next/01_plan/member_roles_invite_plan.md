# 팀원 관리 · 권한(읽기/쓰기) · 초대 메일 설계 (2026-11-17)
목표: 팀장이 **설정 > 팀** 안에서 팀원 목록·권한 변경·내보내기·초대 메일을 처리. 완료 기준: viewer 는 DB 에서 쓰기 거절(42501) + 화면 쓰기 단추 비활성, 팀장만 권한 변경, 기존 팀원은 변화 없음. 표시: [확인함]=파일 직접 읽음 / [추정]=미검증. 가정: 초대코드는 팀당 1개라 "내가 초대한 사람" 구분 칸이 없음 → 팀장은 **그 팀 전원**을 관리(invited_by 칸 추가 안 함).
## 1. 현황 [확인함]
- 역할은 2개뿐: `team_memberships.role in ('owner','member')` — `supabase/schema-team-memberships.sql:22`. owner=팀장. `team_members.role` 은 직책 글자(권한 아님, `schema-team-workspace.sql:9`).
- 초대코드: 8자리, `join_team(p_code)` 로 참가하면 무조건 `member`(빈 팀 첫 사람만 owner) — `schema-team-memberships.sql:200-224`. 재발급은 팀장만 `:300-329`. 팀장이 나가면 가장 오래된 팀원 승계 `:279-287`.
- API: `src/app/api/team/route.ts:5` 동작 5개(create/join/leave/regenerate/switch)뿐. 팀원 목록·권한 변경·내보내기 **없음**. 화면 팀 확인 머리글 `x-teams-team` `:41-43`.
- 쓰기 허가 = "지금 보는 팀 소속이면 전부 허용", 역할 검사 **없음**: `teams_scoped ... for all` `schema-teams.sql:232-245`, 메모 항목 `schema-memo-items.sql:48-49`, 팀 일정 `schema-teams.sql:284-298`. `/api/db` 는 그대로 전달만 함(RLS 가 유일한 관문) — `src/app/api/db/[...path]/route.ts:5,41`.
- 화면: 설정창 탭 "프로필/팀/비밀번호 변경" `src/components/account/settings-dialog.tsx:95-97`. 팀 탭 = `team-settings.tsx`(현재 팀 `:57-59`, 초대코드+복사 `:60-68`, 나가기 `:69-81`). 복사는 코드 글자만 `:45-52`.
- 세션: `TeamSpace{is_owner, can_rotate_code}` `src/lib/account/types.ts:3-9`, 역할 지도는 이미 읽음(`src/lib/server-auth.ts:132,140-142`). 메일 발송 수단 없음 — 계정 메일은 가짜 주소(`types.ts:44`)라 앱은 팀원의 실제 메일을 모르고, 서버는 서비스 키를 거부(`server-auth.ts:14`).
## 2. 팀원 관리 화면 (새 탭·새 상시 단추 없음)
- 위치: 기존 **내 설정 > 팀 탭**(`team-settings.tsx`)의 "초대코드"와 "팀 나가기" 사이에 **"팀원" 구역**. 새 파일 `src/components/account/team-members.tsx`(목록 전용)를 `team-settings.tsx` 가 불러옴.
- 내용: 줄마다 캐릭터·이름·직책 + 권한. 팀장에게만 권한 선택(팀장/쓰기/읽기)과 "내보내기"(나가기와 같은 노란 확인 상자). 팀장이 아니면 권한 글자만. 내 줄은 "나", 마지막 팀장은 강등 불가 안내. 이름: owner=팀장, member=쓰기, viewer=읽기 — **member 를 editor 로 개명하지 않음**(자료 이전 0건, 옛 앱 호환).
- 자료: `GET /api/team`(같은 파일에 신규 핸들러) → `[{member_id,name,title,avatar,color,role,joined_at}]`. 이미 읽히는 자료(`memberships_read` `schema-team-memberships.sql:113-115`, `accounts_members_read` `:105-106`)라 목록용 SQL 추가 불필요.
## 3. 권한 강제 지점
- DB(진짜 관문): 새 함수 `can_edit_team()` + **제한(restrictive) 정책**을 insert/update/delete 에만 추가 → 기존 정책은 안 고침. 대상: projects, nodes, file_logs, schedules, project_memos, project_memo_items, office_layouts, department_events(팀 일정만).
- viewer 에게 **남기는 쓰기**: 내 프로필, 출퇴근, 내 위치, 개인 일정·개인 자료함, 자리 선택(`claim_office_seat` RPC, `src/app/api/office/seat/route.ts:19`) [추정: 정의자 권한 RPC 라 정책을 안 탐 — M1 시험으로 확인].
- API·세션: `src/app/api/team/route.ts` 에 `setRole`·`remove` 동작(둘 다 `expectedTeamId` 필수, 권한 판단은 RPC 안). `TeamSpace` 에 `role`·`can_write` 추가(`types.ts`, `server-auth.ts:157`), 옛 DB 면 `can_write=true`. `/api/db` 수정 없음.
- viewer 화면 비활성(쓰기 함수 호출부): 과업(`src/lib/queries.ts:35-64`), 폴더·파일기록(`:87-174`), 일정(`:276-338`), 월 메모(`:381`), 휴지통(`:514-528`), 메모 항목(`memo-items.ts:68-94`), 팀 일정(`department-events.ts:117,160`, 개인은 허용). 팀 탭에 "읽기 전용" 배지. `office.tsx`·`world-art.tsx` 는 **안 건드림** → 가구 편집은 DB 가 거절하고 기존 오류 문구가 뜸(남는 흠).
## 4. DB 변경 — 새 파일 `supabase/schema-member-roles.sql` + `rollback-member-roles.sql`. **사장이 SQL Editor 에서 직접 실행(우리는 Supabase 접근 불가).** `schema-team-memberships.sql` 뒤, 재실행 가능.
```sql
begin; alter table public.team_memberships drop constraint if exists team_memberships_role_check;  -- [추정] 자동 이름, M1 시험에서 확인
alter table public.team_memberships add constraint team_memberships_role_check check (role in ('owner','member','viewer'));
create or replace function public.can_edit_team() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team_memberships s join public.team_members m on m.id = s.member_id
    where m.user_id = (select auth.uid()) and s.team_id = public.current_team_id() and s.role in ('owner','member')); $$;
revoke all on function public.can_edit_team() from public, anon, authenticated; grant execute on function public.can_edit_team() to authenticated, service_role;
do $$ declare t text; begin
  foreach t in array array['projects','nodes','file_logs','schedules','project_memos','project_memo_items','office_layouts'] loop
    continue when to_regclass('public.' || t) is null;
    execute format('drop policy if exists role_ins on public.%1$I; drop policy if exists role_upd on public.%1$I; drop policy if exists role_del on public.%1$I', t);
    execute format('create policy role_ins on public.%I as restrictive for insert to authenticated with check ((select public.can_edit_team()))', t);
    execute format('create policy role_upd on public.%I as restrictive for update to authenticated using ((select public.can_edit_team())) with check ((select public.can_edit_team()))', t);
    execute format('create policy role_del on public.%I as restrictive for delete to authenticated using ((select public.can_edit_team()))', t);
  end loop; end; $$;
drop policy if exists role_ins on public.department_events; drop policy if exists role_upd on public.department_events;
create policy role_ins on public.department_events as restrictive for insert to authenticated with check (visibility = 'private' or (select public.can_edit_team()));
create policy role_upd on public.department_events as restrictive for update to authenticated using (visibility = 'private' or (select public.can_edit_team())) with check (visibility = 'private' or (select public.can_edit_team()));  -- 이어서 RPC 3개(본문은 M1 에서 작성, 규칙은 아래) → notify pgrst, 'reload schema'; commit;
```
- `set_member_role(p_member uuid, p_role text)`: `lock_team_actor()` → `check_screen_team` → 팀 줄 잠금 → 행위자가 owner 아니면 42501 → 값이 3개 밖이면 22023 → 마지막 owner 강등은 23514 → 그 팀 소속 줄만 update(없으면 P0002).
- `remove_team_member(p_member uuid)`: 같은 검사 + 본인은 거절("팀 나가기 사용") + 다른 팀장은 거절(먼저 강등). 그 팀 배치도에서 대상 자리 비움 → 대상이 이 팀을 보는 중이면 위치 삭제 → 소속 줄 삭제 → 대상의 "지금 보는 팀"을 남은 소속 중 최신으로(`leave_team` `:264-293` 과 같은 순서).
- **최대 걸림돌 [확인함]**: 남의 자리 비우기는 `protect_office_seat_owners` 가 막음(`schema-office-presence.sql:231-239`) → 이 함수를 재정의해 "거래 안 표시값 `set_config('teams.release_member', 대상, true)` 이 있으면 그 사람 자리 비우기 허용" 한 갈래 추가. [추정: 브라우저가 이 값을 직접 넣을 길은 없음 — database-reviewer 검토 필수]
- `join_team` 재정의: 새 참가자 = **viewer**(빈 팀 첫 사람은 owner 유지). 이유: member 로 두면 viewer 가 "나가기 → 같은 코드로 재참가"로 쓰기 권한을 스스로 얻음(코드는 팀원 누구나 읽음, `schema-team-memberships.sql:109-110`). 기존 팀원은 member 그대로.
- 되돌리기 `rollback-member-roles.sql`: role_* 정책 drop → RPC 2개·`can_edit_team` drop → `update team_memberships set role='member' where role='viewer'`(**읽기 전용이던 사람이 쓰기가 됨**) → 제약 2값 복구 → `join_team`·`protect_office_seat_owners` 원래 본문 재정의. `rollback-team-memberships.sql` 보다 **먼저** 실행.
## 5. 초대 메일 — (a) 로 확정 (사장 결정 2026-11-17): 서버 발송·API 키·DB 변경 없음
- `team-settings.tsx` 초대코드 구역: 기존 "복사" 단추가 **초대 문구 전체**(팀 이름·코드·접속 주소 `location.origin`·"가입 → 초대코드로 참가" 안내·"처음엔 읽기 권한, 팀장이 쓰기 권한을 줍니다")를 복사하고, 옆에 "메일로 보내기" 링크(`mailto:?subject=…&body=…`, `encodeURIComponent`) 1개 추가 → 보내는 사람 PC 의 메일 프로그램이 열리고 받는 사람 주소는 거기서 입력. 설정창 안이라 상시 노출 단추가 아님.
- 문구는 순수 함수 `src/lib/account/invite-message.ts` 로 분리(시험 가능). 한계: 메일 프로그램이 없는 PC 는 링크가 안 열림 → 복사가 대체 수단. 나중(보류): Supabase `inviteUserByEmail`(서비스 키 필요, 가짜 메일 계정 구조와 충돌), Resend 등(API 키·도메인·외부 발송 승인 필요).
## 6. 작업 단계 (Opus, 단계마다 시험 먼저)
| 단계 | 파일 | 시험 먼저(RED) | 완료 기준 |
|---|---|---|---|
| M1 DB | `supabase/schema-member-roles.sql`·`rollback-member-roles.sql`(신규), `tests/member-roles-data.cjs`(신규, PGlite — `tests/team-memberships-data.cjs:1-40` 틀), `tests/team-memberships-data.cjs`(참가=viewer 기대값), `package.json` test:data, `supabase/README.md`, `scripts/prepare-account-upgrade.cjs:7` | viewer 의 projects·schedules·팀 일정 쓰기 42501 / 개인 일정·출근·자리 선택 성공 / member 의 setRole 42501 / 마지막 팀장 강등 23514 / 내보낸 뒤 자리·소속 없음 / 재참가해도 viewer / 되돌리기 후 옛 시험 통과 | `npm run test:data` 0 실패 |
| M2 서버 | `src/lib/account/types.ts`, `src/lib/server-auth.ts`, `src/app/api/team/route.ts`, `tests/account-server.cjs` | 세션에 role·can_write / GET 목록 / setRole·remove 비팀장 403 | `npm run test:server` 통과 |
| M3 초대 문구 | `src/lib/account/invite-message.ts`·`tests/invite-message.cjs`(신규), `team-settings.tsx` 초대코드 구역 | 문구에 코드·주소·팀 이름, mailto 한글·줄바꿈 인코딩 | 시험 통과 + 실제 메일 창 열림(사장 확인) |
| M4 팀원 구역 | `src/components/account/team-members.tsx`(신규), `team-settings.tsx`, `provider.tsx`, 브라우저 시험(`tests/team-switcher.cjs` 틀) | 팀장: 목록·권한 변경·내보내기 / 팀원: 선택 상자 없음 | 브라우저 시험 통과 |
| M5 읽기 전용 화면 | `app-header.tsx`, `project-workspace.tsx`, `node-tree.tsx`, `log-table.tsx`, `schedule-calendar.tsx`, `schedule-week.tsx`, `month-memo.tsx`, `month-memo-items.tsx`, `department-calendar.tsx`, `trash-dialog.tsx` [추정: 호출부 줄은 착수 때 확인] | viewer 는 쓰기 단추 disabled, 개인 일정은 가능 | 브라우저 시험 통과 |
- 순서: M1 → M2 → M4 → M5. **M3 은 DB 와 무관 → 지금 바로 가능**, 단 M4 와 같은 `team-settings.tsx` 를 고치므로 M3 먼저 끝내고 M4. 배포: 사장이 SQL 실행 → 곧바로 새 앱 배포(그 사이 옛 앱 정상, viewer 가 아직 없음).
- "과업 체크리스트 탭"(다른 설계자, `src/components/team/*`·`hub-tabs.tsx`)과 병렬: **M1~M4 는 겹치는 화면 파일 없음**(account/·api/team·supabase 신규만). 겹침: ① M5 의 `schedule-calendar.tsx`·`department-calendar.tsx`·`project-workspace.tsx` ② `package.json` test:data 줄 ③ `supabase/README.md` ④ `src/lib/account/types.ts`(그쪽이 can_write 를 읽을 때). → M5 는 체크리스트 탭 뒤에. 체크리스트용 새 표가 생기면 그 표에도 `role_*` 정책 3줄 필요(그쪽 설계자에게 전달).
## 7. 사장 결정 필요
1. 새 참가자 기본 권한: **읽기(viewer) 추천**(재참가로 쓰기를 얻는 구멍 차단). 대안=쓰기 유지(편하지만 읽기 권한이 무력해짐).
2. 팀장 여러 명 허용(추천=허용, DB 는 이미 가능) / 읽기 권한자에게 초대코드 보이기(추천=그대로 보임, 1번이 viewer 면 위험 없음).
3. `schema-member-roles.sql` 을 Supabase 에 직접 실행(백업 후) — 승인·실행 모두 사장. / 읽기 권한자의 사무실 가구 편집: 이번엔 DB 거절 + 오류 문구로 둠(`office.tsx` 수정 금지 범위). 단추 숨김은 별도 요청 시.
