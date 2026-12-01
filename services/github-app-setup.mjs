#!/usr/bin/env node
/**
 * 本地 GitHub App manifest 注册助手。
 * 1. 在 Edge 登录独立测试 GitHub 账号。
 * 2. 打开 http://localhost:8788/ 并点击创建。
 * 3. GitHub 回调后自动换取 Client ID / Client Secret 并保存到仓库外的指定文件。
 *
 * 启动：
 *   WV_GITHUB_APP_CREDENTIALS_PATH="C:/path/outside/repo/github-app-test.json" node services/github-app-setup.mjs
 */

import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const manifestPath = resolve(here, "github-app-manifest.test.json");
const credentialsPath = process.env.WV_GITHUB_APP_CREDENTIALS_PATH
  ? resolve(process.env.WV_GITHUB_APP_CREDENTIALS_PATH)
  : null;
const port = Number(process.env.PORT ?? 8788);
const host = process.env.HOST ?? "127.0.0.1";
const proxy = process.env.HTTPS_PROXY || "http://127.0.0.1:7890";
const state = randomBytes(24).toString("base64url");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
manifest.redirect_url = `http://localhost:${port}/callback`;

if (!credentialsPath) {
  throw new Error("请设置 WV_GITHUB_APP_CREDENTIALS_PATH，把凭据保存到仓库外的文件");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

function page(title, body) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: light dark; font-family: system-ui, sans-serif; }
    body { max-width: 720px; margin: 10vh auto; padding: 0 24px; line-height: 1.7; }
    card, .card { display: block; border: 1px solid #8884; border-radius: 14px; padding: 24px; }
    button { font: inherit; padding: 10px 18px; border-radius: 9px; border: 1px solid #8886; cursor: pointer; }
    code { font-family: ui-monospace, monospace; overflow-wrap: anywhere; }
    .muted { opacity: .72; font-size: 14px; }
  </style>
</head>
<body>${body}</body>
</html>`;
}

function convertManifestCode(code) {
  const url = `https://api.github.com/app-manifests/${encodeURIComponent(code)}/conversions`;
  const config = [
    `url = "${url}"`,
    'request = "POST"',
    'header = "Accept: application/vnd.github+json"',
    'header = "User-Agent: WulonVocab-App-Setup"',
    'fail-with-body',
    'silent',
    'show-error',
  ].join("\n");
  const result = spawnSync("curl", ["--proxy", proxy, "--config", "-"], {
    input: config,
    encoding: "utf8",
    maxBuffer: 2 * 1024 * 1024,
    timeout: 30_000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || `GitHub 转换失败（${result.status}）`);
  return JSON.parse(result.stdout);
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? `${host}:${port}`}`);
    if (url.pathname === "/health") {
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      response.end(JSON.stringify({ ok: true, credentialsConfigured: false }));
      return;
    }
    if (url.pathname === "/" || url.pathname === "/manifest") {
      if (url.pathname === "/manifest") {
        response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        response.end(JSON.stringify(manifest, null, 2));
        return;
      }
      const body = `
        <main class="card">
          <h1>创建 WulonVocab GitHub App</h1>
          <p>请确认 Edge 当前登录的是主账号 <code>incoruptus</code>。</p>
          <p class="muted">应用不申请仓库权限，不订阅事件。创建后会把 Client ID 与 Client Secret 保存到仓库外的本地文件。</p>
          <form action="https://github.com/settings/apps/new?state=${encodeURIComponent(state)}" method="post">
            <input type="hidden" name="manifest" value="${escapeHtml(JSON.stringify(manifest))}">
            <button type="submit">前往 GitHub 创建测试 App</button>
          </form>
        </main>`;
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      response.end(page("创建 WulonVocab 测试 GitHub App", body));
      return;
    }
    if (url.pathname === "/callback") {
      const code = url.searchParams.get("code");
      const returnedState = url.searchParams.get("state");
      if (!code || returnedState !== state) {
        response.writeHead(400, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        response.end(page("创建失败", '<main class="card"><h1>回调校验失败</h1><p>缺少授权码或 state 不匹配，请回到首页重新开始。</p></main>'));
        return;
      }
      const app = convertManifestCode(code);
      if (!app.client_id || !app.client_secret || !app.id) {
        throw new Error("GitHub 返回的应用配置不完整");
      }
      const record = {
        savedAt: new Date().toISOString(),
        id: app.id,
        slug: app.slug,
        name: app.name,
        owner: app.owner?.login ?? null,
        clientId: app.client_id,
        clientSecret: app.client_secret,
        pem: app.pem,
        webhookSecret: app.webhook_secret ?? null,
        permissions: app.permissions ?? null,
        events: app.events ?? [],
      };
      mkdirSync(dirname(credentialsPath), { recursive: true });
      writeFileSync(credentialsPath, `${JSON.stringify(record, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
      const body = `
        <main class="card">
          <h1>GitHub App 已创建</h1>
          <p>应用：<code>${escapeHtml(app.name)}</code></p>
          <p>拥有者：<code>${escapeHtml(app.owner?.login ?? "未知")}</code></p>
          <p>Client ID：<code>${escapeHtml(app.client_id)}</code></p>
          <p>Client Secret 与私钥已保存到仓库外的本地文件，没有显示在页面上。</p>
          <p class="muted">可以关闭此页，然后继续配置本地令牌交换服务。</p>
        </main>`;
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      response.end(page("GitHub App 已创建", body));
      return;
    }
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not Found");
  } catch (error) {
    const message = error instanceof Error ? error.message : "未知错误";
    response.writeHead(500, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    response.end(page("创建失败", `<main class="card"><h1>创建失败</h1><p>${escapeHtml(message)}</p><p class="muted">请确认代理已开启，并回到首页重试。临时代码有效期为 1 小时。</p></main>`));
  }
});

server.listen(port, host, () => {
  console.log(`GitHub App setup: http://${host}:${port}/`);
  console.log(`Credentials file: ${credentialsPath}`);
});
