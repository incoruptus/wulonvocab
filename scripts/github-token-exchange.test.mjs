import { describe, expect, it, vi } from "vitest";
import { createTokenExchangeHandler } from "../services/github-token-exchange/worker.mjs";

const ENV = {
  GITHUB_APP_CLIENT_ID: "client-test",
  GITHUB_APP_CLIENT_SECRET: "secret-test",
  GITHUB_REPOSITORY_ID: "12345",
  ALLOWED_ORIGINS: "http://localhost:3000,http://127.0.0.1:3000",
  ALLOWED_REDIRECT_URIS: "http://localhost:3000/settings/identity",
};
const ORIGIN = "http://localhost:3000";

function request(path, body, { method = "POST", origin = ORIGIN } = {}) {
  return new Request(`http://127.0.0.1:8787${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const exchangeBody = {
  client_id: "client-test",
  code: "code-test",
  redirect_uri: "http://localhost:3000/settings/identity",
  code_verifier: "v".repeat(43),
  repository_id: "12345",
};

describe("GitHub 令牌交换服务", () => {
  it("健康检查不依赖密钥配置", async () => {
    const handler = createTokenExchangeHandler({ env: {} });
    const response = await handler(request("/health", undefined, { method: "GET" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("拒绝未允许来源，OPTIONS 只返回允许来源的 CORS", async () => {
    const fetchImpl = vi.fn();
    const handler = createTokenExchangeHandler({ env: ENV, fetchImpl });
    const denied = await handler(request("/exchange", exchangeBody, { origin: "https://evil.example" }));
    expect(denied.status).toBe(403);
    expect(denied.headers.get("access-control-allow-origin")).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();

    const preflight = await handler(request("/exchange", undefined, { method: "OPTIONS" }));
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe(ORIGIN);
  });

  it("交换授权码时附加密钥与 PKCE，并限制到配置仓库", async () => {
    let profileRequested = false;
    const fetchImpl = vi.fn(async () => {
      if (profileRequested) {
        return new Response(JSON.stringify({ id: 42, login: "example-user", name: "Example", avatar_url: "https://avatars.githubusercontent.com/u/42?v=4" }), { status: 200 });
      }
      profileRequested = true;
      return new Response(JSON.stringify({
        access_token: "ghu_test",
        refresh_token: "ghr_test",
        token_type: "bearer",
        expires_in: 28800,
        refresh_token_expires_in: 15897600,
        scope: "",
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    const handler = createTokenExchangeHandler({ env: ENV, fetchImpl });
    const response = await handler(request("/exchange", exchangeBody));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      access_token: "ghu_test",
      refresh_token: "ghr_test",
      expires_in: 28800,
      profile: { id: 42, login: "example-user" },
    });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://github.com/login/oauth/access_token");
    const params = new URLSearchParams(init.body);
    expect(params.get("client_secret")).toBe("secret-test");
    expect(params.get("code_verifier")).toBe("v".repeat(43));
    expect(params.get("repository_id")).toBe("12345");
  });

  it("刷新令牌使用 refresh_token grant，并返回轮换后的令牌", async () => {
    let profileRequested = false;
    const fetchImpl = vi.fn(async () => {
      if (profileRequested) {
        return new Response(JSON.stringify({ id: 42, login: "renamed-user" }), { status: 200 });
      }
      profileRequested = true;
      return new Response(JSON.stringify({
        access_token: "ghu_new", refresh_token: "ghr_new", token_type: "bearer", expires_in: 28800,
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    const handler = createTokenExchangeHandler({ env: ENV, fetchImpl });
    const response = await handler(request("/refresh", { client_id: "client-test", refresh_token: "ghr_old" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ access_token: "ghu_new", refresh_token: "ghr_new", profile: { id: 42, login: "renamed-user" } });
    const params = new URLSearchParams(fetchImpl.mock.calls[0][1].body);
    expect(params.get("grant_type")).toBe("refresh_token");
    expect(params.get("refresh_token")).toBe("ghr_old");
  });

  it("Client ID、回调地址或仓库不匹配时不请求 GitHub", async () => {
    const fetchImpl = vi.fn();
    const handler = createTokenExchangeHandler({ env: ENV, fetchImpl });
    const cases = [
      { ...exchangeBody, client_id: "other" },
      { ...exchangeBody, redirect_uri: "https://evil.example/callback" },
      { ...exchangeBody, repository_id: "99999" },
      { ...exchangeBody, code_verifier: "short" },
    ];
    for (const body of cases) {
      const response = await handler(request("/exchange", body));
      expect(response.status).toBeGreaterThanOrEqual(400);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("GitHub 错误只返回净化信息，不泄漏密钥或请求体", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      error: "bad_verification_code", error_description: "secret-test code-test",
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    const handler = createTokenExchangeHandler({ env: ENV, fetchImpl });
    const response = await handler(request("/exchange", exchangeBody));
    const text = await response.text();
    expect(response.status).toBe(400);
    expect(text).toContain("重新连接 GitHub");
    expect(text).not.toContain("secret-test");
    expect(text).not.toContain("code-test");
  });

  it("缺少服务端配置时返回 500，且不调用 GitHub", async () => {
    const fetchImpl = vi.fn();
    const handler = createTokenExchangeHandler({ env: {}, fetchImpl });
    const response = await handler(request("/exchange", exchangeBody));
    expect(response.status).toBe(500);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
