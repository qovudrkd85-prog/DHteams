-- 팀원 권한: 팀장(owner) / 쓰기(member) / 읽기(viewer). 팀장은 팀원의 권한을 바꾸고 내보낼 수 있습니다.
-- schema-team-memberships.sql 다음에 Supabase SQL Editor에서 전체 실행하세요. 재실행 가능합니다.
-- schema-team-memberships.sql 을 다시 실행했다면 이 파일도 다시 실행해야 합니다(참가 RPC가 옛 규칙으로 돌아감).
-- 기존 팀원은 그대로 쓰기(member). 새로 참가하는 사람만 읽기(viewer)로 시작합니다.
-- 읽기 권한자: 팀 자료(과업·폴더·파일기록·일정·월 메모·메모 항목·배치도·팀 일정) 쓰기 거절.
--   내 프로필·출퇴근·내 위치·개인 일정·개인 자료함·자리 선택(claim_office_seat)은 그대로 가능.
-- 되돌리기: rollback-member-roles.sql (rollback-team-memberships.sql 보다 먼저).
-- 과업 체크리스트(schema-project-checklist.sql)를 나중에 설치했다면 이 파일을 다시 실행해야 그 표에도 읽기 제한이 걸립니다.
begin;

do $$
begin
  if to_regclass('public.team_memberships') is null then
    raise exception '여러 팀 소속(schema-team-memberships.sql)을 먼저 설치해 주세요.' using errcode = 'P0001';
  end if;
end;
$$;

-- 1) 역할 3개. 기존 제약 이름은 자동 이름(team_memberships_role_check)입니다.
alter table public.team_memberships drop constraint if exists team_memberships_role_check;
alter table public.team_memberships add constraint team_memberships_role_check
  check (role in ('owner', 'member', 'viewer'));

-- 2) 지금 보는 팀에서 쓰기 권한이 있는가(팀장·쓰기).
create or replace function public.can_edit_team()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.team_memberships as membership
    join public.team_members as member on member.id = membership.member_id
    where member.user_id = (select auth.uid())
      and membership.team_id = public.current_team_id()
      and membership.role in ('owner', 'member')
  );
$$;
revoke all on function public.can_edit_team() from public, anon, authenticated;
grant execute on function public.can_edit_team() to authenticated, service_role;
-- 과업 체크리스트 편집 걸이: 설치 순서와 상관없이 읽기 권한자를 막습니다(체크리스트 SQL은 이미 있는 함수를 건드리지 않음).
create or replace function public.can_edit_checklist_project(p_project uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_access_project(p_project) and public.can_edit_team();
$$;
revoke all on function public.can_edit_checklist_project(uuid) from public, anon, authenticated;
grant execute on function public.can_edit_checklist_project(uuid) to authenticated, service_role;

-- 3) 제한(restrictive) 정책: 기존 팀 정책은 그대로 두고, 쓰기에만 "쓰기 권한" 조건을 더합니다.
do $$
declare target_table text;
begin
  foreach target_table in array array['projects', 'nodes', 'file_logs', 'schedules', 'project_memos', 'project_memo_items', 'project_checklist_items', 'office_layouts'] loop
    continue when to_regclass('public.' || target_table) is null;
    execute format('drop policy if exists role_ins on public.%1$I; drop policy if exists role_upd on public.%1$I; drop policy if exists role_del on public.%1$I', target_table);
    execute format('create policy role_ins on public.%I as restrictive for insert to authenticated with check ((select public.can_edit_team()))', target_table);
    -- office_layouts: no UPDATE policy. Row locks (FOR SHARE in the presence trigger) also apply UPDATE policies,
    -- which would hide rooms from viewers walking around. Its updates are checked by the trigger below instead.
    if target_table <> 'office_layouts' then
      execute format('create policy role_upd on public.%I as restrictive for update to authenticated using ((select public.can_edit_team())) with check ((select public.can_edit_team()))', target_table);
    end if;
    execute format('create policy role_del on public.%I as restrictive for delete to authenticated using ((select public.can_edit_team()))', target_table);
  end loop;
end;
$$;
-- 배치도 수정: 브라우저 요청(authenticated)이면서 쓰기 권한이 없으면 거절. 자리 선택 RPC(정의자 권한)는 통과합니다.
create or replace function public.check_office_layout_editor()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') and not public.can_edit_team() then
    raise exception '읽기 권한으로는 사무실 배치를 바꿀 수 없습니다. 팀장에게 쓰기 권한을 요청해 주세요.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.check_office_layout_editor() from public, anon, authenticated;
drop trigger if exists office_layouts_check_editor on public.office_layouts;
create trigger office_layouts_check_editor before update on public.office_layouts
  for each row execute function public.check_office_layout_editor();

-- 팀 일정만 막고 개인 일정(private)은 허용합니다. 삭제는 원래 정책이 없어 막혀 있습니다(지우기 = deleted_at).
drop policy if exists role_ins on public.department_events;
drop policy if exists role_upd on public.department_events;
create policy role_ins on public.department_events as restrictive for insert to authenticated
  with check (visibility = 'private' or (select public.can_edit_team()));
create policy role_upd on public.department_events as restrictive for update to authenticated
  using (visibility = 'private' or (select public.can_edit_team()))
  with check (visibility = 'private' or (select public.can_edit_team()));

-- 4) 자리 보호 트리거: 팀장의 "내보내기"(remove_team_member) 안에서만 그 사람 자리 비우기를 허용합니다.
--    조건 3개 모두: 거래 안 표시값(teams.release_member)이 그 사람 + 비우기(null)만 + 브라우저 역할(authenticated/anon)이 아님.
--    브라우저 요청은 authenticated 로 실행되므로 표시값을 넣을 수 있어도 통과하지 못합니다.
create or replace function public.protect_office_seat_owners()
returns trigger language plpgsql set search_path = '' as $$
declare
  actor_id uuid := public.current_team_member_id();
  released text := nullif(current_setting('teams.release_member', true), '');
  prior_item jsonb;
  next_item jsonb;
  next_found boolean;
  old_items jsonb := '[]'::jsonb;
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from jsonb_array_elements(old.items) as entry where entry->>'member_id' is not null) then
      raise exception '자리를 사용 중인 팀원이 있습니다. 모두 자리를 비운 뒤 배치도를 삭제해 주세요.' using errcode = '23514';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id then
      raise exception '배치도 ID는 변경할 수 없습니다.' using errcode = '23514';
    end if;
    if new.room_key is distinct from old.room_key and old.room_key is not null then
      raise exception '기본 공간의 연결 키는 변경할 수 없습니다.' using errcode = '23514';
    end if;
    if exists (select 1 from public.team_presence where layout_id = old.id and (x > new.canvas_width or y > new.canvas_height)) then
      raise exception '팀원이 있는 위치까지 공간을 줄일 수 없습니다. 팀원이 이동한 뒤 다시 시도해 주세요.' using errcode = '23514';
    end if;
    old_items := old.items;
    for prior_item in select value from jsonb_array_elements(old_items) loop
      if prior_item->>'member_id' is not null and (prior_item->>'member_id')::uuid is distinct from actor_id then
        select value into next_item from jsonb_array_elements(new.items) where value->>'id' = prior_item->>'id';
        next_found := found;
        if not next_found or next_item->>'member_id' is null
          or (next_item->>'member_id')::uuid is distinct from (prior_item->>'member_id')::uuid then
          if not (
            next_found and next_item->>'member_id' is null
            and released is not null and prior_item->>'member_id' = released
            and current_user not in ('authenticated', 'anon')
          ) then
            raise exception '다른 팀원의 자리를 변경하거나 지울 수 없습니다. 최신 배치도를 다시 불러와 주세요.' using errcode = '42501';
          end if;
        end if;
      end if;
    end loop;
  end if;
  for next_item in select value from jsonb_array_elements(new.items) loop
    if next_item->>'member_id' is not null then
      select value into prior_item from jsonb_array_elements(old_items) where value->>'id' = next_item->>'id';
      if prior_item is null or prior_item->>'member_id' is null
        or (prior_item->>'member_id')::uuid is distinct from (next_item->>'member_id')::uuid then
        if (next_item->>'member_id')::uuid is distinct from actor_id then
          raise exception '자리는 본인만 선택할 수 있습니다.' using errcode = '42501';
        end if;
        if not exists (select 1 from public.team_members where id = actor_id and profile_completed) then
          raise exception '이름과 직책을 설정한 뒤 자리를 선택해 주세요.' using errcode = '42501';
        end if;
      end if;
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function public.protect_office_seat_owners() from public, anon, authenticated;

-- 5) 공통 검사: 지금 보는 팀의 팀장인가. 팀 줄을 잠그고 그 팀을 돌려줍니다.
create or replace function public.lock_owner_team(p_actor public.team_members)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if p_actor.team_id is null then
    raise exception '소속된 팀이 없습니다.' using errcode = 'P0002';
  end if;
  perform public.check_screen_team(p_actor.team_id);
  perform 1 from public.teams where id = p_actor.team_id for no key update;
  if not exists (
    select 1 from public.team_memberships
    where member_id = p_actor.id and team_id = p_actor.team_id and role = 'owner'
  ) then
    raise exception '팀원 권한은 팀장만 바꿀 수 있습니다.' using errcode = '42501';
  end if;
  return p_actor.team_id;
end;
$$;
revoke all on function public.lock_owner_team(public.team_members) from public, anon, authenticated;

-- 6) 권한 바꾸기: 지금 보는 팀의 팀장만. 마지막 팀장은 강등할 수 없습니다.
create or replace function public.set_member_role(p_member uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor public.team_members%rowtype := public.lock_team_actor();
  target_team uuid := public.lock_owner_team(actor);
  current_role_name text;
begin
  if p_role is null or p_role not in ('owner', 'member', 'viewer') then
    raise exception '권한은 팀장·쓰기·읽기 중에서 골라 주세요.' using errcode = '22023';
  end if;
  select role into current_role_name from public.team_memberships
    where member_id = p_member and team_id = target_team for update;
  if not found then
    raise exception '이 팀의 팀원이 아닙니다. 새로고침해 주세요.' using errcode = 'P0002';
  end if;
  if current_role_name = 'owner' and p_role <> 'owner' and not exists (
    select 1 from public.team_memberships
    where team_id = target_team and role = 'owner' and member_id <> p_member
  ) then
    raise exception '팀장은 최소 1명 있어야 합니다. 다른 팀원을 먼저 팀장으로 지정해 주세요.' using errcode = '23514';
  end if;
  update public.team_memberships set role = p_role where member_id = p_member and team_id = target_team;
end;
$$;
revoke all on function public.set_member_role(uuid, text) from public, anon, authenticated;
grant execute on function public.set_member_role(uuid, text) to authenticated;

-- 7) 내보내기: 지금 보는 팀의 팀장만. 본인(→ 팀 나가기)·다른 팀장(→ 먼저 강등)은 거절.
--    그 팀 배치도의 대상 자리 비움 → 대상이 이 팀을 보는 중이면 위치 삭제 → 소속 삭제 → 남은 소속 중 최신 팀으로 이동.
create or replace function public.remove_team_member(p_member uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor public.team_members%rowtype := public.lock_team_actor();
  target_team uuid := public.lock_owner_team(actor);
  target public.team_members%rowtype;
  target_role text;
  layout record;
begin
  if p_member = actor.id then
    raise exception '본인은 내보낼 수 없습니다. 팀 나가기를 사용해 주세요.' using errcode = '23514';
  end if;
  select * into target from public.team_members where id = p_member for update;
  select role into target_role from public.team_memberships
    where member_id = p_member and team_id = target_team for update;
  if target.id is null or target_role is null then
    raise exception '이 팀의 팀원이 아닙니다. 새로고침해 주세요.' using errcode = 'P0002';
  end if;
  if target_role = 'owner' then
    raise exception '팀장은 내보낼 수 없습니다. 먼저 권한을 바꿔 주세요.' using errcode = '23514';
  end if;
  -- Transaction-local flag read by protect_office_seat_owners; cleared again below.
  perform set_config('teams.release_member', p_member::text, true);
  for layout in
    select id, items from public.office_layouts
    where team_id = target_team
      and exists (select 1 from jsonb_array_elements(items) as entry where entry->>'member_id' = p_member::text)
    for update
  loop
    update public.office_layouts set items = (
      select coalesce(jsonb_agg(
        case when entry->>'member_id' = p_member::text then jsonb_set(entry, '{member_id}', 'null'::jsonb) else entry end
        order by ordinal
      ), '[]'::jsonb)
      from jsonb_array_elements(layout.items) with ordinality as items(entry, ordinal)
    ) where id = layout.id;
  end loop;
  perform set_config('teams.release_member', '', true);
  if target.team_id = target_team then
    delete from public.team_presence where member_id = p_member;
  end if;
  -- The active-team foreign key clears team_members.team_id when this row goes.
  delete from public.team_memberships where member_id = p_member and team_id = target_team;
  if target.team_id = target_team then
    update public.team_members set team_id = (
      select team_id from public.team_memberships where member_id = p_member
      order by joined_at desc, team_id limit 1
    ) where id = p_member;
  end if;
end;
$$;
revoke all on function public.remove_team_member(uuid) from public, anon, authenticated;
grant execute on function public.remove_team_member(uuid) to authenticated;

-- 8) 참가: 새 참가자는 읽기(viewer). 빈 팀(모두 나간 팀)에 처음 들어오는 사람은 팀장.
--    쓰기로 두면 읽기 권한자가 "나가기 → 같은 코드로 재참가"로 쓰기 권한을 스스로 얻습니다.
create or replace function public.join_team(p_code text)
returns public.teams language plpgsql security definer set search_path = '' as $$
declare
  actor public.team_members%rowtype := public.lock_team_actor();
  target public.teams%rowtype;
  normalized text := upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g'));
begin
  if normalized !~ '^[A-HJKMNP-Z2-9]{8}$' then
    raise exception '초대코드 8자리를 확인해 주세요.' using errcode = '22023';
  end if;
  select * into target from public.teams where invite_code = normalized for no key update;
  if not found then
    raise exception '초대코드에 맞는 팀이 없습니다.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.team_memberships where member_id = actor.id and team_id = target.id) then
    raise exception '이미 이 팀 소속입니다.' using errcode = '23514';
  end if;
  perform public.check_team_limit(actor.id);
  insert into public.team_memberships(member_id, team_id, role)
    values (actor.id, target.id, case when exists (
      select 1 from public.team_memberships where team_id = target.id
    ) then 'viewer' else 'owner' end);
  perform public.move_to_team(actor.id, target.id);
  return target;
end;
$$;
revoke all on function public.join_team(text) from public, anon, authenticated;
grant execute on function public.join_team(text) to authenticated;

-- 9) 팀장 없는 팀 보정(재실행 안전): 팀장이 한 명도 없는 팀만, 팀장 승계와 같은 순서
--    (쓰기 권한자 먼저 → 먼저 들어온 순 → member_id)로 한 명을 팀장으로 올립니다. 팀장이 있는 팀은 건드리지 않습니다.
--    실행 중 팀 나가기·권한 변경이 끼어들지 않게 잠깐 쓰기를 막습니다(읽기는 그대로).
lock table public.team_memberships in share row exclusive mode;
update public.team_memberships as membership
set role = 'owner'
from (
  select distinct on (candidate.team_id) candidate.team_id, candidate.member_id
  from public.team_memberships as candidate
  where not exists (
    select 1 from public.team_memberships as owner_row
    where owner_row.team_id = candidate.team_id and owner_row.role = 'owner'
  )
  order by candidate.team_id, (candidate.role = 'member') desc, candidate.joined_at, candidate.member_id
) as pick
where membership.team_id = pick.team_id and membership.member_id = pick.member_id;

notify pgrst, 'reload schema';
commit;
