import { describe, expect, it, vi } from "vitest";
import type { GitHubAuthRecord } from "../githubOAuth";
import { pairIdOf } from "./crypto";
import { githubGistAccessFromAuth, inspectGitHubGistMigration, type GitHubGistTransport } from "./githubGist";
import { buildEnvelope, quickHash, serializeEnvelope } from "./pack";
import type { GistCandidate, GistPullResult } from "./transports/gist";
import type { SyncGistConfig, SyncPayloadV1 } from "./types";

const PAIR = "AAAA-BBBB-CCCC-DDDD-EEEE";
const CFG: SyncGistConfig = { enabled: true, token: "", tokenSource: "github-app", gistId: null, pairCode: PAIR };
const ACCESS = { githubId: "42", login: "tester", accessToken: "ghu_test", expiresAt: 10_000 };
const NOW = 1_000;

const payload = (headword: string): SyncPayloadV1 => ({
  mode: "snapshot",
  since: null,
  deviceId: "remote-device",
  books: [],
  tombstones: [],
  stats: { books: 0, entries: headword.length },
});

function remoteFor(value: SyncPayloadV1, revision = "rev-1"): GistPullResult {
  return {
    text: serializeEnvelope(buildEnvelope(value, { deviceId: value.deviceId, hlcString: "0-remote", pairId: pairIdOf(PAIR) })),
    revision,
    fileNames: ["wulonvocab-sync.json"],
  };
}

function transport(candidates: GistCandidate[], remotes: Record<string, GistPullResult | Error>) {
  const find = vi.fn(async () => candidates);
  const pull = vi.fn(async (cfg: SyncGistConfig) => {
    const value = remotes[cfg.gistId ?? ""];
    if (value instanceof Error) throw value;
    return value ?? null;
  });
  return { find, pull } satisfies GitHubGistTransport;
}

describe("GitHub 本机授权读取", () => {
  const record: GitHubAuthRecord = {
    tokens: { accessToken: " ghu_test ", tokenType: "bearer", expiresAt: 10_000, refreshExpiresAt: 20_000 },
    githubId: "42",
    login: "tester",
    savedAt: 1,
  };

  it("只返回内存访问上下文，不携带刷新令牌", () => {
    expect(githubGistAccessFromAuth(record, NOW)).toEqual(ACCESS);
  });

  it("缺失或过期授权直接拒绝", () => {
    expect(() => githubGistAccessFromAuth(null, NOW)).toThrow(/还没有/);
    expect(() => githubGistAccessFromAuth(record, 10_000)).toThrow(/已过期/);
  });
});

describe("自动 Gist 只读迁移计划", () => {
  it("已有明确旧 Gist 时只核验旧目标，不因其他候选更新而改认", async () => {
    const value = payload("abandon");
    const tx = transport(
      [
        { id: "g_old", updatedAt: "2026-11-01", exact: false },
        { id: "g_new", updatedAt: "2026-11-02", exact: true },
      ],
      { g_old: remoteFor(value), g_new: remoteFor(payload("ability")) },
    );
    const plan = await inspectGitHubGistMigration({ cfg: { ...CFG, gistId: "g_old" }, access: ACCESS, now: NOW, transport: tx });
    expect(plan).toMatchObject({ kind: "reuse-current", targetGistId: "g_old", requiresBaseReset: false, remotePayloadHash: quickHash(value) });
    expect(tx.pull).toHaveBeenCalledTimes(1);
    expect(tx.pull.mock.calls[0][0].gistId).toBe("g_old");
  });

  it("旧 Gist 不在当前账号或解不开时阻塞，不产生创建计划", async () => {
    const missing = transport([], {});
    await expect(inspectGitHubGistMigration({
      cfg: { ...CFG, gistId: "g_old" }, access: ACCESS, now: NOW, allowCreate: true, transport: missing,
    })).resolves.toMatchObject({ kind: "blocked", targetGistId: null });

    const invalid = transport([{ id: "g_old", updatedAt: "2026-11-01", exact: true }], { g_old: new Error("配对码不对") });
    await expect(inspectGitHubGistMigration({
      cfg: { ...CFG, gistId: "g_old" }, access: ACCESS, now: NOW, allowCreate: true, transport: invalid,
    })).resolves.toMatchObject({ kind: "blocked", reason: expect.stringMatching(/保留旧配置/) });
  });

  it("无旧目标且只有一个可解密候选时复用它", async () => {
    const tx = transport(
      [{ id: "g_one", updatedAt: "2026-11-01", exact: true }],
      { g_one: remoteFor(payload("abandon")) },
    );
    await expect(inspectGitHubGistMigration({ cfg: CFG, access: ACCESS, now: NOW, transport: tx }))
      .resolves.toMatchObject({ kind: "reuse-candidate", targetGistId: "g_one", requiresBaseReset: true });
  });

  it("多个可解密候选时歧义阻塞，绝不擅自选择", async () => {
    const tx = transport(
      [
        { id: "g_a", updatedAt: "2026-11-01", exact: true },
        { id: "g_b", updatedAt: "2026-11-02", exact: true },
      ],
      { g_a: remoteFor(payload("abandon")), g_b: remoteFor(payload("ability")) },
    );
    await expect(inspectGitHubGistMigration({ cfg: CFG, access: ACCESS, now: NOW, allowCreate: true, transport: tx }))
      .resolves.toMatchObject({ kind: "blocked", reason: expect.stringMatching(/多个/) });
  });

  it("没有可用候选时也必须显式允许才创建", async () => {
    const tx = transport([], {});
    await expect(inspectGitHubGistMigration({ cfg: CFG, access: ACCESS, now: NOW, transport: tx }))
      .resolves.toMatchObject({ kind: "blocked" });
    await expect(inspectGitHubGistMigration({ cfg: CFG, access: ACCESS, now: NOW, allowCreate: true, transport: tx }))
      .resolves.toEqual({ kind: "create-new", targetGistId: null, requiresBaseReset: true });
  });

  it("候选过多、列表读取失败或授权过期均零写入阻塞", async () => {
    const many = transport(Array.from({ length: 9 }, (_, i) => ({ id: `g${i}`, updatedAt: "2026-11-01", exact: true })), {});
    await expect(inspectGitHubGistMigration({ cfg: CFG, access: ACCESS, now: NOW, transport: many }))
      .resolves.toMatchObject({ kind: "blocked", reason: expect.stringMatching(/过多/) });
    expect(many.pull).not.toHaveBeenCalled();

    const failed: GitHubGistTransport = { find: vi.fn(async () => { throw new Error("401"); }), pull: vi.fn() };
    await expect(inspectGitHubGistMigration({ cfg: CFG, access: ACCESS, now: NOW, transport: failed }))
      .resolves.toMatchObject({ kind: "blocked" });

    await expect(inspectGitHubGistMigration({ cfg: CFG, access: { ...ACCESS, expiresAt: NOW }, now: NOW, transport: many }))
      .resolves.toMatchObject({ kind: "blocked", reason: expect.stringMatching(/过期/) });
  });
});
