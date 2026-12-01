/** 真实公共 Gist 读取验收：WV_PUBLIC_BANK_URL=https://... node scripts/e2e-public-bank.mjs */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const BASE = process.env.WV_BASE ?? "http://localhost:3000";
const PUBLIC_URL = process.env.WV_PUBLIC_BANK_URL?.trim();
if (!PUBLIC_URL) throw new Error("请通过 WV_PUBLIC_BANK_URL 提供公共题库 Raw 地址");
const results = [];
const record = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "✔" : "✘"} ${name}${detail ? `  ${detail}` : ""}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function loadPlaywright() {
  try { return await import("playwright"); } catch {}
  const cache = join(process.env.LOCALAPPDATA ?? "", "npm-cache", "_npx");
  for (const dir of readdirSync(cache)) {
    const file = join(dir, "node_modules", "playwright", "index.mjs");
    if (existsSync(file)) return import(pathToFileURL(file).href);
  }
  throw new Error("未找到 playwright");
}

function proxyConfig(value) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return {
      server: `${url.protocol}//${url.hostname}${url.port ? `:${url.port}` : ""}`,
      ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
      ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
      bypass: "localhost,127.0.0.1",
    };
  } catch {
    return undefined;
  }
}

const main = async () => {
  const normalizedUrl = new URL(PUBLIC_URL);
  const parts = normalizedUrl.pathname.split("/").filter(Boolean);
  if (normalizedUrl.hostname === "gist.githubusercontent.com" && parts[2] === "raw" && parts.length === 5) {
    parts.splice(3, 1);
    normalizedUrl.pathname = `/${parts.join("/")}`;
  }
  const bankResponse = await fetch(normalizedUrl);
  record("Node 可读取规范化后的地址", bankResponse.ok, `HTTP ${bankResponse.status}`);
  if (!bankResponse.ok) throw new Error("公共题库地址不可读取，请使用最新 Raw 地址");
  const bank = await bankResponse.json();
  const word2Def = bank.questions?.find((question) => question.kind === "word2def" && question.status === "approved");
  record("公共文件含已审核 word2def", Boolean(word2Def));

  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: true, ...(proxyConfig(process.env.WV_PROXY) ? { proxy: proxyConfig(process.env.WV_PROXY) } : {}) });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const gistResponses = [];
  const browserErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") browserErrors.push(message.text());
  });
  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("requestfailed", (request) => {
    if (request.url().includes("gist.githubusercontent.com")) browserErrors.push(`${request.failure()?.errorText}: ${request.url()}`);
  });
  page.on("response", (response) => {
    if (response.url().includes("gist.githubusercontent.com")) gistResponses.push({ url: response.url(), status: response.status() });
  });
  try {
    await page.goto(`${BASE}/books`, { waitUntil: "networkidle" });
    await sleep(800);
    await page.getByRole("button", { name: "创建示例（10 词）" }).first().click();
    await page.waitForURL(/\/book\/?\?id=/);
    await page.getByRole("radio", { name: "题库", exact: true }).click();
    const officialButton = page.getByRole("button", { name: "一键启用官方题库", exact: true });
    if (await officialButton.isVisible()) {
      await officialButton.click();
    } else {
      await page.getByRole("button", { name: "刷新官方题库", exact: true }).click();
    }
    try {
      await page.getByText(/已更新|缓存可用/).first().waitFor({ timeout: 40000 });
    } catch (error) {
      console.log("当前页面文本：", await page.locator("body").innerText());
      console.log("Gist 响应：", gistResponses);
      console.log("浏览器错误：", browserErrors);
      throw error;
    }
    record("内置官方题库默认可用", await page.getByText("官方公共题库", { exact: true }).isVisible());
    const officialRaw = "https://gist.githubusercontent.com/incoruptus/2446bf2794a4c2ff5de271ec7feb9e67/raw/wulonvocab-public-bank.json";
    const bookUrl = page.url();
    await page.goto(`${BASE}/settings/quiz`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /管理公共题库来源/ }).click();
    record("官方按钮选择稳定 Raw 地址", await page.getByText(officialRaw, { exact: true }).isVisible());
    await page.goto(bookUrl, { waitUntil: "networkidle" });
    await page.getByRole("radio", { name: "题库", exact: true }).click();
    await page.getByRole("radio", { name: "公共题库", exact: true }).click();
    await page.getByRole("radio", { name: "复习参数", exact: true }).click();
    record("word2def 在四子型默认启用", await page.getByRole("switch", { name: "看词选英文释义", exact: true }).isChecked());
    await page.getByRole("radio", { name: "选择题", exact: true }).click();
    await page.getByRole("radio", { name: "词条编辑", exact: true }).click();
    await page.getByRole("button", { name: "筛选与视图", exact: true }).click();
    await page.getByRole("button", { name: "自由练习这批", exact: true }).click();
    await page.waitForURL(/\/study\/?\?id=/);
    await page.getByRole("button", { name: "自由练习这批", exact: true }).click();
    try {
      await page.getByText("选择对应的英文释义", { exact: true }).waitFor();
    } catch (error) {
      console.log("当前页面文本：", await page.locator("body").innerText());
      console.log("Gist 响应：", gistResponses);
      console.log("浏览器错误：", browserErrors);
      throw error;
    }
    record("自由练习实际出现 word2def", true);
    await page.locator(".wv-card button").filter({ has: page.locator("span", { hasText: /^A$/ }) }).first().click();
    await page.getByText("题目来源：公共题库", { exact: true }).waitFor();
    record("判定后确认题目来自公共题库", true);
    record("浏览器读取 Gist 返回 200", gistResponses.some((response) => response.status === 200), JSON.stringify(gistResponses));
  } finally {
    await browser.close();
  }
  const failed = results.filter((result) => !result.pass);
  console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`);
  process.exitCode = failed.length ? 1 : 0;
};
main().catch((error) => { console.error("E2E 失败：", error); process.exitCode = 1; });
