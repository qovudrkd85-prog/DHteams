/* eslint-disable @typescript-eslint/no-require-imports -- Local-only browser check of the "과업 할 일" tab; every DB request is mocked. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const { installGameWorldMock, id } = require("./helpers/game-world-mock.cjs");
const baseURL = process.env.TEST_BASE_URL || "http://localhost:3001";
if (!["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname)) throw new Error("Only a local test server is allowed.");

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());

/** In-memory project_checklist_items behind the /api/db proxy (PostgREST-shaped answers). */
async function mockChecklist(page, projectId) {
  let revision = 0;
  const stamp = () => new Date(Date.now() + ++revision).toISOString();
  const rows = [{
    id: id(900), project_id: projectId, content: "날짜 없는 일", done: false, due_date: null, sort_order: 1,
    created_by: null, creator_name: "이지은", created_at: stamp(), updated_at: stamp(), deleted_at: null,
  }];
  const writes = [];
  await page.route("**/rest/v1/project_checklist_items**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const single = (request.headers().accept ?? "").includes("object");
    const answer = (row) => route.fulfill({ json: single ? row : (row ? [row] : []) });
    if (request.method() === "GET") return route.fulfill({ json: rows.filter((row) => !row.deleted_at) });
    const body = request.postDataJSON();
    writes.push({ method: request.method(), body });
    if (request.method() === "POST") {
      assert.equal(body.created_by, undefined, "The author is stamped by the server, never sent.");
      const row = { done: false, due_date: null, sort_order: 0, ...body, id: id(901 + rows.length), created_by: null, creator_name: "김민수", created_at: stamp(), updated_at: stamp(), deleted_at: null };
      rows.push(row);
      return answer(row);
    }
    const rowId = url.searchParams.get("id")?.replace(/^eq\./, "");
    const seen = url.searchParams.get("updated_at")?.replace(/^eq\./, "");
    const row = rows.find((r) => r.id === rowId && r.updated_at === seen);
    if (!row) return answer(null);
    Object.assign(row, body, { updated_at: stamp() });
    return answer(row);
  });
  return { rows, writes };
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: "Asia/Seoul" });
    const state = await installGameWorldMock(context);
    const projectId = id(800);
    state.db.projects.push({ id: projectId, name: "시험 하천 과업", code: "T-1", description: null, owner_id: id(1), created_at: new Date().toISOString(), deleted_at: null });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const checklist = await mockChecklist(page, projectId);
    await page.goto(baseURL, { waitUntil: "domcontentloaded" });
    await page.getByTestId("hub-tab-team").waitFor();

    // 1. The tab sits between the team room and the garage.
    const tabs = await page.locator('[role="tablist"] [role="tab"]').evaluateAll((els) => els.map((el) => el.dataset.testid));
    assert.deepEqual(tabs, ["hub-tab-team", "hub-tab-tasks", "hub-tab-garage"]);
    await page.getByTestId("hub-tab-tasks").click();
    const tab = page.getByTestId("checklist-tab");
    await tab.waitFor();

    // 2. Expand the project: the seeded undated item shows.
    await page.getByTestId(`checklist-project-${projectId}`).click();
    const body = page.getByTestId("checklist-body");
    await body.waitFor();
    await body.getByText("날짜 없는 일").waitFor();

    // 3. Add an item with Enter, then give it today's date.
    await body.getByRole("textbox", { name: "새 할 일" }).fill("현장 조사");
    await body.getByRole("textbox", { name: "새 할 일" }).press("Enter");
    const added = body.locator('[data-testid="checklist-item"]', { hasText: "현장 조사" });
    await added.waitFor();
    assert.equal(checklist.rows.at(-1).creator_name, "김민수");
    await added.getByRole("button", { name: "현장 조사 날짜 넣기" }).click();
    await added.getByLabel("현장 조사 날짜").fill(today);
    for (let i = 0; i < 50 && checklist.rows.at(-1).due_date !== today; i++) await page.waitForTimeout(100);
    assert.equal(checklist.rows.at(-1).due_date, today, "The date was saved.");

    // 4. Check it: struck through, light gray, and it stays in place.
    const before = await body.locator('[data-testid="checklist-item"]').evaluateAll((els) => els.map((el) => el.dataset.item));
    await added.getByRole("checkbox", { name: "현장 조사 완료" }).check();
    await page.waitForFunction(() => document.querySelector('[data-testid="checklist-item"][data-done="true"]') !== null);
    assert.equal(await added.getAttribute("data-done"), "true");
    const textClass = await added.getByTestId("checklist-item-text").getAttribute("class");
    assert.ok(textClass.includes("line-through") && textClass.includes("text-slate-400"), textClass);
    const after = await body.locator('[data-testid="checklist-item"]').evaluateAll((els) => els.map((el) => el.dataset.item));
    assert.deepEqual(after, before, "A checked item does not jump.");
    assert.equal(await page.getByTestId("checklist-count").first().textContent(), "1/2");

    // 5. Team calendar: the dated item is a project-coloured chip; the undated one is a count line.
    await page.getByTestId("hub-tab-team").click();
    const calendar = page.getByTestId("team-calendar-inline");
    const chip = calendar.locator('a[data-source="check"]', { hasText: "현장 조사" }).first();
    await chip.waitFor();
    assert.equal(await chip.getAttribute("data-deadline"), "done");
    assert.ok((await chip.getAttribute("title")).includes("☑ 현장 조사"));
    assert.equal(await chip.getAttribute("href"), `/?tab=tasks&project=${projectId}`);
    const undated = calendar.locator(`[data-undated-checklist="${projectId}"]`);
    await undated.waitFor();
    assert.equal((await undated.textContent()).trim(), "날짜 없는 할 일 1건");

    // 6. The count line opens that project in the checklist tab.
    await undated.click();
    await page.waitForFunction(() => document.querySelector('[data-testid="hub-tab-tasks"]')?.getAttribute("aria-selected") === "true");
    await page.getByTestId("checklist-body").waitFor();

    assert.deepEqual(errors, [], `page errors: ${errors.join(" | ")}`);
    console.log("PASS: checklist tab order, expand, add with Enter, date, check -> line-through gray in place, calendar chip (☑, done, link) and undated count line opening the tab.");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
