import { createStore, del, get, set } from "idb-keyval";
import type { GitHubIdentity } from "./types";
import { githubIdentityFromProfile } from "./githubIdentity";

export const GITHUB_AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
export const GITHUB_USER_URL = "https://api.github.com/user";
const SESSION_KEY = "wulonvocab-github-oauth-session-v1";
const SESSION_TTL_MS = 10 * 60 * 1000;
const authStore = createStore("wulonvocab-github-auth-v1", "kv");

export interface GitHubOAuthConfig {
  clientId: string;
  redirectUri: string;
  tokenExchangeUrl: string;
  repositoryId?: string;
}

export interface GitHubOAuthSession {
  state: string;
  verifier: string;
  clientId: string;
  redirectUri: string;
  tokenExchangeUrl: string;
  repositoryId?: string;
  createdAt: number;
}

export interface GitHubTokenSet {
  accessToken: string;
  refreshToken?: string;
  tokenType: "bearer";
  expiresAt?: number;
  refreshExpiresAt?: number;
  scope?: string;
}

export interface GitHubAuthRecord {
  tokens: GitHubTokenSet;
  githubId: string;
  login: string;
  savedAt: number;
}

export interface GitHubTokenExchangeRequest {
  client_id: string;
  code: string;
  redirect_uri: string;
  code_verifier: string;
  repository_id?: string;
}

export type GitHubTokenExchangeTransport = (
  url: string,
  request: GitHubTokenExchangeRequest,
  signal: AbortSignal,
) => Promise<unknown>;

export interface GitHubTokenRefreshRequest {
  client_id: string;
  refresh_token: string;
}

export type GitHubTokenRefreshTransport = (
  url: string,
  request: GitHubTokenRefreshRequest,
  signal: AbortSignal,
) => Promise<unknown>;

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const clean = (value: unknown, max = 4096): string => typeof value === "string" ? value.trim().slice(0, max) : "";

function safeUrl(value: unknown, allowLocalhostHttp = false): string | null {
  const raw = clean(value, 2000);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const localHttp = allowLocalhostHttp && url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
    if ((url.protocol !== "https:" && !localHttp) || url.username || url.password || url.hash) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function normalizeGitHubOAuthConfig(value: unknown): GitHubOAuthConfig | null {
  if (!isRecord(value)) return null;
  const clientId = clean(value.clientId, 200);
  const redirectUri = safeUrl(value.redirectUri, true);
  const tokenExchangeUrl = safeUrl(value.tokenExchangeUrl, true);
  if (!clientId || !redirectUri || !tokenExchangeUrl) return null;
  const redirect = new URL(redirectUri);
  if (redirect.search) return null;
  const repositoryId = clean(value.repositoryId, 100);
  if (repositoryId && !/^\d+$/.test(repositoryId)) return null;
  return {
    clientId,
    redirectUri,
    tokenExchangeUrl,
    ...(repositoryId ? { repositoryId } : {}),
  };
}

/** 仅在显式提供公开配置时启用登录；Client Secret 永远不由浏览器读取。 */
export function getGitHubOAuthConfig(): GitHubOAuthConfig | null {
  return normalizeGitHubOAuthConfig({
    clientId: process.env.NEXT_PUBLIC_GITHUB_APP_CLIENT_ID,
    redirectUri: process.env.NEXT_PUBLIC_GITHUB_REDIRECT_URI,
    tokenExchangeUrl: process.env.NEXT_PUBLIC_GITHUB_TOKEN_EXCHANGE_URL,
    repositoryId: process.env.NEXT_PUBLIC_GITHUB_REPOSITORY_ID,
  });
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomUrlSafe(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

export async function githubPkceChallenge(verifier: string): Promise<string> {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) throw new Error("PKCE verifier 格式无效");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

export async function createGitHubOAuthSession(config: GitHubOAuthConfig, now = Date.now()): Promise<GitHubOAuthSession> {
  const normalized = normalizeGitHubOAuthConfig(config);
  if (!normalized) throw new Error("GitHub OAuth 配置无效");
  const verifier = randomUrlSafe(32);
  return {
    state: randomUrlSafe(32),
    verifier,
    ...normalized,
    createdAt: now,
  };
}

export async function buildGitHubAuthorizationUrl(session: GitHubOAuthSession): Promise<string> {
  const challenge = await githubPkceChallenge(session.verifier);
  const url = new URL(GITHUB_AUTHORIZE_URL);
  url.searchParams.set("client_id", session.clientId);
  url.searchParams.set("redirect_uri", session.redirectUri);
  url.searchParams.set("state", session.state);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("scope", "gist offline_access");
  url.searchParams.set("allow_signup", "false");
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

export type GitHubAuthorizationCallback =
  | { ok: true; code: string }
  | { ok: false; error: string };

export function parseGitHubAuthorizationCallback(input: string | URL, expectedState: string): GitHubAuthorizationCallback {
  const url = new URL(input, "https://wulonvocab.local");
  if (!expectedState || url.searchParams.get("state") !== expectedState) return { ok: false, error: "授权状态不匹配，请重新连接 GitHub" };
  const error = clean(url.searchParams.get("error"), 100);
  if (error) return { ok: false, error: `GitHub 授权未完成：${error}` };
  const code = clean(url.searchParams.get("code"), 2000);
  if (!code) return { ok: false, error: "GitHub 回调缺少授权码" };
  return { ok: true, code };
}

function normalizeSession(value: unknown, now = Date.now()): GitHubOAuthSession | null {
  if (!isRecord(value)) return null;
  const config = normalizeGitHubOAuthConfig(value);
  if (!config || !/^[A-Za-z0-9_-]{43}$/.test(clean(value.state, 43)) || !/^[A-Za-z0-9._~-]{43,128}$/.test(clean(value.verifier, 128))) return null;
  if (typeof value.createdAt !== "number" || !Number.isFinite(value.createdAt) || now - value.createdAt > SESSION_TTL_MS || now < value.createdAt) return null;
  return { ...config, state: value.state as string, verifier: value.verifier as string, createdAt: value.createdAt };
}

export function saveGitHubOAuthSession(session: GitHubOAuthSession): void {
  const normalized = normalizeSession(session);
  if (!normalized) throw new Error("授权会话无效或已过期");
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(normalized));
}

export function loadGitHubOAuthSession(now = Date.now()): GitHubOAuthSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? normalizeSession(JSON.parse(raw), now) : null;
  } catch {
    return null;
  }
}

export function clearGitHubOAuthSession(): void {
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* storage unavailable */ }
}

export function githubTokenExchangeRequest(session: GitHubOAuthSession, code: string, now = Date.now()): GitHubTokenExchangeRequest {
  const normalized = normalizeSession(session, now);
  const cleanCode = clean(code, 2000);
  if (!normalized || !cleanCode) throw new Error("授权会话或授权码无效");
  return {
    client_id: normalized.clientId,
    code: cleanCode,
    redirect_uri: normalized.redirectUri,
    code_verifier: normalized.verifier,
    ...(normalized.repositoryId ? { repository_id: normalized.repositoryId } : {}),
  };
}

/** 默认传输只发送公开字段；Client Secret 由待部署的交换服务添加。 */
export const fetchGitHubTokenExchange: GitHubTokenExchangeTransport = async (url, request, signal) => {
  const endpoint = safeUrl(url, true);
  if (!endpoint) throw new Error("GitHub 令牌交换地址无效");
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(request),
    signal,
  });
  const value: unknown = await response.json().catch(() => null);
  if (!response.ok || !isRecord(value)) {
    const message = isRecord(value) && typeof value.message === "string" ? value.message.slice(0, 200) : "";
    throw new Error(message || `GitHub 令牌交换失败（${response.status}）`);
  }
  return value;
};

export function githubTokenRefreshRequest(clientId: string, refreshToken: string): GitHubTokenRefreshRequest {
  const id = clean(clientId, 200);
  const token = clean(refreshToken);
  if (!id || !token) throw new Error("GitHub 本机授权记录不完整");
  return { client_id: id, refresh_token: token };
}

function githubTokenRefreshUrl(tokenExchangeUrl: string): string {
  const endpoint = safeUrl(tokenExchangeUrl, true);
  if (!endpoint) throw new Error("GitHub 令牌交换地址无效");
  const url = new URL(endpoint);
  const path = url.pathname.replace(/\/+$/, "");
  url.pathname = path.endsWith("/exchange") ? `${path.slice(0, -"/exchange".length)}/refresh` : `${path}/refresh`;
  return url.toString();
}

/** 刷新请求只发送公开 Client ID 与本机刷新令牌；Client Secret 由交换服务添加。 */
export const fetchGitHubTokenRefresh: GitHubTokenRefreshTransport = async (url, request, signal) => {
  const endpoint = safeUrl(url, true);
  if (!endpoint) throw new Error("GitHub 令牌刷新地址无效");
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(request),
    signal,
  });
  const value: unknown = await response.json().catch(() => null);
  if (!response.ok || !isRecord(value)) {
    const message = isRecord(value) && typeof value.message === "string" ? value.message.slice(0, 200) : "";
    throw new Error(message || `GitHub 令牌刷新失败（${response.status}）`);
  }
  if (typeof value.message === "string" && typeof value.error === "string") {
    throw new Error(value.message.slice(0, 200));
  }
  return value;
};

export function normalizeGitHubTokenResponse(value: unknown, now = Date.now()): GitHubTokenSet {
  if (!isRecord(value)) throw new Error("GitHub 令牌响应无效");
  if (value.error) throw new Error(`GitHub 授权失败：${clean(value.error_description || value.error, 200)}`);
  const accessToken = clean(value.access_token);
  if (!accessToken || clean(value.token_type).toLowerCase() !== "bearer") throw new Error("GitHub 未返回可用的用户令牌");
  const expiresAt = typeof value.expires_in === "number" && Number.isFinite(value.expires_in) && value.expires_in > 0
    ? now + value.expires_in * 1000 : undefined;
  const refreshExpiresAt = typeof value.refresh_token_expires_in === "number" && Number.isFinite(value.refresh_token_expires_in) && value.refresh_token_expires_in > 0
    ? now + value.refresh_token_expires_in * 1000 : undefined;
  const refreshToken = clean(value.refresh_token) || undefined;
  const scope = clean(value.scope, 500) || undefined;
  return {
    accessToken,
    tokenType: "bearer",
    ...(refreshToken ? { refreshToken } : {}),
    ...(expiresAt ? { expiresAt } : {}),
    ...(refreshExpiresAt ? { refreshExpiresAt } : {}),
    ...(scope ? { scope } : {}),
  };
}

export async function fetchGitHubProfile(accessToken: string, fetchImpl: typeof fetch = fetch, signal?: AbortSignal): Promise<unknown> {
  const token = clean(accessToken);
  if (!token) throw new Error("缺少 GitHub 用户令牌");
  const response = await fetchImpl(GITHUB_USER_URL, {
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28" },
    signal,
  });
  if (!response.ok) throw new Error(`GitHub 资料读取失败（${response.status}）`);
  return response.json();
}

function normalizeAuthRecord(value: unknown): GitHubAuthRecord | null {
  if (!isRecord(value) || !isRecord(value.tokens)) return null;
  const raw = value.tokens;
  const accessToken = clean(raw.accessToken);
  if (!accessToken || clean(raw.tokenType).toLowerCase() !== "bearer") return null;
  const githubId = clean(value.githubId, 100);
  const login = clean(value.login, 39);
  if (!/^\d+$/.test(githubId) || !login || typeof value.savedAt !== "number" || !Number.isFinite(value.savedAt)) return null;
  const refreshToken = clean(raw.refreshToken) || undefined;
  const scope = clean(raw.scope, 500) || undefined;
  const expiresAt = typeof raw.expiresAt === "number" && Number.isFinite(raw.expiresAt) && raw.expiresAt > 0 ? raw.expiresAt : undefined;
  const refreshExpiresAt = typeof raw.refreshExpiresAt === "number" && Number.isFinite(raw.refreshExpiresAt) && raw.refreshExpiresAt > 0 ? raw.refreshExpiresAt : undefined;
  return {
    tokens: {
      accessToken,
      tokenType: "bearer",
      ...(refreshToken ? { refreshToken } : {}),
      ...(expiresAt ? { expiresAt } : {}),
      ...(refreshExpiresAt ? { refreshExpiresAt } : {}),
      ...(scope ? { scope } : {}),
    },
    githubId,
    login,
    savedAt: value.savedAt,
  };
}

export async function loadGitHubAuth(): Promise<GitHubAuthRecord | null> {
  try { return normalizeAuthRecord(await get<unknown>("current", authStore)); } catch { return null; }
}

export async function saveGitHubAuth(record: GitHubAuthRecord): Promise<void> {
  const normalized = normalizeAuthRecord(record);
  if (!normalized) throw new Error("GitHub 本机授权记录无效");
  await set("current", normalized, authStore);
}

export async function clearGitHubAuth(): Promise<void> {
  await del("current", authStore);
}

/** 完成授权码交换与资料验证；返回值不含令牌，令牌只写入独立本机库。 */
export async function completeGitHubAuthorization(input: {
  session: GitHubOAuthSession;
  code: string;
  previousIdentity?: GitHubIdentity | null;
  transport?: GitHubTokenExchangeTransport;
  fetchImpl?: typeof fetch;
  saveAuth?: (record: GitHubAuthRecord) => Promise<void>;
  now?: number;
}): Promise<GitHubIdentity> {
  const now = input.now ?? Date.now();
  const session = normalizeSession(input.session, now);
  if (!session) throw new Error("授权会话无效或已过期");
  const request = githubTokenExchangeRequest(session, input.code, now);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const raw = await (input.transport ?? fetchGitHubTokenExchange)(session.tokenExchangeUrl, request, controller.signal);
    const tokens = normalizeGitHubTokenResponse(raw, now);
    const embeddedProfile = isRecord(raw) && isRecord(raw.profile) ? raw.profile : null;
    const profile = embeddedProfile ?? await fetchGitHubProfile(tokens.accessToken, input.fetchImpl ?? fetch, controller.signal);
    const identity = githubIdentityFromProfile(profile, input.previousIdentity, now);
    if (!identity) throw new Error("GitHub 资料响应无效");
    await (input.saveAuth ?? saveGitHubAuth)({ tokens, githubId: identity.githubId, login: identity.login, savedAt: now });
    return identity;
  } finally {
    clearTimeout(timeout);
  }
}

/** 用本机刷新令牌轮换授权；只有 GitHub 数字 ID 未变时才写回新令牌。 */
export async function refreshGitHubAuthorization(input: {
  config?: GitHubOAuthConfig | null;
  transport?: GitHubTokenRefreshTransport;
  fetchImpl?: typeof fetch;
  loadAuth?: () => Promise<GitHubAuthRecord | null>;
  saveAuth?: (record: GitHubAuthRecord) => Promise<void>;
  now?: number;
}): Promise<GitHubAuthRecord> {
  const now = input.now ?? Date.now();
  const config = input.config === undefined ? getGitHubOAuthConfig() : input.config;
  if (!config) throw new Error("尚未配置 GitHub 授权与令牌交换服务");
  const current = await (input.loadAuth ?? loadGitHubAuth)();
  if (!current) throw new Error("还没有 GitHub 本机授权，请先连接 GitHub");
  if (!current.tokens.refreshToken) throw new Error("GitHub 本机授权没有刷新令牌，请重新连接 GitHub");
  if (current.tokens.refreshExpiresAt && now >= current.tokens.refreshExpiresAt) {
    throw new Error("GitHub 本机授权已过期，请重新连接 GitHub");
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const request = githubTokenRefreshRequest(config.clientId, current.tokens.refreshToken);
    const raw = await (input.transport ?? fetchGitHubTokenRefresh)(githubTokenRefreshUrl(config.tokenExchangeUrl), request, controller.signal);
    const tokens = normalizeGitHubTokenResponse(raw, now);
    if (!tokens.refreshToken) throw new Error("GitHub 刷新响应缺少轮换令牌，请重新连接 GitHub");
    const embeddedProfile = isRecord(raw) && isRecord(raw.profile) ? raw.profile : null;
    const profile = embeddedProfile ?? await fetchGitHubProfile(tokens.accessToken, input.fetchImpl ?? fetch, controller.signal);
    if (!isRecord(profile) || String(profile.id) !== current.githubId || !clean(profile.login, 39)) {
      throw new Error("GitHub 授权账号发生变化，请重新连接 GitHub");
    }
    const next: GitHubAuthRecord = {
      tokens,
      githubId: current.githubId,
      login: clean(profile.login, 39),
      savedAt: now,
    };
    await (input.saveAuth ?? saveGitHubAuth)(next);
    return next;
  } finally {
    clearTimeout(timeout);
  }
}
