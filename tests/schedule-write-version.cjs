/* eslint-disable @typescript-eslint/no-require-imports -- Source check of schedule-calendar.tsx write guards (#6), no browser. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// A poll that started before a write and answers after it must be dropped (department-calendar.tsx pattern):
// every write bumps the request number when it starts and when it ends, so reload()'s `mine !== version.current`
// check discards the late rows.
const source = fs.readFileSync(path.resolve(__dirname, "../src/components/schedule-calendar.tsx"), "utf8");
const writes = ["addQuick", "rename", "removeWithUndo", "submitEdit", "toggleDone", "remove"];

function body(name) {
  const start = source.indexOf(`async function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  const next = source.indexOf("\n  async function ", start + 1);
  const close = source.indexOf("\n  const ", start + 1);
  const ends = [next, close].filter((i) => i > start);
  return source.slice(start, Math.min(...ends, source.length));
}

const BEGIN = /^\s*beginWrite\(\);/m;
const END = /finally\s*\{\s*endWrite\(\);/;
for (const name of writes) {
  const text = body(name);
  assert.match(text, BEGIN, `${name} bumps the request number when it starts`);
  assert.match(text, END, `${name} bumps the request number when it ends`);
  assert.doesNotMatch(text, /mutating\.current(\+\+|--)/, `${name} goes through beginWrite/endWrite only`);
}
// The helpers themselves: count the write and bump version both times.
assert.match(source, /const beginWrite = \(\) => \{\s*mutating\.current\+\+;\s*version\.current\+\+;\s*\};/);
assert.match(source, /const endWrite = \(\) => \{\s*mutating\.current--;\s*version\.current\+\+;\s*\};/);
// And reload still drops a response whose number is no longer current.
assert.match(source, /if \(mine !== version\.current\) return;/);

console.log("PASS: schedule calendar writes bump the request number at start and end (late polls dropped).");
