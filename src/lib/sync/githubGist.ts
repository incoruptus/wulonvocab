import type { GitHubAuthRecord } from "../githubOAuth";
import { pairIdOf } from "./crypto";
import { parseEnvelopeWithCode, quickHash } from "./pack";
import { gistFind, gistPull, type GistCandidate, type GistPullResult } from "./transports/gist";
import type { SyncGistConfig, SyncPayloadV1 } from "./types";

/** GitHub 用户令牌只存在于单次同步调用，不进入持久化同步配置。 */
export interface GitHubGistAccess {
  githubId: string;
  login: string;
  accessToken: string;
  expiresAt?: number;
}

export interface GitHubGistTransport {
  find: (cfg: SyncGistConfig) => Promise<GistCandidate[]>;
  pull: (cfg: SyncGistConfig) => Promise<GistPullResult | null>;
}

const defaultTransport: GitHubGistTransport = { find: gistFind, pull: gistPull };
const MAX_VERIFY_CANDIDATES = 8;

export type GitHubGistMigrationPlan =
  | {
      kind: "reuse-current";
      targetGistId: string;
      remoteRevision: string;
      remotePayloadHash: string;
      remoteStats: SyncPayloadV1["stats"];
      requiresBaseReset: false;
    }
  | {
      kind: "reuse-candidate";
      targetGistId: string;
      remoteRevision: string;
      remotePayloadHash: string;
      remoteStats: SyncPayloadV1["stats"];
      requiresBaseReset: true;
    }
  | { kind: "create-new"; targetGistId: null; requiresBaseReset: true }
  | { kind: "blocked"; targetGistId: null; requiresBaseReset: false; reason: string };

export function githubGistAccessFromAuth(record: GitHubAuthRecord | null, now = Date.now()): GitHubGistAccess {
  if (!record) throw new Error("还没有 GitHub 本机授权，请先连接 GitHub");
  const accessToken = record.tokens.accessToken.trim();
  if (!/^\d+$/.test(record.githubId) || !record.login || !accessToken) {
    throw new Error("GitHub 本机授权记录无效，请重新连接 GitHub");
  }
  if (record.tokens.expiresAt && now >= record.tokens.expiresAt) {
    throw new Error("GitHub 本机授权已过期，请重新连接 GitHub");
  }
  if (record.tokens.refreshExpiresAt && now >= record.tokens.refreshExpiresAt) {
    throw new Error("GitHub 本机授权已过期，请重新连接 GitHub");
  }
  return {
    githubId: record.githubId,
    login: record.login,
    accessToken,
    ...(record.tokens.expiresAt ? { expiresAt: record.tokens.expiresAt } : {}),
  };
}

function blocked(reason: string): GitHubGistMigrationPlan {
  return { kind: "blocked", targetGistId: null, requiresBaseReset: false, reason };
}

function accessConfig(cfg: SyncGistConfig, access: GitHubGistAccess): SyncGistConfig {
  return { ...cfg, token: access.accessToken };
}

async function verifyCandidate(input: {
  cfg: SyncGistConfig;
  access: GitHubGistAccess;
  candidate: GistCandidate;
  transport: GitHubGistTransport;
}): Promise<Extract<GitHubGistMigrationPlan, { kind: "reuse-current" | "reuse-candidate" }> | null> {
  const { cfg, access, candidate, transport } = input;
  try {
    const remote = await transport.pull({ ...accessConfig(cfg, access), gistId: candidate.id });
    if (!remote) return null;
    const { envelope, payload } = await parseEnvelopeWithCode(remote.text, cfg.pairCode);
    if (envelope.pairId !== pairIdOf(cfg.pairCode)) return null;
    const current = cfg.gistId === candidate.id;
    const common = {
      targetGistId: candidate.id,
      remoteRevision: remote.revision,
      remotePayloadHash: quickHash(payload),
      remoteStats: payload.stats,
    };
    return current
      ? { kind: "reuse-current", ...common, requiresBaseReset: false }
      : { kind: "reuse-candidate", ...common, requiresBaseReset: true };
  } catch {
    // 候选可能属于其他配对、权限不足或内容损坏；不能据此认领。
    return null;
  }
}

/**
 * 自动 Gist 的只读迁移检查。此函数不会创建或更新 Gist。
 * 有明确旧目标时只检查旧目标；无旧目标时拒绝多个可解密候选，避免误认领。
 */
export async function inspectGitHubGistMigration(input: {
  cfg: SyncGistConfig;
  access: GitHubGistAccess;
  allowCreate?: boolean;
  now?: number;
  transport?: GitHubGistTransport;
}): Promise<GitHubGistMigrationPlan> {
  const { cfg, transport = defaultTransport } = input;
  const now = input.now ?? Date.now();
  if (!input.access.accessToken.trim()) return blocked("GitHub 本机授权缺少访问令牌");
  if (input.access.expiresAt && now >= input.access.expiresAt) return blocked("GitHub 本机授权已过期，请重新连接 GitHub");
  if (!cfg.pairCode) return blocked("配对码还没就绪");

  let candidates: GistCandidate[];
  try {
    candidates = await transport.find(accessConfig(cfg, input.access));
  } catch {
    return blocked("无法读取 GitHub 账号中的 Gist，请检查授权与网络");
  }

  if (cfg.gistId) {
    const current = candidates.find((candidate) => candidate.id === cfg.gistId);
    if (!current) return blocked("原同步 Gist 不在当前 GitHub 账号中，已保留旧配置");
    const verified = await verifyCandidate({ cfg, access: input.access, candidate: current, transport });
    return verified ?? blocked("原同步 Gist 无法用当前配对码解密，已保留旧配置");
  }

  if (candidates.length > MAX_VERIFY_CANDIDATES) return blocked("可核验的中转站候选过多，请先手工确认目标 Gist");
  const verified: Array<Extract<GitHubGistMigrationPlan, { kind: "reuse-current" | "reuse-candidate" }>> = [];
  for (const candidate of candidates) {
    const result = await verifyCandidate({ cfg, access: input.access, candidate, transport });
    if (result) verified.push(result);
  }
  if (verified.length > 1) return blocked("发现多个可解密的中转站，请先手工确认目标 Gist");
  if (verified.length === 1) return verified[0];
  if (input.allowCreate === true) return { kind: "create-new", targetGistId: null, requiresBaseReset: true };
  return blocked("没有找到可解密的中转站，当前未允许自动创建");
}
