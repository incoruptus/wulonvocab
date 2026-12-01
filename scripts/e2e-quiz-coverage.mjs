/** 公共覆盖缺口、批量补题与失败隔离验收：node scripts/e2e-quiz-coverage.mjs */
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const BASE = process.env.WV_BASE ?? "http://localhost:3000";
const OFFICIAL_HOST = "gist.githubusercontent.com";
const results = [];
const record = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "✔" : "✘"} ${name}${detail ? `  ${detail}` : ""}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function loadPlaywright() {
  try { return await import("playwright"); } catch { /* 使用本机 npx 缓存 */ }
  const cache = join(process.env.LOCALAPPDATA ?? "", "npm-cache", "_npx");
  for (const dir of readdirSync(cache)) {
    const file = join(dir, "node_modules", "playwright", "index.mjs");
    if (existsSync(file)) return import(pathToFileURL(file).href);
  }
  throw new Error("未找到 playwright");
}

const emptyBank = {
  format: "wulonvocab-public-quiz-bank",
  schemaVersion: 2,
  releaseId: "release-e2e-empty",
  updatedAt: "2026-11-26T00:00:00.000Z",
  withdrawals: [],
  questions: [],
};

const main = async () => {
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const shotDir = join(process.cwd(), "test-fixtures", "quiz-coverage");
  mkdirSync(shotDir, { recursive: true });
  page.setDefaultTimeout(20000);
  const officialRoute = (url) => new URL(url).hostname === OFFICIAL_HOST && url.includes("/incoruptus/");
  await page.route((url) => officialRoute(url.href), async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(emptyBank) });
  });

  try {
    await page.goto(`${BASE}/books`, { waitUntil: "networkidle" });
    await sleep(800);
    await page.getByRole("button", { name: "创建示例（10 词）" }).first().click();
    await page.waitForURL(/\/book\/?\?id=/);
    const bookId = new URL(page.url()).searchParams.get("id");
    await sleep(800);

    await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
    record("设置页提供题库主入口", await page.getByRole("link", { name: /题库/ }).first().isVisible());
    await page.goto(`${BASE}/settings/quiz?book=${encodeURIComponent(bookId)}`, { waitUntil: "networkidle" });
    await page.getByTestId("quiz-coverage").waitFor();
    await page.getByText("公共缺失", { exact: true }).first().waitFor();
    await page.getByText("批量补题（10 词）", { exact: true }).waitFor();
    record("顶栏不再保留题库一级入口", await page.locator("header").getByRole("link", { name: "题库", exact: true }).count() === 0);
    record("空 v2 公共源按四子型识别 40 个缺口", (await page.getByText("公共缺失", { exact: true }).count()) >= 1
      && (await page.getByTestId("coverage-word").count()) === 10);
    record("覆盖单词合并为共享紧凑列表", await page.locator('[data-coverage-list] [data-testid="coverage-word"]').count() === 10);
    record("缺题按词去重为 10 个批量补题任务", await page.getByRole("button", { name: "批量补题（10 词）", exact: true }).isEnabled());
    await page.getByTestId("coverage-word").first().getByRole("checkbox").check();
    record("覆盖列表支持逐词多选与选中批量补题", await page.getByRole("button", { name: "补选中词（1）", exact: true }).isVisible());
    record("覆盖列表不使用原生复选框", await page.locator('input[type="checkbox"]').count() === 0);
    await page.getByRole("button", { name: "清空选择", exact: true }).click();
    const sourceToggle = page.getByRole("button", { name: /管理公共题库来源/ });
    await sourceToggle.click();
    record("公共来源管理使用受控 lucide 展开图标", await sourceToggle.locator("svg").count() === 1 && await page.locator("summary").count() === 0);
    await sourceToggle.click();
    await page.screenshot({ path: join(shotDir, "coverage-desktop.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    await sleep(300);
    await page.screenshot({ path: join(shotDir, "coverage-mobile-list.png") });
    await page.getByRole("button", { name: /展开 abandon 的覆盖详情/ }).click();
    record("移动端覆盖行可展开四个子型", await page.getByRole("button", { name: "补题", exact: true }).first().isVisible());
    await page.getByRole("button", { name: /收起 abandon 的覆盖详情/ }).click();
    await page.setViewportSize({ width: 1280, height: 900 });

    await page.getByRole("combobox", { name: "选择题子型" }).click();
    await page.getByRole("option", { name: "看词选中文释义", exact: true }).click();
    await page.getByRole("button", { name: "批量补题（10 词）", exact: true }).click();
    await page.getByRole("heading", { name: "选择题子型", exact: true }).waitFor();
    record("批量补题进入 AI Tab 并保留手动选词", await page.getByRole("radio", { name: "手动选择 10", exact: true }).isChecked());
    const checkedKinds = await page.locator('[role="checkbox"][aria-checked="true"]').count();
    record("批量补题只携带筛选出的选择题子型", checkedKinds === 11, `checked=${checkedKinds}`);

    await page.unroute((url) => officialRoute(url.href));
    await page.route((url) => officialRoute(url.href), (route) => route.abort("failed"));
    await page.goto(`${BASE}/settings/quiz?book=${encodeURIComponent(bookId)}`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "批量补题（10 词）", exact: true }).waitFor();
    await page.getByRole("button", { name: "刷新覆盖", exact: true }).click();
    await page.getByText(/仍.*缓存|上次.*缓存|读取失败/).first().waitFor();
    record("公共刷新失败时保留可用缓存结果", await page.getByRole("button", { name: "批量补题（10 词）", exact: true }).isEnabled());
    await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("wulonvocab-public-quiz-cache-v1");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction("kv", "readwrite");
        const request = tx.objectStore("kv").clear();
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });
      db.close();
    });
    await page.getByRole("button", { name: "刷新覆盖", exact: true }).click();
    await page.getByText(/此时不会把读取失败当成公共缺题/).waitFor();
    const bulkCount = await page.getByRole("button", { name: "批量补题（10 词）", exact: true }).count();
    const rowCount = await page.getByRole("button", { name: "补题", exact: true }).count();
    record("无缓存且公共读取失败时不产生批量补题结论", bulkCount === 0 && rowCount === 0, `bulk=${bulkCount} row=${rowCount}`);

    await page.setViewportSize({ width: 390, height: 844 });
    await sleep(300);
    record("390px 覆盖缺口页无横向溢出", !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
    await page.screenshot({ path: join(shotDir, "coverage-mobile.png") });
  } finally {
    await browser.close();
  }
  const failed = results.filter((result) => !result.pass);
  console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`);
  process.exitCode = failed.length ? 1 : 0;
};

main().catch((error) => { console.error("E2E 失败：", error); process.exitCode = 1; });
