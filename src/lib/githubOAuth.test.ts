import { describe, expect, it, vi } from "vitest";
import {
  buildGitHubAuthorizationUrl,
  completeGitHubAuthorization,
  createGitHubOAuthSession,
  githubPkceChallenge,
  githubTokenExchangeRequest,
  githubTokenRefreshRequest,
  normalizeGitHubOAuthConfig,
  normalizeGitHubTokenResponse,
  parseGitHubAuthorizationCallback,
  refreshGitHubAuthorization,
  type GitHubAuthRecord,
} from "./githubOAuth";

const now = 1_800_000_000_000;
const config = {
  clientId: "public-client-id",
  redirectUri: "https://wulonvocab.example/settings/identity",
  tokenExchangeUrl: "https://token.wulonvocab.example/exchange",
  repositoryId: "123456",
};

describe("GitHub OAuth 授权码 + PKCE", () => {
  it("S256 challenge 符合 RFC 7636 示例", async () => {
    expect(await githubPkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"))
      .toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("授权 URL 包含 state、S256、gist 与 offline_access，不包含 verifier 或 secret", async () => {
    const session = await createGitHubOAuthSession(config, now);
    const url = new URL(await buildGitHubAuthorizationUrl(session));
    expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(url.searchParams.get("client_id")).toBe(config.clientId);
    expect(url.searchParams.get("redirect_uri")).toBe(config.redirectUri);
    expect(url.searchParams.get("state")).toBe(session.state);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toHaveLength(43);
    expect(url.searchParams.get("scope")).toBe("gist offline_access");
    expect(url.toString()).not.toContain(session.verifier);
    expect(url.toString()).not.toContain("client_secret");
  });

  it("回调拒绝错误 state、授权错误与缺失授权码", () => {
    expect(parseGitHubAuthorizationCallback(`/settings/identity?code=abc&state=wrong`, "expected"))
      .toEqual({ ok: false, error: "授权状态不匹配，请重新连接 GitHub" });
    expect(parseGitHubAuthorizationCallback("/settings/identity?error=access_denied&state=expected", "expected").ok).toBe(false);
    expect(parseGitHubAuthorizationCallback("/settings/identity?state=expected", "expected").ok).toBe(false);
    expect(parseGitHubAuthorizationCallback("/settings/identity?code=abc&state=expected", "expected"))
      .toEqual({ ok: true, code: "abc" });
  });

  it("配置拒绝非 HTTPS 外部地址、带查询参数的回调与非法仓库 ID", () => {
    expect(normalizeGitHubOAuthConfig(config)).toEqual(config);
    expect(normalizeGitHubOAuthConfig({ ...config, redirectUri: "http://example.com/callback" })).toBeNull();
    expect(normalizeGitHubOAuthConfig({ ...config, redirectUri: `${config.redirectUri}?x=1` })).toBeNull();
    expect(normalizeGitHubOAuthConfig({ ...config, repositoryId: "repo-name" })).toBeNull();
    expect(normalizeGitHubOAuthConfig({ ...config, tokenExchangeUrl: "http://example.com/exchange" })).toBeNull();
  });

  it("交换请求只带公开字段、PKCE verifier 与限定仓库 ID", async () => {
    const session = await createGitHubOAuthSession(config, now);
    expect(githubTokenExchangeRequest(session, "auth-code", now)).toEqual({
      client_id: config.clientId,
      code: "auth-code",
      redirect_uri: config.redirectUri,
      code_verifier: session.verifier,
      repository_id: config.repositoryId,
    });
  });

  it("令牌响应规范化过期时间并拒绝错误响应", () => {
    expect(normalizeGitHubTokenResponse({
      access_token: "user-token",
      refresh_token: "refresh-token",
      token_type: "bearer",
      expires_in: 28_800,
      refresh_token_expires_in: 15_552_000,
      scope: "offline_access",
    }, now)).toEqual({
      accessToken: "user-token",
      refreshToken: "refresh-token",
      tokenType: "bearer",
      expiresAt: now + 28_800_000,
      refreshExpiresAt: now + 15_552_000_000,
      scope: "offline_access",
    });
    expect(() => normalizeGitHubTokenResponse({ error: "bad_verification_code", error_description: "PKCE failed" }, now)).toThrow("PKCE failed");
    expect(() => normalizeGitHubTokenResponse({ access_token: "token", token_type: "Basic" }, now)).toThrow("用户令牌");
  });

  it("完整授权只返回身份，令牌写入注入的本机凭据库", async () => {
    const session = await createGitHubOAuthSession(config, now);
    const savedRecords: GitHubAuthRecord[] = [];
    let requestBody: Record<string, unknown> | null = null;
    const identity = await completeGitHubAuthorization({
      session,
      code: "auth-code",
      now,
      transport: async (_url, request) => {
        requestBody = request as unknown as Record<string, unknown>;
        return { access_token: "user-token", token_type: "bearer", expires_in: 28_800 };
      },
      fetchImpl: async (_url, init) => {
        expect(init?.headers).toMatchObject({ Authorization: "Bearer user-token" });
        return new Response(JSON.stringify({ id: 42, login: "example-user", name: "Example", avatar_url: "https://avatars.githubusercontent.com/u/42?v=4" }), { status: 200 });
      },
      saveAuth: async (record) => { savedRecords.push(record); },
    });
    expect(identity).toMatchObject({ githubId: "42", login: "example-user", displayName: "Example" });
    expect(JSON.stringify(identity)).not.toContain("user-token");
    expect(requestBody).not.toHaveProperty("client_secret");
    expect(savedRecords[0]?.tokens.accessToken).toBe("user-token");
  });

  it("完整授权优先使用交换服务返回的资料，不再由浏览器直连 GitHub", async () => {
    const session = await createGitHubOAuthSession(config, now);
    const fetchImpl = vi.fn();
    const identity = await completeGitHubAuthorization({
      session,
      code: "auth-code",
      now,
      transport: async () => ({
        access_token: "user-token",
        token_type: "bearer",
        profile: { id: 42, login: "example-user", name: "Example", avatar_url: "https://avatars.githubusercontent.com/u/42?v=4" },
      }),
      fetchImpl,
      saveAuth: async () => {},
    });
    expect(identity).toMatchObject({ githubId: "42", login: "example-user", displayName: "Example" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("刷新请求只带公开 Client ID 与刷新令牌", () => {
    expect(githubTokenRefreshRequest("client-id", "ghr_test")).toEqual({ client_id: "client-id", refresh_token: "ghr_test" });
    expect(() => githubTokenRefreshRequest("", "ghr_test")).toThrow();
  });

  it("刷新授权轮换令牌并保留同一 GitHub 数字 ID", async () => {
    const current: GitHubAuthRecord = {
      tokens: { accessToken: "ghu_old", refreshToken: "ghr_old", tokenType: "bearer", expiresAt: now + 1000, refreshExpiresAt: now + 100_000 },
      githubId: "42",
      login: "old-login",
      savedAt: now - 1000,
    };
    const saved: GitHubAuthRecord[] = [];
    let refreshUrl = "";
    const next = await refreshGitHubAuthorization({
      config,
      now,
      loadAuth: async () => current,
      transport: async (url, request) => {
        refreshUrl = url;
        expect(request).toEqual({ client_id: config.clientId, refresh_token: "ghr_old" });
        return { access_token: "ghu_new", refresh_token: "ghr_new", token_type: "bearer", expires_in: 28_800, refresh_token_expires_in: 15_552_000 };
      },
      fetchImpl: async (_url, init) => {
        expect(init?.headers).toMatchObject({ Authorization: "Bearer ghu_new" });
        return new Response(JSON.stringify({ id: 42, login: "renamed-user" }), { status: 200 });
      },
      saveAuth: async (record) => { saved.push(record); },
    });
    expect(refreshUrl).toBe("https://token.wulonvocab.example/refresh");
    expect(next).toMatchObject({ githubId: "42", login: "renamed-user", tokens: { accessToken: "ghu_new", refreshToken: "ghr_new" } });
    expect(saved).toHaveLength(1);
  });

  it("刷新后账号数字 ID 变化或缺少轮换令牌时拒绝写回", async () => {
    const current: GitHubAuthRecord = {
      tokens: { accessToken: "ghu_old", refreshToken: "ghr_old", tokenType: "bearer" },
      githubId: "42",
      login: "example-user",
      savedAt: 1,
    };
    const saveAuth = vi.fn();
    await expect(refreshGitHubAuthorization({
      config,
      now,
      loadAuth: async () => current,
      transport: async () => ({ access_token: "ghu_new", refresh_token: "ghr_new", token_type: "bearer" }),
      fetchImpl: async () => new Response(JSON.stringify({ id: 43, login: "other-user" }), { status: 200 }),
      saveAuth,
    })).rejects.toThrow("账号发生变化");
    expect(saveAuth).not.toHaveBeenCalled();

    await expect(refreshGitHubAuthorization({
      config,
      now,
      loadAuth: async () => current,
      transport: async () => ({ access_token: "ghu_new", token_type: "bearer" }),
      fetchImpl: async () => new Response(JSON.stringify({ id: 42, login: "example-user" }), { status: 200 }),
      saveAuth,
    })).rejects.toThrow("缺少轮换令牌");
    expect(saveAuth).not.toHaveBeenCalled();
  });
});
