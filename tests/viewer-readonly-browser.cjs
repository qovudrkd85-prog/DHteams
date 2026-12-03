/* eslint-disable @typescript-eslint/no-require-imports -- Local-only browser check: a viewer (읽기 전용) sees write controls disabled; every DB request is mocked. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const { installGameWorldMock, id } = require("./helpers/game-world-mock.cjs");
const baseURL = process.env.TEST_BASE_URL || "http://localhost:3001";
if (!["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname)) throw new Error("Only a local test server is allowed.");

async function run(canWrite) {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: "Asia/Seoul" });
    const state = await installGameWorldMock(context);
    if (!canWrite) Object.assign(state.account.team, { role: "viewer", can_write: false, is_owner: false, can_rotate_code: false });
    const projectId = id(800);
    state.db.projects.push({ id: projectId, name: "시험 하천 과업", code: "T-1", description: null, owner_id: id(1), created_at: new Date().toISOString(), deleted_at: null });
    await context.route("**/rest/v1/project_checklist_items**", (route) => route.fulfill({ json: [] }));
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(baseURL, { waitUntil: "domcontentloaded" });
    await page.getByTestId("hub-tab-team").waitFor();

    // 1. "+ 새 과업" button follows can_write.
    const newProject = page.getByRole("button", { name: /새 과업/ }).first();
    await newProject.waitFor();
    assert.equal(await newProject.isDisabled(), !canWrite, `새 과업 disabled should be ${!canWrite}`);

    // 2. Checklist tab: the new-item box follows can_write.
    await page.getByTestId("hub-tab-tasks").click();
    await page.getByTestId(`checklist-project-${projectId}`).click();
    const box = page.getByTestId("checklist-body").getByRole("textbox", { name: "새 할 일" });
    if (canWrite) assert.equal(await box.isDisabled(), false, "writer can type a new item");
    else assert.ok((await box.count()) === 0 || (await box.isDisabled()), "viewer cannot type a new item");

    assert.deepEqual(errors, [], `page errors: ${errors.join(" | ")}`);
  } finally {
    await browser.close();
  }
}

(async () => {
  await run(true);
  await run(false);
  console.log("PASS: viewer sees 새 과업 and new checklist item disabled; writer sees them enabled.");
})().catch((error) => { console.error(error); process.exitCode = 1; });
