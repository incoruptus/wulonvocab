/** GitHub 自动 Gist 本地接线验收：node scripts/e2e-github-sync.mjs */
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const BASE = process.env.WV_BASE ?? "http://localhost:3000";
const PAIR = "AAAA-BBBB-CCCC-DDDD-EEEE";
const results = [];
const record = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "✔" : "✘"} ${name}${detail ? `  ${detail}` : ""}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function loadPlaywright() {
  try { return await import("playwright"); } catch { /* 使用本机 npx 缓存 */ }
  const { existsSync, readdirSync } = await import("node:fs");
  const { pathToFileURL } = await import("node:url");
  const cache = join(process.env.LOCALAPPDATA ?? "", "npm-cache", "_npx");
  for (const dir of readdirSync(cache)) {
    const file = join(dir, "node_modules", "playwright", "index.mjs");
    if (existsSync(file)) return import(pathToFileURL(file).href);
  }
  throw new Error("未找到 playwright");
}

function pairId(code) {
  let h = 0x811c9dc5;
  for (let i = 0; i < code.length; i += 1) {
    h ^= code.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `pair-${h.toString(16).padStart(8, "0")}`;
}

function quickHash(value) {
  const seeds = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b];
  return seeds.map((seed) => {
    let h = seed >>> 0;
    for (let i = 0; i < value.length; i += 1) {
      h ^= value.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  }).join("");
}

function envelopeText() {
  const payload = {
    mode: "snapshot", since: null, deviceId: "remote-device", books: [], tombstones: [],
    stats: { books: 1, entries: 2 },
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64");
  return JSON.stringify({
    format: "wulonvocab-sync", version: 1, kind: "snapshot", packId: "pack-test",
    deviceId: "remote-device", hlc: "0-remote", baseCursor: null, pairId: pairId(PAIR),
    createdAt: 1, crypto: { alg: "none" }, payload: encoded, checksum: quickHash(encoded),
  });
}

async function idbPut(page, dbName, storeName, key, value) {
  await page.evaluate(({ dbName, storeName, key, value }) => new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }), { dbName, storeName, key, value });
}

async function idbGet(page, dbName, storeName, key) {
  return page.evaluate(({ dbName, storeName, key }) => new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(storeName, "readonly");
      const get = tx.objectStore(storeName).get(key);
      get.onsuccess = () => { db.close(); resolve(get.result ?? null); };
      get.onerror = () => reject(get.error);
    };
  }), { dbName, storeName, key });
}

async function seed(page, { gistId = "g_old", enabled = false } = {}) {
  const meta = {
    schema: 1,
    device: { id: "local-device", name: "测试机", createdAt: 1 },
    cursors: {},
    base: { settings: "base", books: {}, lookupSources: {}, dictionaries: {}, exportPresets: {} },
    baseGistId: gistId,
    lastSyncAt: 1,
    tombstones: [],
    gist: { enabled, token: "ghp_legacy", tokenSource: "manual", gistId, pairCode: PAIR, lastPushHash: "old" },
  };
  await idbPut(page, "wulonvocab-sync-v1", "kv", "meta", meta);
  await idbPut(page, "wulonvocab-github-auth-v1", "kv", "current", {
    tokens: { accessToken: "ghu_test", tokenType: "bearer" },
    githubId: "4242", login: "example-user", savedAt: 1,
  });
}

async function main() {
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  mkdirSync(join(process.cwd(), "test-fixtures", "github-sync"), { recursive: true });
  let gistText = envelopeText();
  let list = [{ id: "g_old", description: "WulonVocab 跨端同步（密文）", updated_at: "2026-11-01T00:00:00Z", files: { "wulonvocab-sync.json": {} } }];
  let writes = 0;
  await page.route("https://api.github.com/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname === "/gists") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(list) });
      return;
    }
    if (request.method() === "GET" && url.pathname === "/gists/g_old") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "g_old", updated_at: "2026-11-01T00:00:00Z", files: { "wulonvocab-sync.json": { content: gistText } } }) });
      return;
    }
    if (request.method() === "PATCH" && url.pathname === "/gists/g_old") {
      writes += 1;
      const body = JSON.parse(request.postData() ?? "{}");
      gistText = body.files["wulonvocab-sync.json"].content;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "g_old", updated_at: "2026-11-02T00:00:00Z" }) });
      return;
    }
    await route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ message: "not found" }) });
  });

  try {
    await page.goto(`${BASE}/settings/sync`, { waitUntil: "networkidle" });
    await seed(page);
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("button", { name: /配对码 \/ Token \/ 仓库/ }).click();
    record("本机 GitHub 授权提供自动 Gist 入口", await page.getByRole("button", { name: "使用 GitHub 登录授权", exact: true }).isVisible());

    await page.getByRole("button", { name: "使用 GitHub 登录授权", exact: true }).click();
    await page.getByRole("heading", { name: "继续使用当前同步 Gist", exact: true }).waitFor();
    record("迁移确认前只读展示旧目标与统计", await page.getByText(/1 本词库 · 2 个词条/).isVisible() && writes === 0);
    await page.getByRole("button", { name: "确认切换", exact: true }).click();
    await page.getByText("已切换到 GitHub 登录授权，可立即同步或等待自动同步", { exact: true }).waitFor();
    const switched = await idbGet(page, "wulonvocab-sync-v1", "kv", "meta");
    record("切换保存 GitHub 来源并清空旧 base", switched?.gist?.tokenSource === "github-app" && switched?.gist?.gistId === "g_old" && switched?.base === null && switched?.baseGistId === null);
    record("切换保留手工 Token 回退配置", switched?.gistFallback?.config?.token === "ghp_legacy" && switched?.gistFallback?.config?.gistId === "g_old");
    record("GitHub 用户令牌不写入同步元数据", !JSON.stringify(switched).includes("ghu_test"));

    await page.getByRole("button", { name: "立即同步", exact: true }).click();
    await page.getByText(/同步完成|已经是最新/).last().waitFor();
    record("GitHub 授权可驱动同步推送与写回校验", writes > 0);

    await page.getByRole("button", { name: "恢复手工 Token 配置", exact: true }).click();
    await page.getByText("已恢复切换前的手工 Token 与中转站配置", { exact: true }).waitFor();
    const rolledBack = await idbGet(page, "wulonvocab-sync-v1", "kv", "meta");
    record("可恢复原 Token、中转站与 base", rolledBack?.gist?.tokenSource === "manual" && rolledBack?.gist?.token === "ghp_legacy" && rolledBack?.base?.settings === "base");

    await seed(page, { gistId: null, enabled: false });
    list = [];
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("button", { name: /配对码 \/ Token \/ 仓库/ }).click();
    await page.getByRole("button", { name: "使用 GitHub 登录授权", exact: true }).click();
    await page.getByRole("heading", { name: "创建新的同步 Gist", exact: true }).waitFor();
    const writesBeforeCreate = writes;
    record("没有候选时自动创建默认关闭", await page.getByRole("button", { name: "确认切换", exact: true }).isDisabled());
    await page.getByRole("switch", { name: "允许自动创建同步 Gist", exact: true }).click();
    record("显式打开开关后才允许创建", await page.getByRole("button", { name: "确认切换", exact: true }).isEnabled() && writes === writesBeforeCreate);
    await page.getByRole("button", { name: "取消", exact: true }).click();

    await page.setViewportSize({ width: 390, height: 844 });
    await sleep(300);
    record("390px 同步配置无横向溢出", !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
    await page.screenshot({ path: join(process.cwd(), "test-fixtures", "github-sync", "sync-mobile.png") });
  } finally {
    await browser.close();
  }
  const passed = results.filter((item) => item.pass).length;
  console.log(`\nGitHub Sync E2E：${passed} / ${results.length}`);
  if (passed !== results.length) process.exitCode = 1;
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
