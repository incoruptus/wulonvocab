const TOKEN_URL = "https://github.com/login/oauth/access_token";
const MAX_BODY_BYTES = 16_384;
const TIMEOUT_MS = 15_000;

export class TokenExchangeError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "TokenExchangeError";
    this.status = status;
    this.code = code;
  }
}

const isRecord = (value) => Boolean(value && typeof value === "object" && !Array.isArray(value));
const clean = (value, max = 4096) => typeof value === "string" ? value.trim().slice(0, max) : "";

function parseList(value) {
  return clean(value, 8000).split(",").map((item) => item.trim()).filter(Boolean);
}

function configFromEnv(env) {
  const allowedOrigins = parseList(env.ALLOWED_ORIGINS);
  const allowedRedirectUris = parseList(env.ALLOWED_REDIRECT_URIS);
  const config = {
    clientId: clean(env.GITHUB_APP_CLIENT_ID, 200),
    clientSecret: clean(env.GITHUB_APP_CLIENT_SECRET, 500),
    repositoryId: clean(env.GITHUB_REPOSITORY_ID, 100),
    allowedOrigins,
    allowedRedirectUris,
  };
  if (!config.clientId || !config.clientSecret) throw new TokenExchangeError(500, "server_misconfigured", "令牌交换服务尚未配置");
  if (!allowedOrigins.length || !allowedRedirectUris.length) {
    throw new TokenExchangeError(500, "server_misconfigured", "令牌交换服务尚未配置允许来源与回调地址");
  }
  return config;
}

function corsHeaders(origin, config) {
  if (!origin || !config.allowedOrigins.includes(origin)) return null;
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

function errorResponse(error, headers = {}) {
  if (error instanceof TokenExchangeError) return json({ error: error.code, message: error.message }, error.status, headers);
  return json({ error: "internal_error", message: "令牌交换服务暂时不可用" }, 500, headers);
}

async function readJson(request) {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw new TokenExchangeError(415, "unsupported_media_type", "请使用 JSON 请求");
  }
  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) throw new TokenExchangeError(413, "request_too_large", "请求内容过大");
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) throw new TokenExchangeError(413, "request_too_large", "请求内容过大");
  try {
    const value = JSON.parse(raw);
    if (!isRecord(value)) throw new Error("not object");
    return value;
  } catch {
    throw new TokenExchangeError(400, "invalid_json", "请求内容不是有效 JSON");
  }
}

function requireClient(body, config) {
  if (clean(body.client_id, 200) !== config.clientId) {
    throw new TokenExchangeError(403, "invalid_client", "GitHub App Client ID 不匹配");
  }
}

async function requestToken(params, fetchImpl) {
  const response = await fetchImpl(TOKEN_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": "WulonVocab-Token-Exchange",
    },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const value = await response.json().catch(() => null);
  if (!response.ok || !isRecord(value)) {
    throw new TokenExchangeError(502, "github_unavailable", "GitHub 令牌服务暂时不可用，请稍后再试");
  }
  if (value.error) {
    const code = clean(value.error, 100);
    const message = code === "bad_verification_code" || code === "incorrect_client_credentials"
      ? "GitHub 授权信息无效，请重新连接 GitHub"
      : code === "bad_refresh_token"
        ? "GitHub 本机授权已失效，请重新连接 GitHub"
        : "GitHub 未完成授权，请重新连接 GitHub";
    throw new TokenExchangeError(400, code, message);
  }
  const accessToken = clean(value.access_token);
  const tokenType = clean(value.token_type, 50).toLowerCase();
  if (!accessToken || tokenType !== "bearer") {
    throw new TokenExchangeError(502, "invalid_token_response", "GitHub 返回的令牌响应无效");
  }
  const expiresIn = Number(value.expires_in);
  const refreshExpiresIn = Number(value.refresh_token_expires_in);
  return {
    access_token: accessToken,
    token_type: "bearer",
    ...(Number.isFinite(expiresIn) && expiresIn > 0 ? { expires_in: expiresIn } : {}),
    ...(clean(value.refresh_token) ? { refresh_token: clean(value.refresh_token) } : {}),
    ...(Number.isFinite(refreshExpiresIn) && refreshExpiresIn > 0 ? { refresh_token_expires_in: refreshExpiresIn } : {}),
    ...(typeof value.scope === "string" ? { scope: value.scope.slice(0, 500) } : {}),
  };
}

async function requestProfile(accessToken, fetchImpl) {
  try {
    const response = await fetchImpl("https://api.github.com/user", {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${accessToken}`,
        "User-Agent": "WulonVocab-Token-Exchange",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return { profile: null, status: response.status };
    const value = await response.json();
    if (!isRecord(value) || !value.id || !clean(value.login, 39)) return { profile: null, status: response.status };
    return {
      profile: {
        id: value.id,
        login: clean(value.login, 39),
        name: clean(value.name, 80),
        avatar_url: clean(value.avatar_url, 2000),
      },
      status: response.status,
    };
  } catch {
    return { profile: null, status: 0 };
  }
}

const SYNC_KEY_VERSION = 1;
const SYNC_KEY_SALT = "wulonvocab-sync-v1";
const SYNC_MASTER_MIN_BYTES = 32;

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/g, "");
  try {
    const binary = atob(normalized);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    return null;
  }
}

function encodeBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function masterSecretFromEnv(env) {
  const raw = clean(env.WULONVOCAB_SYNC_MASTER_SECRET, 500);
  if (!raw) throw new TokenExchangeError(503, "sync_key_unavailable", "账号派生密钥尚未配置");
  const bytes = decodeBase64Url(raw);
  if (!bytes || bytes.length < SYNC_MASTER_MIN_BYTES) {
    throw new TokenExchangeError(503, "sync_key_unavailable", "账号派生密钥配置无效");
  }
  return bytes;
}

async function deriveAccountSyncKey(masterBytes, githubId, version = SYNC_KEY_VERSION) {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey("raw", masterBytes, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encoder.encode(`${SYNC_KEY_SALT}-v${version}`),
      info: encoder.encode(`github-user:${githubId}`),
    },
    baseKey,
    256,
  );
  return encodeBase64Url(new Uint8Array(bits));
}

function bearerToken(request) {
  const header = clean(request.headers.get("authorization"), 1000);
  const match = /^Bearer\s+([A-Za-z0-9._-]{20,500})$/i.exec(header);
  return match ? match[1] : "";
}

export function createTokenExchangeHandler({ env = process.env, fetchImpl = fetch } = {}) {
  return async function handle(request) {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") return json({ ok: true });
    if (url.pathname !== "/exchange" && url.pathname !== "/refresh" && url.pathname !== "/sync-key") {
      return json({ error: "not_found", message: "接口不存在" }, 404);
    }

    let config;
    try {
      config = configFromEnv(env);
    } catch (error) {
      return errorResponse(error);
    }
    const cors = corsHeaders(request.headers.get("origin"), config);
    if (!cors) return json({ error: "origin_not_allowed", message: "请求来源未被允许" }, 403);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return json({ error: "method_not_allowed", message: "仅支持 POST" }, 405, cors);

    try {
      if (url.pathname === "/sync-key") {
        const token = bearerToken(request);
        if (!token) throw new TokenExchangeError(401, "unauthorized", "缺少 GitHub 访问令牌");
        const master = masterSecretFromEnv(env);
        const profileResult = await requestProfile(token, fetchImpl);
        if (!profileResult.profile) {
          if (profileResult.status === 401 || profileResult.status === 403) {
            throw new TokenExchangeError(401, "unauthorized", "GitHub 授权已失效，请重新连接");
          }
          if (profileResult.status === 429) {
            throw new TokenExchangeError(429, "rate_limited", "GitHub 请求过于频繁，请稍后再试");
          }
          throw new TokenExchangeError(502, "github_unavailable", "GitHub 资料读取失败，请稍后再试");
        }
        const key = await deriveAccountSyncKey(master, profileResult.profile.id);
        return json({ keyVersion: SYNC_KEY_VERSION, key }, 200, cors);
      }

      const body = await readJson(request);
      requireClient(body, config);
      let params;
      if (url.pathname === "/exchange") {
        const code = clean(body.code, 2000);
        const redirectUri = clean(body.redirect_uri, 2000);
        const verifier = clean(body.code_verifier, 128);
        if (!code || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !config.allowedRedirectUris.includes(redirectUri)) {
          throw new TokenExchangeError(400, "invalid_exchange_request", "授权码、PKCE 或回调地址无效");
        }
        const repositoryId = clean(body.repository_id, 100);
        if (repositoryId && (!config.repositoryId || repositoryId !== config.repositoryId)) {
          throw new TokenExchangeError(403, "invalid_repository", "公共题库仓库 ID 不匹配");
        }
        params = {
          client_id: config.clientId,
          client_secret: config.clientSecret,
          code,
          redirect_uri: redirectUri,
          code_verifier: verifier,
          ...(config.repositoryId ? { repository_id: config.repositoryId } : {}),
        };
      } else {
        const refreshToken = clean(body.refresh_token);
        if (!refreshToken) throw new TokenExchangeError(400, "invalid_refresh_request", "缺少 GitHub 刷新令牌");
        params = {
          client_id: config.clientId,
          client_secret: config.clientSecret,
          grant_type: "refresh_token",
          refresh_token: refreshToken,
        };
      }
      const tokens = await requestToken(params, fetchImpl);
      const profileResult = await requestProfile(tokens.access_token, fetchImpl);
      if (!profileResult.profile) {
        throw new TokenExchangeError(
          502,
          "profile_unavailable",
          profileResult.status ? `GitHub 资料读取失败（${profileResult.status}）` : "GitHub 资料读取超时，请稍后重试",
        );
      }
      return json({ ...tokens, profile: profileResult.profile }, 200, cors);
    } catch (error) {
      return errorResponse(error, cors);
    }
  };
}

export default createTokenExchangeHandler;
