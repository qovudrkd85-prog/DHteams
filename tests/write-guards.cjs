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

  console.log("PASS: write guards (0-row update/delete -> permission message).");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
