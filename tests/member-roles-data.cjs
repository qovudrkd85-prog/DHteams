/* eslint-disable @typescript-eslint/no-require-imports -- Isolated PostgreSQL member role checks. */
// Local in-memory PostgreSQL only. No .env reads or Supabase connections.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PGlite } = require(process.env.PGLITE_MODULE || "@electric-sql/pglite");

const ids = {
  alice: "50000000-0000-0000-0000-000000000001",
  bob: "50000000-0000-0000-0000-000000000002",
  carol: "50000000-0000-0000-0000-000000000003",
  dave: "50000000-0000-0000-0000-000000000004",
};
const setupSql = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create table auth.users(id uuid primary key, email text unique, raw_user_meta_data jsonb not null default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid; $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
`;
const baseSchemas = [
  "schema", "schema-open-mode", "schema-update-all", "schema-trash", "schema-department-events", "schema-team-workspace",
  "schema-accounts", "schema-office-presence", "schema-teams", "schema-team-memberships", "schema-memo-items", "schema-project-checklist",
];
const readSql = (name) => fs.readFileSync(path.resolve(__dirname, `../supabase/${name}.sql`), "utf8");

async function openDb(schemas = baseSchemas) {
  const db = new PGlite();
  const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
  const rows = async (sql, params = []) => (await db.query(sql, params)).rows;
  const rejects = async (sql, params = [], code = "42501") => assert.rejects(db.query(sql, params), (error) => {
    assert.equal(error.code, code, `${sql}: ${error.message}`);
    return true;
  });
  const affected = async (sql, params = []) => (await db.query(sql, params)).affectedRows;
  const session = async (userId) => {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId || ""]);
    await db.exec("set role authenticated");
  };
  const admin = () => db.exec("reset role");
  await db.exec(setupSql);
  for (const schema of schemas) await db.exec(readSql(schema));
  const members = {};
  for (const [username, id] of Object.entries(ids)) {
    await db.query("insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3)", [id, `${username}@members.dhteams.invalid`, JSON.stringify({ username })]);
    members[username] = await one("update team_members set profile_completed = true where user_id = $1 returning *", [id]);
  }
  return { db, one, rows, rejects, affected, session, admin, members };
}

async function rolesSuite() {
  const { db, one, rows, rejects, affected, session, admin, members } = await openDb();
  const roleOf = async (memberId, teamId) => (await one(
    "select role from team_memberships where member_id = $1 and team_id = $2", [memberId, teamId],
  ))?.role ?? null;
  const seatOwner = async (layoutId, desk) => (await one("select items from office_layouts where id = $1", [layoutId]))
    .items.find((entry) => entry.id === desk).member_id;
  const headers = (value) => db.query("select set_config('request.headers', $1, false)", [value]);
  try {
    // Legacy data before the upgrade: alice owner of A, bob member of A.
    await session(ids.alice);
    const teamA = await one("select * from create_team('A팀')");
    const project = await one("insert into projects(name,owner_id) values ('A 과업',$1) returning *", [ids.alice]);
    await session(ids.bob);
    await one("select * from join_team($1)", [teamA.invite_code]);

    await admin();
    await db.exec(readSql("schema-member-roles"));
    await db.exec(readSql("schema-member-roles")); // re-runnable
    await rejects("update team_memberships set role = 'boss' where member_id = $1", [members.bob.id], "23514");
    assert.equal(await roleOf(members.bob.id, teamA.id), "member", "existing members keep write access");

    // New joiners are viewers; the first person in an empty team is still owner.
    await session(ids.carol);
    await one("select * from join_team($1)", [teamA.invite_code]);
    assert.equal(await roleOf(members.carol.id, teamA.id), "viewer");
    await session(ids.dave);
    const teamD = await one("select * from create_team('D팀')");
    await db.query("select public.leave_team()");
    await session(ids.carol);
    await one("select * from join_team($1)", [teamD.invite_code]);
    assert.equal(await roleOf(members.carol.id, teamD.id), "owner", "empty team: first joiner owns it");
    await one("select * from switch_team($1)", [teamA.id]);

    // Fixtures written by a writer (bob, member).
    await session(ids.bob);
    assert.equal((await one("select public.can_edit_team() as ok")).ok, true);
    const node = await one("insert into nodes(project_id,name,kind) values ($1,'폴더','folder') returning *", [project.id]);
    const fileLog = await one("insert into file_logs(node_id,subject) values ($1,'도면') returning *", [node.id]);
    const schedule = await one("insert into schedules(project_id,title,due_date) values ($1,'일정','2026-11-20') returning *", [project.id]);
    const checklistItem = await one("insert into project_checklist_items(project_id,content) values ($1,'할 일') returning *", [project.id]);
    const memoItem = await one("insert into project_memo_items(project_id,month,content) values ($1,'2026-11','메모') returning *", [project.id]);
    const teamEvent = await one("insert into department_events(title,visibility,starts_on,ends_on,created_by) values ('A 회의','team','2026-11-11','2026-11-11',$1) returning *", [members.bob.id]);

    // Viewer (carol): every team write refused, reads still work.
    await session(ids.carol);
    assert.equal((await one("select public.can_edit_team() as ok")).ok, false);
    assert.equal((await rows("select * from projects")).length, 1, "viewer reads team data");
    await rejects("insert into projects(name,owner_id) values ('읽기 침입',$1)", [ids.carol]);
    await rejects("insert into nodes(project_id,name,kind) values ($1,'x','folder')", [project.id]);
    await rejects("insert into schedules(project_id,title,due_date) values ($1,'x','2026-11-20')", [project.id]);
    await rejects("insert into project_memos(project_id,month,content) values ($1,'2026-11','x')", [project.id]);
    await rejects("insert into project_memo_items(project_id,month,content) values ($1,'2026-11','x')", [project.id]);
    await rejects("insert into department_events(title,visibility,starts_on,ends_on,created_by) values ('x','team','2026-11-11','2026-11-11',$1)", [members.carol.id]);
    await rejects("insert into project_checklist_items(project_id,content) values ($1,'x')", [project.id]);
    assert.equal(await affected("update project_checklist_items set done = true where id = $1", [checklistItem.id]), 0);
    await rejects("insert into file_logs(node_id,subject) values ($1,'x')", [node.id]);
    assert.equal(await affected("update file_logs set subject = '바꿈' where id = $1", [fileLog.id]), 0);
    assert.equal(await affected("update projects set name = '바꿈' where id = $1", [project.id]), 0);
    assert.equal(await affected("update nodes set name = '바꿈' where id = $1", [node.id]), 0);
    assert.equal(await affected("update schedules set title = '바꿈' where id = $1", [schedule.id]), 0);
    assert.equal(await affected("update project_memo_items set content = '바꿈' where id = $1", [memoItem.id]), 0);
    assert.equal(await affected("update department_events set title = '바꿈' where id = $1", [teamEvent.id]), 0);
    await rejects("update office_layouts set name = '바꿈'"); // no furniture edits
    assert.equal(await affected("delete from nodes where id = $1", [node.id]), 0);
    assert.equal(await affected("delete from projects where id = $1", [project.id]), 0);
    await admin();
    assert.equal((await one("select name from projects where id = $1", [project.id])).name, "A 과업");
    assert.equal((await one("select title from department_events where id = $1", [teamEvent.id])).title, "A 회의");
    assert.equal((await rows("select * from nodes")).length, 1);

    // Viewer keeps personal writes: private schedule, check-in, position, own seat, profile.
    await session(ids.carol);
    const privateEvent = await one("insert into department_events(title,visibility,starts_on,ends_on,created_by) values ('carol 개인','private','2026-11-11','2026-11-11',$1) returning *", [members.carol.id]);
    assert.equal(await affected("update department_events set title = '개인 수정' where id = $1", [privateEvent.id]), 1);
    await rejects("update department_events set visibility = 'team' where id = $1", [privateEvent.id]);
    await one("insert into team_attendance(member_id) values ($1) returning id", [members.carol.id]);
    const officeA = await one("select * from office_layouts where room_key = 'office-1'");
    await one("insert into team_presence(member_id,layout_id,x,y) values ($1,$2,10,10) returning member_id", [members.carol.id, officeA.id]);
    await one("select * from claim_office_seat($1,'desk-1')", [officeA.id]);
    assert.equal(await affected("update team_members set name = '캐롤' where id = $1", [members.carol.id]), 1);

    // set_member_role: owners only.
    await rejects("select public.set_member_role($1,'member')", [members.carol.id]); // viewer
    await session(ids.bob);
    await rejects("select public.set_member_role($1,'member')", [members.carol.id]); // member
    await session(ids.alice);
    await rejects("select public.set_member_role($1,'admin')", [members.carol.id], "22023");
    await rejects("select public.set_member_role($1,'member')", [members.dave.id], "P0002"); // not in A
    await rejects("select public.set_member_role($1,'member')", ["50000000-0000-0000-0000-000000000099"], "P0002");
    await rejects("select public.set_member_role($1,'viewer')", [members.alice.id], "23514"); // last owner
    await headers(JSON.stringify({ "x-teams-team": teamD.id }));
    await rejects("select public.set_member_role($1,'member')", [members.carol.id]); // stale screen
    await headers("");
    await db.query("select public.set_member_role($1,'member')", [members.carol.id]);
    assert.equal(await roleOf(members.carol.id, teamA.id), "member");
    await session(ids.carol);
    await one("insert into projects(name,owner_id) values ('쓰기 가능',$1) returning id", [ids.carol]);
    await session(ids.alice);
    await db.query("select public.set_member_role($1,'viewer')", [members.carol.id]);
    await session(ids.carol);
    await rejects("insert into projects(name,owner_id) values ('다시 읽기',$1)", [ids.carol]);

    // Several owners: one may step down while another remains; the last one may not.
    await session(ids.alice);
    await db.query("select public.set_member_role($1,'owner')", [members.bob.id]);
    await db.query("select public.set_member_role($1,'member')", [members.alice.id]);
    assert.equal(await roleOf(members.alice.id, teamA.id), "member");
    await rejects("select public.set_member_role($1,'owner')", [members.alice.id]); // no longer owner
    await session(ids.bob);
    await rejects("select public.set_member_role($1,'member')", [members.bob.id], "23514");
    await db.query("select public.set_member_role($1,'owner')", [members.alice.id]);

    // remove_team_member: owners only, not self, not another owner.
    await session(ids.carol);
    await rejects("select public.remove_team_member($1)", [members.bob.id]);
    await session(ids.alice);
    await rejects("select public.remove_team_member($1)", [members.alice.id], "23514");
    await rejects("select public.remove_team_member($1)", [members.bob.id], "23514"); // owner: demote first
    await rejects("select public.remove_team_member($1)", [members.dave.id], "P0002");
    await headers(JSON.stringify({ "x-teams-team": teamD.id }));
    await rejects("select public.remove_team_member($1)", [members.carol.id]);
    await headers("");

    // A direct write (REST path) cannot borrow the release flag to clear someone else's seat.
    await db.exec("begin");
    await db.query("select set_config('teams.release_member', $1, true)", [members.carol.id]);
    const cleared = (await one("select items from office_layouts where id = $1", [officeA.id])).items
      .map((entry) => (entry.id === "desk-1" ? { ...entry, member_id: null } : entry));
    await rejects("update office_layouts set items = $2 where id = $1", [officeA.id, JSON.stringify(cleared)]);
    await db.exec("rollback");
    await admin();
    assert.equal(await seatOwner(officeA.id, "desk-1"), members.carol.id);

    // carol (viewing A, seated, also in D) is removed: seat freed, position gone, moved to D.
    await session(ids.bob);
    const bobDesk = await one("select * from claim_office_seat($1,'desk-2')", [officeA.id]);
    assert.ok(bobDesk);
    await session(ids.alice);
    await db.query("select public.remove_team_member($1)", [members.carol.id]);
    await admin();
    assert.equal(await seatOwner(officeA.id, "desk-1"), null, "removed member's seat is freed");
    assert.equal(await seatOwner(officeA.id, "desk-2"), members.bob.id, "other seats untouched");
    assert.equal(await roleOf(members.carol.id, teamA.id), null);
    assert.equal((await one("select count(*)::int as n from team_presence where member_id = $1", [members.carol.id])).n, 0);
    assert.equal((await one("select team_id from team_members where id = $1", [members.carol.id])).team_id, teamD.id);
    assert.equal(await roleOf(members.carol.id, teamD.id), "owner", "other memberships kept");
    await session(ids.carol);
    assert.equal((await rows("select * from projects where team_id = $1", [teamA.id])).length, 0);

    // Rejoining with the same code: viewer again. Leaving and rejoining: still viewer.
    await one("select * from join_team($1)", [teamA.invite_code]);
    assert.equal(await roleOf(members.carol.id, teamA.id), "viewer");
    await db.query("select public.leave_team()");
    await one("select * from join_team($1)", [teamA.invite_code]);
    assert.equal(await roleOf(members.carol.id, teamA.id), "viewer", "leave + rejoin stays viewer");

    // Removing someone who is looking at another team keeps that team active.
    await one("select * from switch_team($1)", [teamD.id]);
    await session(ids.alice);
    await db.query("select public.remove_team_member($1)", [members.carol.id]);
    await admin();
    assert.equal((await one("select team_id from team_members where id = $1", [members.carol.id])).team_id, teamD.id);

    // Removing someone whose only team it is leaves them without a team.
    await session(ids.dave);
    await one("select * from join_team($1)", [teamA.invite_code]);
    await session(ids.alice);
    await db.query("select public.remove_team_member($1)", [members.dave.id]);
    await admin();
    assert.equal((await one("select team_id from team_members where id = $1", [members.dave.id])).team_id, null);

    // Rollback: viewers become members, two roles again, joiners are members.
    await session(ids.carol);
    await one("select * from join_team($1)", [teamA.invite_code]);
    await admin();
    await db.exec(readSql("rollback-member-roles"));
    assert.equal(await roleOf(members.carol.id, teamA.id), "member");
    await rejects("update team_memberships set role = 'viewer' where member_id = $1", [members.carol.id], "23514");
    assert.equal((await one("select count(*)::int as n from pg_proc where proname in ('set_member_role','remove_team_member','can_edit_team','lock_owner_team','check_office_layout_editor')")).n, 0);
    assert.equal((await one("select count(*)::int as n from pg_policies where policyname like 'role\\_%'")).n, 0);
    await session(ids.carol);
    await one("insert into projects(name,owner_id) values ('되돌린 뒤',$1) returning id", [ids.carol]);
    await one("insert into project_checklist_items(project_id,content) values ($1,'되돌린 뒤') returning id", [project.id]);
    assert.equal((await one("select public.can_edit_checklist_project($1) as ok", [project.id])).ok, true, "rollback restores checklist hook");
    await session(ids.dave);
    await one("select * from join_team($1)", [teamA.invite_code]);
    await admin();
    assert.equal(await roleOf(members.dave.id, teamA.id), "member");
    // The original seat guard is back: own seat release still works, others' seats still protected.
    await session(ids.alice);
    const items = (await one("select items from office_layouts where id = $1", [officeA.id])).items
      .map((entry) => (entry.id === "desk-2" ? { ...entry, member_id: null } : entry));
    await rejects("update office_layouts set items = $2 where id = $1", [officeA.id, JSON.stringify(items)]);
    // Installing again after a rollback works.
    await admin();
    await db.exec(readSql("schema-member-roles"));
    assert.equal(await roleOf(members.dave.id, teamA.id), "member");
  } finally {
    await db.close();
  }
}

// Install order member-roles -> checklist: the checklist hook kept from member-roles still blocks viewers.
async function reverseOrderSuite() {
  const schemas = baseSchemas.filter((name) => name !== "schema-project-checklist");
  const { db, one, rejects, session, admin } = await openDb(schemas);
  try {
    await session(ids.alice);
    const team = await one("select * from create_team('역순팀')");
    const project = await one("insert into projects(name,owner_id) values ('역순 과업',$1) returning *", [ids.alice]);
    await admin();
    await db.exec(readSql("schema-member-roles"));
    await db.exec(readSql("schema-project-checklist"));
    await session(ids.bob);
    await one("select * from join_team($1)", [team.invite_code]);
    await rejects("insert into project_checklist_items(project_id,content) values ($1,'x')", [project.id]);
    assert.equal((await one("select public.can_edit_checklist_project($1) as ok", [project.id])).ok, false);
    await session(ids.alice);
    await one("insert into project_checklist_items(project_id,content) values ($1,'팀장') returning id", [project.id]);
    // Owner leaves: a writer (carol, joined later) is preferred over an older viewer (bob).
    await session(ids.carol);
    await one("select * from join_team($1)", [team.invite_code]);
    await session(ids.alice);
    await db.query("select public.set_member_role($1,'member')", [(await one("select id from team_members where user_id = $1", [ids.carol])).id]);
    await db.query("select public.leave_team()");
    await admin();
    assert.equal((await one("select m.user_id from team_memberships s join team_members m on m.id = s.member_id where s.team_id = $1 and s.role = 'owner'", [team.id])).user_id, ids.carol);
    // Rollback without checklist installed must also work.
    const bare = await openDb(schemas.filter((name) => name !== "schema-project-checklist"));
    try {
      await bare.db.exec(readSql("schema-member-roles"));
      await bare.db.exec(readSql("rollback-member-roles"));
      assert.equal((await bare.one("select to_regprocedure('public.can_edit_checklist_project(uuid)') as r")).r, null);
    } finally {
      await bare.db.close();
    }
  } finally {
    await db.close();
  }
}

(async () => {
  await rolesSuite();
  await reverseOrderSuite();
  console.log("PASS: install order member-roles -> checklist keeps viewers out of checklist; rollback works without checklist SQL.");
  console.log("PASS: member roles — viewer team writes refused (insert 42501, update/delete 0 rows), personal writes kept (private event, check-in, position, own seat, profile), joiners viewer, empty team first joiner owner.");
  console.log("PASS: set_member_role owners only (22023/P0002/stale screen), several owners, last owner kept (23514); remove_team_member frees seat/position/membership, moves active team, rejoin stays viewer; release flag unusable from direct writes; rollback + reinstall.");
})().catch((error) => { console.error(error); process.exitCode = 1; });
