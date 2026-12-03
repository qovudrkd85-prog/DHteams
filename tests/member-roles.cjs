/* eslint-disable @typescript-eslint/no-require-imports -- Pure member role helpers, no network. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(path.resolve(__dirname, "../src/lib/account/member-roles.ts"), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
const sandbox = { exports: {}, module: { exports: {} } };
sandbox.exports = sandbox.module.exports;
vm.runInNewContext(outputText, sandbox);
const r = sandbox.module.exports;
// Objects from the vm realm: compare as plain JSON.
const plain = (value) => JSON.parse(JSON.stringify(value));

// Role names and write access.
assert.deepEqual([...r.MEMBER_ROLES], ["owner", "member", "viewer"]);
assert.equal(r.ROLE_LABELS.owner, "팀장");
assert.equal(r.ROLE_LABELS.member, "쓰기");
assert.equal(r.ROLE_LABELS.viewer, "읽기");
assert.equal(r.isMemberRole("viewer"), true);
assert.equal(r.isMemberRole("admin"), false);
assert.equal(r.isMemberRole(undefined), false);
assert.equal(r.canWriteRole("owner"), true);
assert.equal(r.canWriteRole("member"), true);
assert.equal(r.canWriteRole("viewer"), false);
assert.equal(r.canWriteRole("unknown"), false, "unknown roles never write");

// Team space flags: legacy DB without roles keeps write access.
assert.deepEqual(plain(r.teamRoleFlags("viewer", false)), { role: "viewer", can_write: false });
assert.deepEqual(plain(r.teamRoleFlags("member", false)), { role: "member", can_write: true });
assert.deepEqual(plain(r.teamRoleFlags(undefined, true, true)), { role: "owner", can_write: true });
assert.deepEqual(plain(r.teamRoleFlags(undefined, true, false)), { role: "member", can_write: true });

// Member list: join memberships + profiles, owners first then joining order, me marked, unknown profiles skipped.
const memberships = [
  { member_id: "m3", role: "viewer", joined_at: "2026-11-03T00:00:00Z" },
  { member_id: "m1", role: "member", joined_at: "2026-11-01T00:00:00Z" },
  { member_id: "m2", role: "owner", joined_at: "2026-11-02T00:00:00Z" },
  { member_id: "ghost", role: "member", joined_at: "2026-11-04T00:00:00Z" },
  { member_id: "m4", role: "boss", joined_at: "2026-11-05T00:00:00Z" },
];
const profiles = [
  { id: "m1", name: "가", role: "대리", avatar: "🐱", color: "#111111" },
  { id: "m2", name: "나", role: "팀장", avatar: "🐶", color: "#222222" },
  { id: "m3", name: "다", role: "", avatar: "🦊", color: "#333333" },
  { id: "m4", name: "라", role: "사원", avatar: "🐻", color: "#444444" },
];
const list = r.toMemberEntries(memberships, profiles, "m1");
assert.deepEqual(list.map((e) => [e.member_id, e.role, e.is_me]), [["m2", "owner", false], ["m1", "member", true], ["m3", "viewer", false], ["m4", "viewer", false]]);
assert.deepEqual(plain(list[1]), { member_id: "m1", name: "가", title: "대리", avatar: "🐱", color: "#111111", role: "member", joined_at: "2026-11-01T00:00:00Z", is_me: true });

// Last-owner guard for the UI (the database enforces it too).
assert.equal(r.roleChangeBlock(list, "m2", "member"), "팀장은 최소 1명 있어야 합니다.");
assert.equal(r.roleChangeBlock(list, "m2", "owner"), null);
assert.equal(r.roleChangeBlock(list, "m1", "viewer"), null);
const twoOwners = list.map((e) => (e.member_id === "m1" ? { ...e, role: "owner" } : e));
assert.equal(r.roleChangeBlock(twoOwners, "m2", "viewer"), null);

// Screen write switch (#1): viewers read only; legacy/no-team accounts stay writable.
assert.equal(r.canEditTeam({ can_write: false }), false, "viewer gets read-only buttons");
assert.equal(r.canEditTeam({ can_write: true }), true);
assert.equal(r.canEditTeam(null), true, "no team row: keep old behavior (writable)");
assert.equal(r.canEditTeam(undefined), true);
assert.equal(r.canEditTeam({}), true, "legacy team without can_write stays writable");

console.log("PASS: member roles (labels, write access, legacy flags, member list order/me/unknown roles, last-owner guard).");
