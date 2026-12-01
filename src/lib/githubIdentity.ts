import type { AppSettings, GitHubIdentity } from "./types";

const LOGIN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const clean = (value: unknown, max: number): string => typeof value === "string" ? value.trim().slice(0, max) : "";

function safeAvatarUrl(value: unknown): string | undefined {
  const raw = clean(value, 2000);
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** 只接受验证后资料中的 GitHub 数字 ID；不使用显示名或本地输入验证身份。 */
export function normalizeGitHubIdentity(value: unknown): GitHubIdentity | null {
  if (!isRecord(value)) return null;
  const idValue = typeof value.githubId === "number"
    ? value.githubId
    : typeof value.githubId === "string" && /^\d+$/.test(value.githubId.trim()) ? Number(value.githubId) : NaN;
  if (!Number.isSafeInteger(idValue) || idValue < 1) return null;
  const login = clean(value.login, 39);
  if (!LOGIN_PATTERN.test(login) || login.includes("--")) return null;
  const connectedAt = value.connectedAt;
  if (typeof connectedAt !== "number" || !Number.isFinite(connectedAt) || connectedAt < 0) return null;
  const displayName = clean(value.displayName, 80) || clean(value.name, 80) || login;
  const avatarUrl = safeAvatarUrl(value.avatarUrl);
  return {
    githubId: String(idValue),
    login,
    displayName,
    ...(avatarUrl ? { avatarUrl } : {}),
    connectedAt,
  };
}

/** 从 GET /user 响应构造资料；GitHub ID 与登录名不允许调用方覆盖。 */
export function githubIdentityFromProfile(
  profile: unknown,
  previous?: GitHubIdentity | null,
  now = Date.now(),
): GitHubIdentity | null {
  if (!isRecord(profile)) return null;
  const prior = normalizeGitHubIdentity(previous);
  const sameAccount = prior?.githubId === String(profile.id);
  return normalizeGitHubIdentity({
    githubId: profile.id,
    login: profile.login,
    displayName: (sameAccount && prior ? prior.displayName : "") || profile.name || profile.login,
    avatarUrl: profile.avatar_url,
    connectedAt: sameAccount && prior ? prior.connectedAt : now,
  });
}

export function updateGitHubIdentityDisplayName(identity: GitHubIdentity, displayName: string): GitHubIdentity {
  const normalized = normalizeGitHubIdentity(identity);
  if (!normalized) throw new Error("GitHub 身份资料无效");
  return { ...normalized, displayName: clean(displayName, 80) || normalized.login };
}

/** 设置、同步与备份统一走此净化；意外夹带的令牌字段不会保留。 */
export function normalizeGitHubIdentitySettings<T extends Partial<AppSettings>>(settings: T): T {
  if (settings.githubIdentity === undefined) return settings;
  const identity = normalizeGitHubIdentity(settings.githubIdentity);
  if (!identity) {
    const { githubIdentity: _invalid, ...rest } = settings;
    void _invalid;
    return rest as T;
  }
  return { ...settings, githubIdentity: identity };
}

export function githubAvatarUrl(identity: GitHubIdentity): string {
  return identity.avatarUrl || `https://avatars.githubusercontent.com/u/${encodeURIComponent(identity.githubId)}?v=4`;
}
