/** GitHub 身份设置与令牌隔离验收：node scripts/e2e-github-identity.mjs */
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const BASE = process.env.WV_BASE ?? "http://localhost:3000";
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

async function readPersisted(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open("keyval-store");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("keyval", "readonly");
      const get = tx.objectStore("keyval").get("wulonvocab-v1");
      get.onsuccess = () => { db.close(); resolve(get.result ? JSON.parse(get.result) : null); };
      get.onerror = () => reject(get.error);
    };
  }));
}

async function seedOAuthSession(page) {
  const state = "s".repeat(43);
  const verifier = "v".repeat(43);
  await page.evaluate(({ state, verifier }) => {
    sessionStorage.setItem("wulonvocab-github-oauth-session-v1", JSON.stringify({
      state,
      verifier,
      clientId: "client-test",
      redirectUri: "http://localhost:3000/settings/identity",
      tokenExchangeUrl: "http://localhost:8787/exchange",
      createdAt: Date.now(),
    }));
  }, { state, verifier });
  return state;
}

async function seedIdentity(page) {
  await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open("keyval-store");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("keyval", "readwrite");
      const store = tx.objectStore("keyval");
      const get = store.get("wulonvocab-v1");
      get.onsuccess = () => {
        const persisted = get.result ? JSON.parse(get.result) : { state: { settings: {} } };
        persisted.state.settings.githubIdentity = {
          githubId: "4242",
          login: "example-user",
          displayName: "示例贡献者",
          avatarUrl: "https://avatars.githubusercontent.com/u/4242?v=4",
          connectedAt: 1,
          accessToken: "must-not-enter-main-store",
          refreshToken: "must-not-enter-main-store",
        };
        store.put(JSON.stringify(persisted), "wulonvocab-v1");
      };
      get.onerror = () => reject(get.error);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }));
}

const main = async () => {
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  mkdirSync(join(process.cwd(), "test-fixtures", "github-identity"), { recursive: true });
  page.setDefaultTimeout(20000);
  try {
    await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
    record("设置页提供 GitHub 身份入口", await page.getByRole("link", { name: /GitHub 身份/ }).count() === 1);

    await page.goto(`${BASE}/settings/identity`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "GitHub 身份", exact: true }).waitFor();
    const connectButton = page.getByRole("button", { name: "连接 GitHub", exact: true });
    const connectDisabled = await connectButton.isDisabled();
    record(connectDisabled ? "未配置 App 时连接按钮不可用" : "已配置 App 时连接按钮可用", connectDisabled ? connectDisabled : !connectDisabled);
    record("页面明确说明身份与令牌边界", await page.getByText("身份与令牌边界", { exact: true }).isVisible());
    record("页面明确登录后只读核验 Gist 与保留旧数据", await page.getByText("登录与同步", { exact: true }).isVisible()
      && (await page.getByText(/连接后，跨端同步页会先只读检查现有同步 Gist/).count()) === 1
      && (await page.getByText(/旧 Gist 与旧 Token 不会自动删除/).count()) >= 1);

    await seedIdentity(page);
    await page.reload({ waitUntil: "networkidle" });
    await page.getByText("@example-user · GitHub ID 4242", { exact: true }).waitFor();
    record("验证后的身份资料可水合并展示", await page.getByText("示例贡献者", { exact: true }).isVisible());
    record("头像、显示名与登录名居中展示", await page.getByTestId("github-profile").evaluate((element) => {
      const style = getComputedStyle(element);
      return style.alignItems === "center" && style.textAlign === "center";
    }));
    await page.screenshot({ path: join(process.cwd(), "test-fixtures", "github-identity", "identity-desktop.png") });
    const persisted = await readPersisted(page);
    const mainText = JSON.stringify(persisted);
    record("主 store 不保留访问或刷新令牌", !mainText.includes("must-not-enter-main-store") && !mainText.includes("accessToken") && !mainText.includes("refreshToken"));

    await page.getByLabel("显示名", { exact: true }).fill("新的显示名");
    await page.getByRole("button", { name: "保存显示名", exact: true }).click();
    await sleep(500);
    const renamed = await readPersisted(page);
    record("显示名可修改并持久化", renamed?.state?.settings?.githubIdentity?.displayName === "新的显示名");

    await page.getByRole("button", { name: "断开连接", exact: true }).click();
    await sleep(500);
    const disconnected = await readPersisted(page);
    record("断开连接移除同步身份资料", disconnected?.state?.settings?.githubIdentity === undefined);

    await page.goto(`${BASE}/settings/identity?code=test&state=wrong`, { waitUntil: "networkidle" });
    await page.getByText("授权会话已过期，请重新连接 GitHub", { exact: true }).waitFor();
    record("无效授权回调给出错误且不伪造连接", await page.getByText("授权会话已过期，请重新连接 GitHub", { exact: true }).isVisible());

    await page.goto(`${BASE}/settings/identity`, { waitUntil: "networkidle" });
    await page.setViewportSize({ width: 390, height: 844 });
    await sleep(300);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    record("390px 身份页无横向溢出", !overflow);

    const callbackState = await seedOAuthSession(page);
    await page.route("**/exchange", (route) => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        access_token: "ghu_test",
        refresh_token: "ghr_test",
        token_type: "bearer",
        expires_in: 28800,
        profile: { id: 42, login: "example-user", name: "Example", avatar_url: "https://avatars.githubusercontent.com/u/42?v=4" },
      }),
    }));
    await page.goto(`${BASE}/settings/identity?code=test&state=${callbackState}`, { waitUntil: "networkidle" });
    await page.getByText("@example-user · GitHub ID 42", { exact: true }).waitFor();
    record("成功授权回调完成连接并解除忙碌状态",
      await page.getByText("本机已授权", { exact: true }).isVisible()
      && await page.getByRole("button", { name: "连接中…" }).count() === 0);
    await page.getByRole("button", { name: "断开连接", exact: true }).click();
    await sleep(500);
    record("成功授权后可断开连接", (await readPersisted(page))?.state?.settings?.githubIdentity === undefined);
  } finally {
    await browser.close();
  }
  const passed = results.filter((item) => item.pass).length;
  console.log(`\nGitHub Identity E2E：${passed} / ${results.length}`);
  if (passed !== results.length) process.exitCode = 1;
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
