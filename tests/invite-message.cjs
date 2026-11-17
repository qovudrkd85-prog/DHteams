/* eslint-disable @typescript-eslint/no-require-imports -- Pure invite message helpers, no network. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(path.resolve(__dirname, "../src/lib/account/invite-message.ts"), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
const sandbox = { exports: {}, module: { exports: {} } };
sandbox.exports = sandbox.module.exports;
vm.runInNewContext(outputText, sandbox);
const m = sandbox.module.exports;

const input = { teamName: "수자원 1팀", inviteCode: "ABCD2345", origin: "https://teams.example.com" };

// Code formatting.
assert.equal(m.formatInviteCode("ABCD2345"), "ABCD-2345");

// Message carries team name, formatted code, address, join steps and the read-only note.
const message = m.buildInviteMessage(input);
assert.ok(message.includes("수자원 1팀"), "team name");
assert.ok(message.includes("ABCD-2345"), "formatted code");
assert.ok(message.includes("https://teams.example.com"), "address");
assert.ok(message.includes("가입"), "sign-up step");
assert.ok(message.includes("초대코드"), "join-by-code step");
assert.ok(message.includes("읽기 권한"), "starts as viewer");
assert.ok(message.includes("쓰기 권한"), "owner grants write");
assert.ok(!message.includes("\r"), "plain message uses LF only");

// Trailing slash and blank origin are tolerated.
assert.ok(m.buildInviteMessage({ ...input, origin: "https://teams.example.com/" }).includes("https://teams.example.com\n"));
assert.ok(!m.buildInviteMessage({ ...input, origin: "" }).includes("접속 주소"), "no address line without origin");

// Subject.
assert.ok(m.buildInviteSubject("수자원 1팀").includes("수자원 1팀"));

// mailto: no recipient, Korean percent-encoded, CRLF line breaks, round-trips.
const href = m.buildInviteMailto(input);
assert.ok(href.startsWith("mailto:?subject="), href.slice(0, 40));
assert.ok(!/[가-힣]/.test(href), "Korean must be encoded");
assert.ok(!href.includes(" "), "spaces must be encoded");
assert.ok(href.includes("%0D%0A"), "CRLF line breaks");
assert.ok(!/(?<!%0D)%0A/.test(href), "no bare LF");
const query = new URLSearchParams(href.slice("mailto:?".length).replace(/\+/g, "%2B"));
assert.equal(query.get("subject"), m.buildInviteSubject(input.teamName));
assert.equal(query.get("body"), message.replace(/\n/g, "\r\n"));
// Characters that would break the query are encoded.
const tricky = m.buildInviteMailto({ ...input, teamName: "A&B=C?#팀" });
const trickyQuery = new URLSearchParams(tricky.slice("mailto:?".length));
assert.ok(trickyQuery.get("subject").includes("A&B=C?#팀"));
assert.equal([...trickyQuery.keys()].join(","), "subject,body");

console.log("PASS: invite message (team name, code, address, viewer note) and mailto link (encoded Korean, CRLF, no recipient).");
