import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppSettings } from "../types";
import { pairIdOf } from "./crypto";
import { buildEnvelope, quickHash, serializeEnvelope } from "./pack";
import type { SyncGistConfig, SyncMeta, SyncPayloadV1, SyncState } from "./types";

const h = vi.hoisted(() => ({
  meta: null as unknown,
  plan: { kind: "blocked", targetGistId: null, requiresBaseReset: false, reason: "测试阻塞" } as unknown,
  remote: null as unknown,
  pushedText: "",
  readbackMismatch: false,
  failCommit: false,
  mismatchText: "",
  pulls: [] as string[],
  pushes: [] as string[],
  saves: [] as Array<Record<string, unknown>>,
  mergeMeta: [] as Array<Record<string, unknown>>,
}));

vi.mock("./meta", () => ({
  loadSyncMeta: vi.fn(async () => h.meta),
  saveSyncMeta: vi.fn(async (patch: Record<string, unknown>) => {
    if (h.failCommit && (patch.gist as SyncGistConfig | undefined)?.gistId === "g_new") throw new Error("IndexedDB 写入失败");
    h.saves.push(structuredClone(patch));
    h.meta = { ...(h.meta as object), ...patch };
  }),
  writeSafetySnapshot: vi.fn(async () => undefined),
}));

vi.mock("./githubGist", () => ({
  inspectGitHubGistMigration: vi.fn(async () => h.plan),
}));

vi.mock("./transports/gist", () => ({
  gistFind: vi.fn(async () => []),
  gistPull: vi.fn(async (cfg: SyncGistConfig) => {
    h.pulls.push(cfg.gistId ?? "");
    if (h.pushedText) {
      if (h.readbackMismatch) return { text: h.mismatchText, revision: "mismatch", fileNames: ["wulonvocab-sync.json"] };
      return { text: h.pushedText, revision: "written", fileNames: ["wulonvocab-sync.json"] };
    }
    return h.remote;
  }),
  gistPush: vi.fn(async (_cfg: SyncGistConfig, text: string) => {
    h.pushes.push(text);
    h.pushedText = text;
    return { gistId: "g_new", revision: "written" };
  }),
}));

vi.mock("./merge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./merge")>();
  return {
    ...actual,
    mergeSync: vi.fn((input: { meta: Record<string, unknown> }) => {
      h.mergeMeta.push(input.meta);
      return actual.mergeSync(input as Parameters<typeof actual.mergeSync>[0]);
    }),
  };
});

vi.mock("./pack", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./pack")>();
  const { pairIdOf: tag } = await import("./crypto");
  return {
    ...actual,
    buildEncryptedEnvelope: vi.fn(async (payload: SyncPayloadV1, opts: { deviceId: string; hlcString: string; pairCode: string }) =>
      actual.buildEnvelope(payload, { deviceId: opts.deviceId, hlcString: opts.hlcString, pairId: tag(opts.pairCode) })),
  };
});

import { runGistSync } from "./engine";

const PAIR = "AAAA-BBBB-CCCC-DDDD-EEEE";
const settings: AppSettings = { theme: "light", accent: "blue", uiScale: 1, sidebarCollapsed: false, lastBookId: null, updatedAt: 0 };
const state: SyncState = { books: [], settings, lookupSources: [], dictionaries: [], exportPresets: [] };

function remotePayload(uiScale: number): SyncPayloadV1 {
  return {
    mode: "snapshot",
    since: null,
    deviceId: "remote-device",
    books: [],
    tombstones: [],
    settings: { uiScale, sidebarCollapsed: false, updatedAt: 10 },
    stats: { books: 0, entries: 0 },
  };
}

function remoteText(uiScale: number): string {
  return serializeEnvelope(buildEnvelope(remotePayload(uiScale), {
    deviceId: "remote-device", hlcString: "0-remote", pairId: pairIdOf(PAIR),
  }));
}

function baseMeta(): SyncMeta {
  const cfg: SyncGistConfig = { enabled: true, token: "", tokenSource: "github-app", gistId: "g_old", pairCode: PAIR, lastPushHash: "old" };
  return {
    schema: 1,
    device: { id: "local-device", name: "测试机", createdAt: 1 },
    cursors: {},
    base: { settings: quickHash({ uiScale: 1 }), books: {}, lookupSources: {}, dictionaries: {}, exportPresets: {} },
    baseGistId: "g_old",
    lastSyncAt: 5,
    tombstones: [],
    gist: cfg,
  };
}

beforeEach(() => {
  h.meta = baseMeta();
  h.plan = { kind: "reuse-candidate", targetGistId: "g_new", requiresBaseReset: true };
  h.remote = { text: remoteText(1.2), revision: "remote-rev", fileNames: ["wulonvocab-sync.json"] };
  h.pushedText = "";
  h.readbackMismatch = false;
  h.failCommit = false;
  h.mismatchText = remoteText(9);
  h.pulls = [];
  h.pushes = [];
  h.saves = [];
  h.mergeMeta = [];
});

describe("GitHub Gist 引擎迁移保护", () => {
  it("只读计划阻塞时不拉取、不推送、不改配置", async () => {
    h.plan = { kind: "blocked", targetGistId: null, requiresBaseReset: false, reason: "候选歧义" };
    await expect(runGistSync({ getState: () => state, applyState: vi.fn() }, {
      githubAccess: { githubId: "42", login: "tester", accessToken: "ghu_test" },
    })).rejects.toThrow("候选歧义");
    expect(h.pulls).toHaveLength(0);
    expect(h.pushes).toHaveLength(0);
    expect(h.saves).toHaveLength(0);
  });

  it("目标变化时重置 base，推送并解密写回后才提交新目标", async () => {
    const applyState = vi.fn();
    const out = await runGistSync({ getState: () => state, applyState }, {
      githubAccess: { githubId: "42", login: "tester", accessToken: "ghu_test" },
    });
    expect(out.pushed).toBe(true);
    expect(applyState).toHaveBeenCalledTimes(1);
    expect(h.mergeMeta[0]).toMatchObject({ base: null, lastSyncAt: null });
    expect(h.pushes).toHaveLength(1);
    const commit = h.saves.find((patch) => (patch.gist as SyncGistConfig | undefined)?.gistId === "g_new");
    expect(commit).toMatchObject({ baseGistId: "g_new" });
    expect((commit?.gist as SyncGistConfig).token).toBe("");
  });

  it("活动配置写入 IndexedDB 失败时上抛，不静默宣称迁移完成", async () => {
    h.failCommit = true;
    await expect(runGistSync({ getState: () => state, applyState: vi.fn() }, {
      githubAccess: { githubId: "42", login: "tester", accessToken: "ghu_test" },
    })).rejects.toThrow("IndexedDB 写入失败");
    expect((h.meta as SyncMeta).gist?.gistId).toBe("g_old");
  });

  it("写回指纹不一致时拒绝提交活动目标与 base", async () => {
    h.readbackMismatch = true;
    await expect(runGistSync({ getState: () => state, applyState: vi.fn() }, {
      githubAccess: { githubId: "42", login: "tester", accessToken: "ghu_test" },
    })).rejects.toThrow(/写回校验失败/);
    expect(h.pushes).toHaveLength(1);
    expect(h.saves.some((patch) => (patch.gist as SyncGistConfig | undefined)?.gistId === "g_new")).toBe(false);
    expect(h.saves.some((patch) => patch.baseGistId === "g_new")).toBe(false);
    expect((h.meta as SyncMeta).gist?.gistId).toBe("g_old");
  });
});
