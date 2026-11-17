-- 되돌리기: 팀원 권한(schema-member-roles.sql)을 "팀장/팀원" 두 가지로 되돌립니다.
-- 사장 승인 뒤 Supabase SQL Editor에서 전체 실행. 하나의 트랜잭션이며 오류가 나면 전부 취소됩니다.
-- 주의: 읽기(viewer) 권한이던 사람은 모두 쓰기(member)가 됩니다.
-- rollback-team-memberships.sql 보다 먼저 실행하세요. 재실행 가능합니다.
begin;

-- 1) 쓰기 제한 정책 제거
do $$
declare target_table text;
begin
  foreach target_table in array array['projects', 'nodes', 'file_logs', 'schedules', 'project_memos', 'project_memo_items', 'project_checklist_items', 'office_layouts', 'department_events'] loop
    continue when to_regclass('public.' || target_table) is null;
    execute format('drop policy if exists role_ins on public.%1$I; drop policy if exists role_upd on public.%1$I; drop policy if exists role_del on public.%1$I', target_table);
  end loop;
end;
$$;

-- 2) 과업 체크리스트 편집 걸이 원래 본문(schema-project-checklist.sql 과 같음). 체크리스트를 설치한 적이 있을 때만.
do $$
begin
  if to_regclass('public.project_checklist_items') is not null then
    execute 'create or replace function public.can_edit_checklist_project(p_project uuid) returns boolean language sql stable security definer set search_path = '''' as ''select public.can_access_project(p_project)''';
    execute 'revoke all on function public.can_edit_checklist_project(uuid) from public, anon, authenticated';
    execute 'grant execute on function public.can_edit_checklist_project(uuid) to authenticated, service_role';
  else
    drop function if exists public.can_edit_checklist_project(uuid);
  end if;
end;
$$;

-- 3) RPC·도우미 제거
drop trigger if exists office_layouts_check_editor on public.office_layouts;
drop function if exists public.check_office_layout_editor();
drop function if exists public.set_member_role(uuid, text);
drop function if exists public.remove_team_member(uuid);
drop function if exists public.lock_owner_team(public.team_members);
drop function if exists public.can_edit_team();

-- 4) 읽기 권한자 → 쓰기, 역할 2개로 복원
update public.team_memberships set role = 'member' where role = 'viewer';
alter table public.team_memberships drop constraint if exists team_memberships_role_check;
alter table public.team_memberships add constraint team_memberships_role_check
  check (role in ('owner', 'member'));

-- 5) 자리 보호 트리거 원래 본문 (schema-office-presence.sql 과 같음)
create or replace function public.protect_office_seat_owners()
returns trigger language plpgsql set search_path = '' as $$
declare
  actor_id uuid := public.current_team_member_id();
  prior_item jsonb;
  next_item jsonb;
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
        if not found or next_item->>'member_id' is null
          or (next_item->>'member_id')::uuid is distinct from (prior_item->>'member_id')::uuid then
          raise exception '다른 팀원의 자리를 변경하거나 지울 수 없습니다. 최신 배치도를 다시 불러와 주세요.' using errcode = '42501';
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

-- 6) 참가 원래 본문: 새 참가자 = member (schema-team-memberships.sql 과 같음)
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
    ) then 'member' else 'owner' end);
  perform public.move_to_team(actor.id, target.id);
  return target;
end;
$$;
revoke all on function public.join_team(text) from public, anon, authenticated;
grant execute on function public.join_team(text) to authenticated;

notify pgrst, 'reload schema';
commit;
