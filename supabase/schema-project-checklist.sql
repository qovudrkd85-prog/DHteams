-- 과업 할 일(체크리스트): 과업마다 한 줄 = 한 항목. 날짜는 선택(날짜 있는 것만 팀 달력에 뜸).
-- Supabase SQL Editor 에서 사장이 직접 실행합니다. 다시 실행해도 안전합니다.
-- 먼저 필요: schema-teams.sql (can_access_project, current_team_member_id)
begin;
create table if not exists public.project_checklist_items (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects (id) on delete cascade,
  content      text not null check (char_length(btrim(content)) between 1 and 300),
  done         boolean not null default false,
  due_date     date,
  sort_order   double precision not null default 0,  -- 1차는 끌어서 순서 바꾸기 없음. 칸만 준비.
  created_by   uuid references public.team_members (id) on delete set null,
  creator_name text check (creator_name is null or char_length(creator_name) <= 100),
  created_at   timestamptz not null default clock_timestamp(),
  updated_at   timestamptz not null default clock_timestamp(),
  deleted_at   timestamptz
);
create index if not exists project_checklist_items_list_idx
  on public.project_checklist_items (project_id, sort_order, created_at) where deleted_at is null;
create index if not exists project_checklist_items_due_idx
  on public.project_checklist_items (due_date) where deleted_at is null and due_date is not null;

-- 작성자는 서버가 찍습니다(위조 방지). 수정해도 최초 작성자·과업·작성 시각은 유지됩니다.
create or replace function public.stamp_project_checklist_item()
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
    new.created_at := old.created_at;
    new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  end if;
  return new;
end;
$$;
revoke all on function public.stamp_project_checklist_item() from public, anon, authenticated;
drop trigger if exists project_checklist_items_stamp on public.project_checklist_items;
create trigger project_checklist_items_stamp before insert or update on public.project_checklist_items
  for each row execute function public.stamp_project_checklist_item();

-- 편집 권한 걸이: 지금은 "같은 팀이면 편집". 역할 기능이 이 함수 본문만 바꾸면 viewer 가 막힙니다.
-- 이미 있으면(역할 기능이 먼저 적용됨) 건드리지 않습니다.
do $$
begin
  if to_regprocedure('public.can_edit_checklist_project(uuid)') is null then
    execute 'create function public.can_edit_checklist_project(p_project uuid) returns boolean language sql stable security definer set search_path = '''' as ''select public.can_access_project(p_project)''';
    execute 'revoke all on function public.can_edit_checklist_project(uuid) from public, anon, authenticated';
    execute 'grant execute on function public.can_edit_checklist_project(uuid) to authenticated, service_role';
  end if;
end $$;

alter table public.project_checklist_items enable row level security;
revoke all on table public.project_checklist_items from public, anon, authenticated;
grant select, insert, update on table public.project_checklist_items to authenticated;  -- delete 없음: 지우기는 deleted_at
grant all on table public.project_checklist_items to service_role;
drop policy if exists teams_scoped on public.project_checklist_items;
create policy teams_scoped on public.project_checklist_items for all to authenticated
  using (public.can_access_project(project_id)) with check (public.can_edit_checklist_project(project_id));

notify pgrst, 'reload schema';
commit;
