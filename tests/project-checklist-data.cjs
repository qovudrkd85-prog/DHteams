/* eslint-disable @typescript-eslint/no-require-imports -- Isolated PostgreSQL checks for schema-project-checklist.sql. */
// Local in-memory PostgreSQL only. No .env reads or Supabase connections.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PGlite } = require(process.env.PGLITE_MODULE || "@electric-sql/pglite");

const ids = { alice: "40000000-0000-0000-0000-000000000001", bob: "40000000-0000-0000-0000-000000000002", carol: "40000000-0000-0000-0000-000000000003" };
const setupSql = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create table auth.users(id uuid primary key, email text unique, raw_user_meta_data jsonb not null default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid; $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  create publication supabase_realtime_stub;
`.replace("create publication supabase_realtime_stub;", "");
const base = ["schema", "schema-open-mode", "schema-update-all", "schema-trash", "schema-department-events", "schema-team-workspace", "schema-accounts", "schema-office-presence", "schema-teams", "schema-team-memberships"];
const HOOK = process.env.HOOK || "can_edit_checklist_project";
const readSql = (name) => name === "schema-project-checklist" && process.env.PC_SQL ? fs.readFileSync(process.env.PC_SQL, "utf8") : fs.readFileSync(path.resolve(__dirname, `../supabase/${name}.sql`), "utf8");

(async () => {
  const db = new PGlite();
  const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
  const rows = async (sql, params = []) => (await db.query(sql, params)).rows;
  const rejects = (sql, params = [], code = "42501") => assert.rejects(db.query(sql, params), (e) => { assert.equal(e.code, code, `${sql}: ${e.message}`); return true; });
  const session = async (id) => { await db.exec("reset role"); await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id || ""]); await db.exec("set role authenticated"); };
  await db.exec(setupSql);
  for (const s of base) await db.exec(readSql(s));
  for (const [u, id] of Object.entries(ids)) {
    await db.query("insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3)", [id, `${u}@members.dhteams.invalid`, JSON.stringify({ username: u })]);
    await db.query("update team_members set profile_completed = true where user_id = $1", [id]);
  }
  await db.exec("reset role");
  await db.exec(readSql("schema-project-checklist"));
  await db.exec(readSql("schema-project-checklist")); // idempotent re-run

  await session(ids.alice);
  const teamA = await one("select * from create_team('A팀')");
  const pA = await one("insert into projects(name,owner_id) values ('A',$1) returning *", [ids.alice]);
  await session(ids.bob);
  await one("select * from join_team($1)", [teamA.invite_code]);
  await session(ids.carol);
  await one("select * from create_team('B팀')");
  const pB = await one("insert into projects(name,owner_id) values ('B',$1) returning *", [ids.carol]);

  // Team A member writes; creator is stamped by server, not forged.
  await session(ids.alice);
  const item = await one("insert into project_checklist_items(project_id,content,due_date,created_by,creator_name) values ($1,'  할 일  ','2026-12-01',$2,'위조') returning *", [pA.id, ids.bob]);
  assert.notEqual(item.creator_name, "위조");
  assert.ok(item.created_by && item.created_by !== ids.bob);
  await rejects("insert into project_checklist_items(project_id,content) values ($1,'x')", [pB.id]);
  await rejects("insert into project_checklist_items(project_id,content) values ($1,'   ')", [pA.id], "23514");
  await rejects("insert into project_checklist_items(project_id,content) values ($1,$2)", [pA.id, "x".repeat(301)], "23514");
  // Teammate bob sees + edits; creator and project_id stay.
  await session(ids.bob);
  assert.equal((await rows("select id from project_checklist_items")).length, 1);
  const upd = await one("update project_checklist_items set done = true, project_id = $2, created_by = $3 where id = $1 returning *", [item.id, pB.id, ids.bob]);
  assert.equal(upd.project_id, pA.id); assert.equal(upd.created_by, item.created_by); assert.equal(upd.done, true);
  await rejects("delete from project_checklist_items where id = $1", [item.id]);
  // Other team sees nothing, cannot update.
  await session(ids.carol);
  assert.equal((await rows("select id from project_checklist_items")).length, 0);
  assert.equal((await db.query("update project_checklist_items set done=false where id=$1", [item.id])).affectedRows, 0);
  await one("insert into project_checklist_items(project_id,content) values ($1,'B 일') returning id", [pB.id]);
  // anon blocked.
  await db.exec("reset role"); await db.exec("set role anon");
  await rejects("select * from project_checklist_items");
  await rejects(`select public.${HOOK}($1)`, [pA.id]);
  await db.exec("reset role");
  // Cascade on project delete.
  await db.query("delete from projects where id = $1", [pB.id]);
  assert.equal((await one("select count(*)::int n from project_checklist_items where project_id=$1", [pB.id])).n, 0);
  // Rollback clean, re-runnable; hook function kept.
  await db.exec(readSql("rollback-project-checklist"));
  await db.exec(readSql("rollback-project-checklist"));
  assert.equal((await one("select to_regclass('public.project_checklist_items') r")).r, null);
  assert.equal((await one("select to_regprocedure('public.stamp_project_checklist_item()') r")).r, null);
  assert.notEqual((await one(`select to_regprocedure('public.${HOOK}(uuid)') r`)).r, null);
  await db.exec(readSql("schema-project-checklist")); // reinstall after rollback
  console.log("project-checklist-data: all checks passed");
  await db.close();
})().catch((e) => { console.error(e); process.exit(1); });
