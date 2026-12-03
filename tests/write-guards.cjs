/* eslint-disable @typescript-eslint/no-require-imports -- Write guards (#2/#3) against a fake Supabase client, no network. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const transpile = (file) => ts.transpileModule(fs.readFileSync(path.resolve(__dirname, "../src/lib", file), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

// Fake client: records every builder call; each await resolves to the next queued result.
const calls = [];
const results = [];
function builder(table) {
  const record = { table, ops: [] };
  calls.push(record);
  const chain = new Proxy({}, {
    get(_, name) {
      if (name === "then") {
        const result = results.shift() ?? { data: null, error: null };
        return (resolve, reject) => Promise.resolve(result).then(resolve, reject);
      }
      return (...args) => {
        record.ops.push([name, ...args]);
        return chain;
      };
    },
  });
  return chain;
}
function load(file, deps = {}) {
  const box = {
    exports: {}, module: { exports: {} },
    require: (name) => {
      if (name === "@/lib/supabase/client") return { createClient: () => ({ from: builder }) };
      if (name in deps) return deps[name];
      throw new Error(`unexpected import ${name}`);
    },
  };
  box.exports = box.module.exports;
  vm.runInNewContext(transpile(file), box);
  return box.module.exports;
}
const PERMISSION = "권한이 없거나 팀이 바뀌었습니다. 새로고침해 주세요.";
const dbErrors = load("db-errors.ts");
const q = load("queries.ts", { "@/lib/db-errors": dbErrors });
const ci = load("checklist-items.ts", { "@/lib/db-errors": dbErrors });
const reset = () => { calls.length = 0; results.length = 0; };
const rejectsWith = (promise, message) => assert.rejects(promise, (error) => error.message === message);

(async () => {
  // #2: soft delete / restore / purge that touched 0 rows (RLS hid it, or the team changed) must not look saved.
  const zeroRowWrites = [
    ["deleteProject", () => q.deleteProject("p1")],
    ["deleteNode", () => q.deleteNode("n1", ["n2"])],
    ["deleteLog", () => q.deleteLog("l1")],
    ["deleteSchedule", () => q.deleteSchedule("s1")],
    ["restoreItem", () => q.restoreItem("schedule", "s1")],
    ["purgeItem", () => q.purgeItem("node", "n1")],
  ];
  for (const [name, run] of zeroRowWrites) {
    reset();
    results.push({ data: [], error: null });
    await rejectsWith(run(), PERMISSION);
    assert.deepEqual(calls[0].ops.find((o) => o[0] === "select"), ["select", "id"], `${name} asks for the touched ids`);
    reset();
    results.push({ data: [{ id: "x" }], error: null });
    await run(); // one row touched: fine
  }

  // #3: Postgres 42501 (RLS refused) and PostgREST PGRST116 (.single() got 0 rows) read as a permission problem.
  const denied = { data: null, error: { code: "42501", message: "new row violates row-level security policy" } };
  const noRow = { data: null, error: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" } };
  reset(); results.push(denied);
  await rejectsWith(q.updateProject("p1", { name: "x" }), PERMISSION);
  reset(); results.push(noRow);
  await rejectsWith(q.renameNode("n1", "x"), PERMISSION);
  reset(); results.push(denied);
  await rejectsWith(q.deleteProject("p1"), PERMISSION);
  reset(); results.push(denied);
  await rejectsWith(q.updateSchedule("s1", { title: "x" }, "u1"), PERMISSION);
  reset(); results.push({ data: null, error: { code: "23503", message: "other failure" } });
  await rejectsWith(q.updateProject("p1", { name: "x" }), "other failure");

  // Schedule 0-row conditional update: row unchanged (still u1) = refused, not a teammate conflict.
  reset(); results.push({ data: null, error: null }, { data: { updated_at: "u1" }, error: null });
  await rejectsWith(q.updateSchedule("s1", { title: "x" }, "u1"), PERMISSION);
  reset(); results.push({ data: null, error: null }, { data: { updated_at: "u2" }, error: null });
  await assert.rejects(q.updateSchedule("s1", { title: "x" }, "u1"), (e) => e.name === "ScheduleConflictError");
  reset(); results.push({ data: null, error: null }, { data: null, error: null });
  await assert.rejects(q.updateSchedule("s1", { title: "x" }, "u1"), (e) => e.name === "ScheduleConflictError", "deleted row stays a conflict");

  // Month memo: 0 rows but the stored updated_at is still our base = refused.
  reset(); results.push({ data: null, error: null }, { data: { content: "a", updated_at: "b1" }, error: null });
  await rejectsWith(q.saveMemoChecked("p1", "2026-12", "new", "b1"), PERMISSION);
  reset(); results.push({ data: null, error: null }, { data: { content: "theirs", updated_at: "b2" }, error: null });
  await assert.rejects(q.saveMemoChecked("p1", "2026-12", "new", "b1"), (e) => e.name === "MemoConflictError");
  reset(); results.push(denied);
  await rejectsWith(q.saveMemoChecked("p1", "2026-12", "new", null), PERMISSION);

  // Checklist: same mapping and the same refused-vs-conflict split.
  const item = { id: "c1", project_id: "p1", content: "x", done: false, due_date: null, sort_order: 0, created_by: null, creator_name: null, created_at: "t0", updated_at: "u1", deleted_at: null };
  reset(); results.push(denied);
  await rejectsWith(ci.addChecklistItem({ project_id: "p1", content: "x" }), PERMISSION);
  reset(); results.push({ data: null, error: null }, { data: { updated_at: "u1" }, error: null });
  await rejectsWith(ci.updateChecklistItem(item, { done: true }), PERMISSION);
  reset(); results.push({ data: null, error: null }, { data: { updated_at: "u2" }, error: null });
  await assert.rejects(ci.updateChecklistItem(item, { done: true }), (e) => e.name === "ChecklistConflictError");
  reset(); results.push({ data: null, error: { code: "PGRST205", message: "missing" } });
  await assert.rejects(ci.listChecklistItems(), (e) => e.name === "ChecklistUnavailableError");

  console.log("PASS: write guards (0-row update/delete, 42501/PGRST116 -> permission message, refused vs conflict).");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
