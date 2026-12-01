/** 完整备份往返验收：隔离浏览器上下文，不读取或修改真实账户数据。 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import JSZip from "jszip";

const BASE = process.env.WV_BASE ?? "http://localhost:3000";
const results = [];
const record = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "✔" : "✘"} ${name}${detail ? `  ${detail}` : ""}`);
};
async function loadPlaywright() {
  try { return await import("playwright"); } catch { /* 使用本机 npx 缓存 */ }
  const cache = join(process.env.LOCALAPPDATA ?? "", "npm-cache", "_npx");
  for (const dir of readdirSync(cache)) {
    const file = join(dir, "node_modules", "playwright", "index.mjs");
    if (existsSync(file)) return import(pathToFileURL(file).href);
  }
  throw new Error("未找到 playwright");
}
async function idbPut(page, dbName, storeName, key, value) {
  await page.evaluate(({ dbName, storeName, key, value }) => new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(storeName)) request.result.createObjectStore(storeName); };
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
async function idbKeys(page, dbName, storeName) {
  return page.evaluate(({ dbName, storeName }) => new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(storeName, "readonly");
      const keys = tx.objectStore(storeName).getAllKeys();
      keys.onsuccess = () => { db.close(); resolve(keys.result); };
      keys.onerror = () => reject(keys.error);
    };
  }), { dbName, storeName });
}

async function main() {
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const shotDir = join(process.cwd(), "test-fixtures", "backup");
  mkdirSync(shotDir, { recursive: true });
  try {
    await page.goto(`${BASE}/books`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "创建示例（10 词）" }).first().click();
    await page.waitForURL(/\/book\/?\?id=/);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(700); // 等示例词库的防抖持久化完成，再写隔离夹具
    const bookId = new URL(page.url()).searchParams.get("id");
    const mainRaw = await idbGet(page, "keyval-store", "keyval", "wulonvocab-v1");
    const main = JSON.parse(mainRaw);
    main.state.dictionaries.push({ id: "dict-backup", name: "备份词典", source: "e2e", count: 1, importedAt: 1 });
    main.state.settings.goalTier = "challenge";
    await idbPut(page, "keyval-store", "keyval", "wulonvocab-v1", JSON.stringify(main));
    await idbPut(page, "wulonvocab-dicts", "dicts", "dict-backup", {
      meta: main.state.dictionaries[0], rows: [{ w: "retain", entry: { note: "词典正文必须保留" } }],
    });
    await idbPut(page, "wulonvocab-review-log-v1", "kv", "review:event-backup", {
      id: "event-backup", kind: "review", at: 100, bookId, entryId: "entry-backup", rating: 3, elapsedMs: 1200, dayKey: "2026-11-27", interaction: "flip",
    });
    await idbPut(page, "wulonvocab-view-prefs", "kv", bookId, { prefs: {
      sort: "due", dir: "desc", group: "none", tagMode: "first", contextKey: "", status: "learning", leechFilter: "all", starOnly: true, tag: "keep", collapsed: ["group-1"], showEmptyGroups: true,
    }, savedViews: [] });
    await idbPut(page, "wulonvocab-agent-v1", "kv", `chat:${bookId}`, {
      items: [{ kind: "user", text: "备份会话必须保留" }, { kind: "assistant", text: "已记录" }], messages: [{ role: "user", content: "备份会话必须保留" }], at: 100,
    });
    await idbPut(page, "wulonvocab-quiz-reports-v1", "kv", "question-backup", {
      id: "report-backup", questionKey: "question-backup", word: "retain", kind: "word2def", reason: "选项需要纠错", at: 100,
    });
    await idbPut(page, "wulonvocab-ai-quiz-v1", "kv", "candidate:candidate-backup", {
      key: "candidate-backup", question: { marker: "候选必须保留" }, target: { word: "retain", pos: "v." }, promptVersion: "test", model: "test-model", createdAt: 1, updatedAt: 2,
    });
    await idbPut(page, "wulonvocab-ai-quiz-v1", "kv", "task:task-backup", {
      id: "task-backup", name: "备份任务", status: "paused", mode: "missing", items: [], model: "test-model", sourceId: "ai", createdAt: 1, updatedAt: 2,
    });
    await idbPut(page, "wulonvocab-ai-quiz-v1", "kv", "usage:usage-backup", {
      id: "usage-backup", startedAt: 1, status: "success", entry: "batch", model: "test-model", inputTokens: 10, outputTokens: 20,
    });
    await idbPut(page, "wulonvocab-ai-quiz-v1", "kv", "settings:budget", { hourlyLimit: 17 });
    await idbPut(page, "wulonvocab-sync-v1", "kv", "meta", {
      schema: 1, device: { id: "old-device", name: "旧设备", createdAt: 1 }, cursors: { pair: { pushed: "cursor", pulled: null } },
      base: { settings: "old-base", books: {}, lookupSources: {}, dictionaries: {}, exportPresets: {} }, baseGistId: "gist-backup", lastSyncAt: 10,
      tombstones: [{ kind: "book", id: "deleted-book", deletedAt: 20, deviceId: "old-device" }],
      gist: { enabled: false, token: "ghp_secret", tokenSource: "manual", gistId: "gist-backup", pairCode: "BACKUP-PAIR-CODE" },
      gistFallback: { config: { enabled: false, token: "ghp_fallback_secret", gistId: "fallback-gist", pairCode: "FALLBACK-PAIR" }, base: null },
    });
    await idbPut(page, "wulonvocab-credentials-v1", "kv", "ai", { apiKey: "api-secret", headers: "header-secret" });
    await idbPut(page, "wulonvocab-github-auth-v1", "kv", "current", {
      tokens: { accessToken: "ghu_secret", refreshToken: "ghr_secret", tokenType: "bearer" }, githubId: "42", login: "backup-user", savedAt: 1,
    });
    await page.reload({ waitUntil: "networkidle" });
    await page.goto(`${BASE}/settings/data`, { waitUntil: "networkidle" });
    record("完整备份入口与覆盖说明可见", await page.getByRole("button", { name: "导出完整备份" }).isVisible());

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "导出完整备份" }).click();
    const download = await downloadPromise;
    const backupPath = join(shotDir, "roundtrip.wvbackup");
    await download.saveAs(backupPath);
    const zip = await JSZip.loadAsync(readFileSync(backupPath));
    const manifest = JSON.parse(await zip.file("manifest.json").async("string"));
    const archiveText = Object.values(zip.files).filter((file) => !file.dir).map((file) => file.name).join("\n") + "\n" + (await Promise.all(Object.values(zip.files).filter((file) => !file.dir).map((file) => file.async("string")))).join("\n");
    record("导出为带清单与校验和的完整备份", manifest.format === "wulonvocab-full-backup" && manifest.files.length >= 4);
    record("备份计数覆盖每类账户数据", manifest.counts.books === 1 && manifest.counts.reviewEvents === 1 && manifest.counts.agentChats === 1 && manifest.counts.aiCandidates === 1 && manifest.counts.dictionaries === 1, JSON.stringify(manifest.counts));
    record("凭据与 GitHub 令牌不进入备份", !/api-secret|header-secret|ghu_secret|ghr_secret|ghp_secret|ghp_fallback_secret/.test(archiveText));
    record("同步配对码保留在完整备份", archiveText.includes("BACKUP-PAIR-CODE"));
    writeFileSync(join(shotDir, "legacy.json"), await zip.file("account.json").async("string"));

    await page.getByRole("button", { name: "清空所有数据" }).click();
    const clearNavigation = page.waitForNavigation({ waitUntil: "networkidle" });
    await page.getByRole("button", { name: "确认清空" }).click();
    await clearNavigation;
    record("清空所有数据覆盖独立本机库", (await idbKeys(page, "wulonvocab-agent-v1", "kv")).length === 0 && (await idbKeys(page, "wulonvocab-dicts", "dicts")).length === 0);

    await page.locator('input[type="file"]').setInputFiles(backupPath);
    await page.getByText(/备份恢复完成：1 个词库/).waitFor();
    const beforeReloadView = await idbGet(page, "wulonvocab-view-prefs", "kv", bookId);
    const beforeReloadAgent = await idbGet(page, "wulonvocab-agent-v1", "kv", `chat:${bookId}`);
    record("恢复提交后本机数据已写入", beforeReloadView?.prefs?.tag === "keep" && beforeReloadAgent?.items?.[0]?.text === "备份会话必须保留", JSON.stringify({ view: beforeReloadView, agent: beforeReloadAgent }));
    await page.reload({ waitUntil: "networkidle" });
    const restoredMain = JSON.parse(await idbGet(page, "keyval-store", "keyval", "wulonvocab-v1"));
    record("主账户与学习设置恢复", restoredMain.state.books.length === 1 && restoredMain.state.settings.goalTier === "challenge" && restoredMain.state.dictionaries[0]?.id === "dict-backup", JSON.stringify({ books: restoredMain.state.books.length, goal: restoredMain.state.settings.goalTier, dictionaries: restoredMain.state.dictionaries }));
    record("复习日志恢复", (await idbGet(page, "wulonvocab-review-log-v1", "kv", "review:event-backup"))?.rating === 3);
    record("临时视图偏好恢复", (await idbGet(page, "wulonvocab-view-prefs", "kv", bookId))?.prefs?.tag === "keep", JSON.stringify(await idbKeys(page, "wulonvocab-view-prefs", "kv")));
    record("AI 管家会话恢复", (await idbGet(page, "wulonvocab-agent-v1", "kv", `chat:${bookId}`))?.items?.[0]?.text === "备份会话必须保留");
    record("题目纠错报告恢复", (await idbGet(page, "wulonvocab-quiz-reports-v1", "kv", "question-backup"))?.reason === "选项需要纠错");
    record("AI 候选、任务、用量与预算恢复", Boolean(await idbGet(page, "wulonvocab-ai-quiz-v1", "kv", "candidate:candidate-backup")) && Boolean(await idbGet(page, "wulonvocab-ai-quiz-v1", "kv", "task:task-backup")) && Boolean(await idbGet(page, "wulonvocab-ai-quiz-v1", "kv", "usage:usage-backup")) && (await idbGet(page, "wulonvocab-ai-quiz-v1", "kv", "settings:budget"))?.hourlyLimit === 17);
    record("本地词典正文恢复", (await idbGet(page, "wulonvocab-dicts", "dicts", "dict-backup"))?.rows[0].entry.note === "词典正文必须保留");
    const restoredMeta = await idbGet(page, "wulonvocab-sync-v1", "kv", "meta");
    record("墓碑与配对目标恢复，设备基线重建", restoredMeta.tombstones[0]?.id === "deleted-book" && restoredMeta.gist.gistId === "gist-backup" && restoredMeta.gist.pairCode === "BACKUP-PAIR-CODE" && restoredMeta.base === null && restoredMeta.device.id !== "old-device");
    record("恢复不重新引入令牌或凭据", restoredMeta.gist.token === "" && restoredMeta.gistFallback.config.token === "" && (await idbKeys(page, "wulonvocab-credentials-v1", "kv")).length === 0 && (await idbKeys(page, "wulonvocab-github-auth-v1", "kv")).length === 0);

    const tampered = new JSZip();
    tampered.file("manifest.json", await zip.file("manifest.json").async("string"));
    tampered.file("account.json", await zip.file("account.json").async("string"));
    tampered.file("local.json", "{}");
    tampered.file("sync.json", await zip.file("sync.json").async("string"));
    const tamperedPath = join(shotDir, "tampered.wvbackup");
    writeFileSync(tamperedPath, await tampered.generateAsync({ type: "nodebuffer" }));
    await page.locator('input[type="file"]').setInputFiles(tamperedPath);
    await page.getByText(/恢复失败：local.json 校验失败/).waitFor();
    record("篡改备份在写入前拒绝", (await idbGet(page, "wulonvocab-agent-v1", "kv", `chat:${bookId}`))?.items?.[0]?.text === "备份会话必须保留");

    await page.locator('input[type="file"]').setInputFiles(join(shotDir, "legacy.json"));
    await page.getByText(/备份恢复完成：1 个词库/).waitFor();
    record("旧版 JSON 主账户备份仍可恢复", true);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/settings/data`, { waitUntil: "networkidle" });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    record("390px 备份页无横向溢出", !overflow);
    await page.screenshot({ path: join(shotDir, "settings-data-390.png"), fullPage: true });
    record("浏览器无未捕获异常", errors.length === 0, errors.join(" | "));
  } finally {
    await browser.close();
  }
  const failed = results.filter((result) => !result.pass);
  console.log(`\n${results.length - failed.length}/${results.length} 项通过`);
  if (failed.length) process.exitCode = 1;
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
