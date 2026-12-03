/* eslint-disable @typescript-eslint/no-require-imports -- Project checklist helpers against a fake Supabase client, no network. */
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
const ci = load("checklist-items.ts", { "@/lib/db-errors": load("db-errors.ts") });
const pd = load("project-deadlines.ts", {
  "@/lib/week-blocks": load("week-blocks.ts"),
  "@/lib/week-view": load("week-view.ts"),
});
const op = (record, name) => record.ops.filter((o) => o[0] === name);
const plain = (value) => JSON.parse(JSON.stringify(value));

const item = (id, extra = {}) => ({
  id, project_id: "p1", content: id, done: false, due_date: null, sort_order: 0,
  created_by: null, creator_name: "김", created_at: "t0", updated_at: "u1", deleted_at: null, ...extra,
});

(async () => {
  // Done styling: a checked item is struck through and light gray.
  assert.equal(ci.doneTextClass(true), "line-through text-slate-400");
  assert.equal(ci.doneTextClass(false), "");

  // #9 background reload (focus / every 30s): only on a visible page with no item save in flight.
  assert.equal(ci.CHECKLIST_REFRESH_MS, 30000);
  assert.equal(ci.shouldRefreshChecklist({ visible: true, busy: 0 }), true);
  assert.equal(ci.shouldRefreshChecklist({ visible: true, busy: 1 }), false, "a save in flight is never overwritten");
  assert.equal(ci.shouldRefreshChecklist({ visible: false, busy: 0 }), false);

  // Summary: done/total and the nearest open date (done and undated ones do not count for the date).
  const mixed = [
    item("a", { done: true, due_date: "2026-11-03" }),
    item("b", { due_date: "2026-11-20" }),
    item("c", { due_date: "2026-11-10" }),
    item("d"),
  ];
  assert.deepEqual(plain(ci.checklistSummary(mixed)), { done: 1, total: 4, nextDue: "2026-11-10" });
  assert.deepEqual(plain(ci.checklistSummary([])), { done: 0, total: 0, nextDue: null });

  // Expand order: open first, done gathered at the bottom, each by sort_order then created_at. Input untouched.
  const ordered = [
    item("x", { sort_order: 1, done: true }),
    item("y", { sort_order: 2 }),
    item("z", { sort_order: 0, created_at: "t2" }),
    item("w", { sort_order: 0, created_at: "t1" }),
  ];
  const copy = JSON.stringify(ordered);
  assert.deepEqual(plain(ci.openOrder(ordered)), ["w", "z", "y", "x"]);
  assert.equal(JSON.stringify(ordered), copy, "Input is not mutated.");
  // Checking an item keeps it in place: arrange follows the snapshot, new items go last.
  const toggled = ordered.map((row) => (row.id === "w" ? { ...row, done: true } : row));
  const added = [...toggled, item("n", { sort_order: 9, created_at: "t9" })];
  assert.deepEqual(Array.from(ci.arrangeItems(added, ["w", "z", "y", "x"]), (row) => row.id), ["w", "z", "y", "x", "n"]);
  assert.equal(ci.nextSortOrder(ordered), 3);
  assert.equal(ci.nextSortOrder([]), 1);

  // listChecklistItems: live rows in list order.
  results.push({ data: [item("a")], error: null });
  assert.equal((await ci.listChecklistItems()).length, 1);
  let rec = calls.at(-1);
  assert.equal(rec.table, "project_checklist_items");
  assert.deepEqual(op(rec, "is")[0].slice(1), ["deleted_at", null]);
  assert.deepEqual(plain(op(rec, "order").map((o) => o.slice(1))), [["sort_order", { ascending: true }], ["created_at", { ascending: true }]]);

  // Calendar read: dated items in range, plus open undated ones (for the count line).
  results.push({ data: [], error: null });
  await ci.listCalendarChecklistItems("2026-10-26", "2026-12-06");
  rec = calls.at(-1);
  assert.deepEqual(op(rec, "or")[0].slice(1), ["and(due_date.gte.2026-10-26,due_date.lte.2026-12-06),and(due_date.is.null,done.is.false)"]);

  // Missing table: unavailable error; RLS refusal reads as the permission message (#3); other errors stay plain.
  for (const code of ["PGRST205", "42P01"]) {
    results.push({ data: null, error: { code, message: "missing" } });
    await assert.rejects(ci.listChecklistItems(), (e) => e instanceof ci.ChecklistUnavailableError);
  }
  results.push({ data: null, error: { code: "42501", message: "permission denied" } });
  await assert.rejects(ci.listChecklistItems(), (e) => !(e instanceof ci.ChecklistUnavailableError) && e.message === "권한이 없거나 팀이 바뀌었습니다. 새로고침해 주세요.");
  results.push({ data: null, error: { code: "57014", message: "canceling statement" } });
  await assert.rejects(ci.listChecklistItems(), (e) => e.message === "canceling statement");

  // Add sends only project, trimmed text, date and order; author columns come from the server.
  results.push({ data: item("new"), error: null });
  await ci.addChecklistItem({ project_id: "p1", content: "  도면 검토 ", due_date: "", sort_order: 4, created_by: "x", creator_name: "위조" });
  rec = calls.at(-1);
  assert.deepEqual(plain(op(rec, "insert")[0][1]), { project_id: "p1", content: "도면 검토", due_date: null, sort_order: 4 });
  await assert.rejects(ci.addChecklistItem({ project_id: "p1", content: "  " }), /내용을 입력/);
  await assert.rejects(ci.addChecklistItem({ project_id: "p1", content: "가".repeat(301) }), /300자/);

  // Update: only the given fields, conditional on updated_at; no row back = conflict.
  results.push({ data: item("a", { done: true, updated_at: "u2" }), error: null });
  const saved = await ci.updateChecklistItem(item("a"), { done: true });
  assert.equal(saved.updated_at, "u2");
  rec = calls.at(-1);
  assert.deepEqual(plain(op(rec, "update")[0][1]), { done: true });
  assert.deepEqual(op(rec, "eq").map((o) => o.slice(1)), [["id", "a"], ["updated_at", "u1"]]);
  results.push({ data: item("a"), error: null });
  await ci.updateChecklistItem(item("a"), { content: " 새 글 ", due_date: "" });
  assert.deepEqual(plain(op(calls.at(-1), "update")[0][1]), { content: "새 글", due_date: null });
  results.push({ data: null, error: null });
  await assert.rejects(ci.updateChecklistItem(item("a"), { done: false }), (e) => e instanceof ci.ChecklistConflictError);

  // Soft delete and restore.
  results.push({ data: item("a", { deleted_at: "d" }), error: null });
  await ci.setChecklistItemDeleted(item("a"), true);
  assert.equal(typeof op(calls.at(-1), "update")[0][1].deleted_at, "string");
  results.push({ data: item("a"), error: null });
  await ci.setChecklistItemDeleted(item("a"), false);
  assert.equal(op(calls.at(-1), "update")[0][1].deleted_at, null);

  // Calendar merge: dated items become project deadlines (source "check"), undated and other teams' are dropped.
  const projects = [{ id: "p1", name: "가 과업" }, { id: "p2", name: "나 과업", code: "C-2" }];
  const checks = [
    item("k1", { due_date: "2026-11-12", content: "현장 조사" }),
    item("k2", { due_date: "2026-11-05", content: "보고서", done: true, project_id: "p2" }),
    item("k3", { content: "날짜 없음" }),
    item("k4", { content: "날짜 없음 완료", done: true }),
    item("k5", { content: "다른 팀", due_date: "2026-11-12", project_id: "other" }),
    item("k6", { content: "p2 날짜 없음", project_id: "p2" }),
  ];
  const checkDeadlines = pd.checklistToDeadlines(checks, projects);
  assert.deepEqual(Array.from(checkDeadlines, (d) => d.id), ["check:k1", "check:k2"]);
  const k1 = checkDeadlines[0];
  assert.equal(k1.source, "check");
  assert.equal(k1.title, "☐ 현장 조사");
  assert.equal(k1.project_name, "가 과업");
  assert.equal(k1.assignee, null);
  assert.equal(checkDeadlines[1].title, "☑ 보고서");
  assert.equal(checkDeadlines[1].done, true);
  assert.equal(checkDeadlines[1].project_code, "C-2");
  assert.equal(pd.deadlineHref(k1), "/?tab=tasks&project=p1");
  const schedule = { id: "s1", project_id: "p1", project_name: "가 과업", project_code: null, title: "착수", due_date: "2026-11-08", assignee: null, done: false, color: "yellow" };
  assert.equal(pd.deadlineHref(schedule), "/projects/p1?view=schedule");
  const merged = pd.mergeDeadlines([schedule], checkDeadlines);
  assert.deepEqual(Array.from(merged, (d) => d.id), ["check:k2", "s1", "check:k1"], "Merged list is in date order.");

  // Undated open count per project (done and dated ones excluded, unknown projects dropped).
  assert.deepEqual(plain(pd.undatedOpenCounts(checks, projects)), [
    { project_id: "p1", project_name: "가 과업", count: 1 },
    { project_id: "p2", project_name: "나 과업", count: 1 },
  ]);
  assert.deepEqual(plain(pd.undatedOpenCounts([], projects)), []);

  console.log("PASS: project checklist done styling, summary, open order and in-place arrange, list/calendar queries, unavailable detection, add/update/delete payloads and conflict, calendar merge (dated only, source check, ☐/☑, href), undated open counts.");
})().catch((error) => { console.error(error); process.exitCode = 1; });
