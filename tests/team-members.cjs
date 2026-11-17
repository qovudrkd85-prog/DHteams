/* eslint-disable @typescript-eslint/no-require-imports -- Local browser verification of the team members section. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const { installAccountMock } = require("./helpers/account-mock.cjs");
const baseURL = process.env.TEST_BASE_URL || "http://localhost:3001";
if (!["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname)) throw new Error("Only local test servers are allowed.");

const meId = "00000000-0000-4000-8000-000000000101";
const parkId = "00000000-0000-4000-8000-000000000102";

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, baseURL });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(baseURL).origin });
    const members = [{ id: meId, name: "김민수", role: "설계팀 · 과장", avatar: "🧑‍💻", color: "#547867", created_at: new Date().toISOString() }];
    const state = await installAccountMock(context, { members });
    const team = state.team;
    let list = [
      { member_id: meId, name: "김민수", title: "설계팀 · 과장", avatar: "🧑‍💻", color: "#547867", role: "owner", joined_at: "2026-11-01T00:00:00Z", is_me: true },
      { member_id: parkId, name: "박지은", title: "설계팀 · 대리", avatar: "🦊", color: "#8a5a44", role: "viewer", joined_at: "2026-11-02T00:00:00Z", is_me: false },
    ];
    const calls = [];
    await context.route("**/api/team", async (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: { teamId: team.id, members: list } });
      const input = route.request().postDataJSON();
      calls.push(input);
      if (input.action === "setRole") list = list.map((m) => (m.member_id === input.memberId ? { ...m, role: input.role } : m));
      if (input.action === "remove") list = list.filter((m) => m.member_id !== input.memberId);
      const account = { id: state.account.id, username: state.account.username, member: state.account.member, team: state.team, teams: [{ id: team.id, name: team.name, is_owner: team.is_owner }] };
      return route.fulfill({ json: { configured: true, authenticated: true, account } });
    });
    await context.route("**/rest/v1/**", (route) => route.fulfill({ json: route.request().url().includes("/team_members") ? members : [] }));
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    const header = page.locator("header");
    const openTeamTab = async () => {
      await header.getByRole("button", { name: "내 설정", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "내 설정" });
      await dialog.getByRole("button", { name: "팀", exact: true }).click();
      return dialog;
    };

    // Owner: invite message, members list between invite code and leave, role select, remove.
    let dialog = await openTeamTab();
    const section = dialog.getByRole("region", { name: "팀원" });
    await section.getByText("박지은").waitFor();
    const order = await dialog.evaluate((node) => ["team-invite-code", "team-members", "team-leave"]
      .map((id) => node.querySelector(`[data-testid="${id}"]`)).map((el, i, all) => i === 0 || (all[i - 1].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0));
    assert.deepEqual(order, [true, true, true], "invite code → members → leave");
    const mail = dialog.getByTestId("team-invite-mail");
    assert.match(await mail.getAttribute("href"), /^mailto:\?subject=.+&body=.+%0D%0A/);
    await dialog.getByRole("button", { name: "복사" }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    assert.ok(copied.includes("K7QM-3XPA") && copied.includes(new URL(baseURL).origin) && copied.includes("읽기 권한"), copied);

    const meSelect = section.getByRole("combobox", { name: "김민수 권한" });
    assert.equal(await meSelect.locator("option[value=viewer]").isDisabled(), true, "last owner cannot step down");
    await section.getByText("팀장은 최소 1명").waitFor();
    assert.equal(await section.getByRole("button", { name: "김민수 내보내기" }).count(), 0, "no remove on my own row");
    await section.getByRole("combobox", { name: "박지은 권한" }).selectOption("member");
    await page.waitForFunction(() => document.querySelector('[aria-label="박지은 권한"]')?.value === "member");
    assert.deepEqual(calls.at(-1), { action: "setRole", expectedTeamId: team.id, memberId: parkId, role: "member" });
    await section.getByRole("button", { name: "박지은 내보내기" }).click();
    await section.getByRole("alert").getByText(/내보내면/).waitFor();
    await section.getByRole("button", { name: "내보내기", exact: true }).click();
    await section.getByText("박지은", { exact: true }).waitFor({ state: "hidden" });
    assert.deepEqual(calls.at(-1), { action: "remove", expectedTeamId: team.id, memberId: parkId });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });

    // Viewer: read-only badge, roles as text only, no remove buttons.
    Object.assign(team, { is_owner: false, can_rotate_code: false, role: "viewer", can_write: false });
    list = [
      { ...list[0], member_id: parkId, name: "박지은", is_me: false, role: "owner" },
      { ...list[0], is_me: true, role: "viewer", joined_at: "2026-11-03T00:00:00Z" },
    ];
    await page.reload();
    dialog = await openTeamTab();
    await dialog.getByText("읽기 전용").waitFor();
    const viewerSection = dialog.getByRole("region", { name: "팀원" });
    await viewerSection.getByText("박지은").waitFor();
    assert.equal(await viewerSection.getByRole("combobox").count(), 0);
    assert.equal(await viewerSection.getByRole("button", { name: /내보내기/ }).count(), 0);
    await viewerSection.getByText("팀장", { exact: true }).waitFor();
    await viewerSection.getByText("읽기", { exact: true }).waitFor();

    // Phone width: the section fits.
    await page.setViewportSize({ width: 375, height: 760 });
    const box = await viewerSection.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 375, JSON.stringify(box));
    assert.deepEqual(errors, []);
    console.log("PASS: team members section (owner: list, role select, last-owner guard, remove with confirm; viewer: read-only badge, text roles), invite copy + mailto, fits 375px.");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
