/**
 * Gist 自动同步引擎（P1）
 * ------------------------------------------------------------
 * - 单飞：同一时刻只有一个同步在跑（模块级 Promise 互斥）；
 * - 流程：读配置 → 拉远端密文 → 配对码解密 → 三方合并（base 快照）→ 安全快照 → 落库 → 推送本端快照；
 * - 本端上轮推送内容未变（指纹相同）则跳过推送，省 Gist 修订；
 * - store 依赖注入（不 import store）：引擎保持可测、UI 层负责接线；
 * - 状态经模块级订阅广播（UI 徽标），不进主 store。
 */

import { hlcNow, hlcToString } from "./clock";
import { buildEncryptedEnvelope, buildSyncPayload, parseEnvelopeWithCode, quickHash, serializeEnvelope } from "./pack";
import { loadSyncMeta, saveSyncMeta, writeSafetySnapshot } from "./meta";
import { mergeSync } from "./merge";
import { gistFind, gistPull, gistPush, type GistCandidate } from "./transports/gist";
import { isPairCodeWellFormed } from "./crypto";
import { inspectGitHubGistMigration, type GitHubGistAccess } from "./githubGist";
import type { MergeApplied, SyncGistConfig, SyncMeta, SyncState } from "./types";

export type SyncPhase = "off" | "idle" | "syncing" | "ok" | "error";

export interface SyncStatus {
  phase: SyncPhase;
  message?: string;
  at: number | null;
}

/**
 * 引擎共享状态挂 globalThis（跨模块副本单例）：status / 订阅者 / 单飞锁。
 * Turbopack（dev）可能产生多实例——若各持一份，「状态广播收不到」「单飞失效并发跑」
 * 都会出现（依赖注册丢失即此因之一，见 auto.ts 注释）。
 */
interface EngineGlobal {
  status: SyncStatus;
  listeners: Set<(s: SyncStatus) => void>;
  inFlight: Promise<SyncOutcome> | null;
}

const GE = globalThis as unknown as { __wvSyncEngine?: EngineGlobal };
const st = (GE.__wvSyncEngine ??= { status: { phase: "off", at: null }, listeners: new Set(), inFlight: null });

export function getSyncStatus(): SyncStatus {
  return st.status;
}

export function subscribeSyncStatus(fn: (s: SyncStatus) => void): () => void {
  st.listeners.add(fn);
  return () => st.listeners.delete(fn);
}

function setStatus(next: SyncStatus): void {
  st.status = next;
  for (const fn of st.listeners) fn(st.status);
}

/** UI 在「已配置但还没同步」时调用，让徽标从「未开启」过渡到「待同步」 */
export function markSyncIdle(): void {
  if (st.status.phase === "syncing") return;
  setStatus({ phase: "idle", at: st.status.at });
}

/** UI 在已有成功同步记录时恢复徽标，避免每次进入设置页都退回「待同步」 */
export function markSyncSynced(at: number | null): void {
  if (st.status.phase === "syncing" || st.status.phase === "error") return;
  setStatus({ phase: "ok", at });
}

export function markSyncOff(): void {
  if (st.status.phase === "syncing") return;
  setStatus({ phase: "off", at: st.status.at });
}

export interface SyncDeps {
  getState: () => SyncState | Promise<SyncState>;
  applyState: (s: SyncState) => void | Promise<void>;
}

export interface SyncOutcome {
  pulled: boolean;
  pushed: boolean;
  applied: MergeApplied | null;
  /** 本轮合并发现的冲突数（已按较新一侧自动保留） */
  conflicts?: number;
  /** 因退避策略被跳过（自动同步路径） */
  skipped?: boolean;
}

/** 失败退避：1m → 5m → 30m → 2h（按连续失败次数） */
export function backoffDelayMs(streak: number): number {
  const steps = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3600_000];
  return steps[Math.min(Math.max(streak - 1, 0), steps.length - 1)];
}

/** 跑一轮完整同步（拉 → 合并 → 推）。并发调用共享同一轮；manual 绕过退避。 */
export function runGistSync(
  deps: SyncDeps,
  opts: { manual?: boolean; githubAccess?: GitHubGistAccess; allowGistCreate?: boolean } = {},
): Promise<SyncOutcome> {
  if (st.inFlight) return st.inFlight;
  const task = runOnce(deps, opts).finally(() => {
    st.inFlight = null;
  });
  st.inFlight = task;
  return task;
}

async function runOnce(
  deps: SyncDeps,
  opts: { manual?: boolean; githubAccess?: GitHubGistAccess; allowGistCreate?: boolean },
): Promise<SyncOutcome> {
  const manual = opts.manual === true;
  const meta = await loadSyncMeta();
  const cfg = meta.gist;
  if (!cfg) throw new Error("还没配置跨端同步，打开「同步向导」看一眼就会");
  if (!cfg.pairCode || !isPairCodeWellFormed(cfg.pairCode)) {
    throw new Error("配对码还没就绪，在「自动同步」里生成一个，或粘贴另一台设备的配对码");
  }
  if (cfg.tokenSource !== "github-app" && !cfg.token) {
    throw new Error("还没配置 GitHub Token，打开「同步向导」看一眼就会");
  }
  if (opts.githubAccess && cfg.tokenSource !== "github-app") {
    throw new Error("当前同步配置不是 GitHub 登录授权，已停止自动迁移");
  }
  if (cfg.tokenSource === "github-app" && !opts.githubAccess) {
    throw new Error("GitHub 本机授权尚未就绪，请重新连接 GitHub");
  }
  if (!manual && cfg.backoffUntil && Date.now() < cfg.backoffUntil) {
    return { pulled: false, pushed: false, applied: null, skipped: true };
  }

  // GitHub 登录链路先做只读核验；计划 blocked 时不产生任何写请求。
  let activeGistId = cfg.gistId;
  let requiresBaseReset = false;
  if (opts.githubAccess) {
    const plan = await inspectGitHubGistMigration({
      cfg,
      access: opts.githubAccess,
      allowCreate: opts.allowGistCreate === true,
    });
    if (plan.kind === "blocked") throw new Error(plan.reason);
    activeGistId = plan.targetGistId;
    requiresBaseReset = plan.requiresBaseReset;
  }
  const runCfg: SyncGistConfig = { ...cfg, token: opts.githubAccess?.accessToken ?? cfg.token, gistId: activeGistId };

  setStatus({ phase: "syncing", at: Date.now(), message: "正在同步…" });
  try {
    // 1) 拉取远端并合并
    let pulled = false;
    let applied: MergeApplied | null = null;
    let conflicts = 0;
    let remoteFiles: string[] | undefined;
    let remoteRevision: string | null = null;

    let remote = null as Awaited<ReturnType<typeof gistPull>> | null;
    if (activeGistId) {
      try {
        remote = await gistPull(runCfg);
      } catch (e) {
        // 手工 Token 链路允许在旧站被删后重新发现；GitHub 登录链路必须停在只读核验结果上。
        if (opts.githubAccess || !/找不到同步仓库/.test((e as Error).message)) throw e;
      }
    }
    let parsed = remote ? await parseEnvelopeWithCode(remote.text, runCfg.pairCode) : null;

    // 手工 Token 链路保留原有发现/认领；认领先不落库，成功写回后才提交活动目标。
    const adopt = async (id: string): Promise<boolean> => {
      try {
        const r = await gistPull({ ...runCfg, gistId: id });
        if (!r) return false;
        const p = await parseEnvelopeWithCode(r.text, runCfg.pairCode);
        remote = r;
        parsed = p;
        activeGistId = id;
        requiresBaseReset = true;
        return true;
      } catch {
        return false;
      }
    };
    if (!opts.githubAccess) {
      const candidates = await gistFind(runCfg).catch((): GistCandidate[] => []);
      if (!remote) {
        for (const cand of candidates) {
          if (cand.id === activeGistId) continue;
          if (await adopt(cand.id)) break;
        }
      } else {
        const ownTagged = candidates.find((c) => c.id === activeGistId)?.exact ?? false;
        const exactBetter = candidates.find((c) => c.exact && c.id !== activeGistId && c.updatedAt > remote!.revision);
        if (exactBetter) {
          await adopt(exactBetter.id);
        } else if (!ownTagged) {
          for (const cand of candidates) {
            if (cand.id === activeGistId) continue;
            if (await adopt(cand.id)) break;
          }
        }
      }
    }

    let pendingBase: SyncMeta["base"] | undefined;
    let pendingTombstones: SyncMeta["tombstones"] | undefined;
    if (remote && parsed) {
      remoteFiles = remote.fileNames;
      remoteRevision = remote.revision;
      const { envelope, payload } = parsed;
      if (envelope.deviceId !== meta.device.id) {
        const localState = await deps.getState();
        const sameBaseTarget = !requiresBaseReset && (
          meta.baseGistId === activeGistId || (meta.baseGistId === undefined && activeGistId === cfg.gistId)
        );
        const res = mergeSync({
          local: localState,
          remote: payload,
          meta: {
            base: sameBaseTarget ? meta.base : null,
            lastSyncAt: sameBaseTarget ? meta.lastSyncAt : null,
            localDeviceId: meta.device.id,
            remoteDeviceId: payload.deviceId,
            tombstones: meta.tombstones,
            now: Date.now(),
          },
        });
        await writeSafetySnapshot(JSON.stringify({ state: localState, tombstones: meta.tombstones, at: Date.now() }));
        await deps.applyState(res.state);
        pendingBase = res.nextBase;
        pendingTombstones = res.nextTombstones;
        pulled = true;
        applied = res.applied;
        conflicts = res.conflicts.length;
      }
    }
    if (requiresBaseReset && pendingBase === undefined) {
      pendingBase = null;
      pendingTombstones = meta.tombstones;
    }
    const committedBaseGistId = pendingBase === undefined ? meta.baseGistId : activeGistId;

    // 2) 推送本端快照（内容与上轮相同则跳过；目标变化必须写一次）
    const fresh = await loadSyncMeta();
    const persisted = fresh.gist ?? cfg;
    const current: SyncGistConfig = { ...persisted, gistId: activeGistId };
    const transportCfg: SyncGistConfig = { ...current, token: runCfg.token };
    const payload = buildSyncPayload(await deps.getState(), {
      mode: "snapshot",
      deviceId: fresh.device.id,
      tombstones: fresh.tombstones,
    });
    const payloadHash = quickHash(payload);
    const baseCommit: Partial<SyncMeta> = pendingBase === undefined ? {} : {
      base: pendingBase,
      baseGistId: committedBaseGistId,
      tombstones: pendingTombstones ?? fresh.tombstones,
    };
    let pushed = false;
    if (requiresBaseReset || current.lastPushHash !== payloadHash || !current.gistId) {
      const envelope = await buildEncryptedEnvelope(payload, {
        deviceId: fresh.device.id,
        hlcString: hlcToString(hlcNow(null, fresh.device.id)),
        pairCode: current.pairCode,
        baseCursor: remoteRevision,
      });
      const res = await gistPush(transportCfg, serializeEnvelope(envelope), { existingFiles: remoteFiles });
      if (opts.githubAccess) {
        const check = await gistPull({ ...transportCfg, gistId: res.gistId });
        let verified: Awaited<ReturnType<typeof parseEnvelopeWithCode>> | null = null;
        try {
          verified = check ? await parseEnvelopeWithCode(check.text, current.pairCode) : null;
        } catch {
          // 写回内容无法解密或校验时同样视为未提交，保留旧活动配置。
        }
        if (!verified || quickHash(verified.payload) !== payloadHash) {
          throw new Error("同步写回校验失败，未切换活动 Gist；旧配置与旧中转站仍保留");
        }
      }
      await saveSyncMeta({
        gist: { ...current, gistId: res.gistId, lastPushHash: payloadHash, failStreak: 0, backoffUntil: null, excludeGistIds: [] },
        lastSyncAt: Date.now(),
        ...baseCommit,
      }, { strict: true });
      pushed = true;
    } else if (current.failStreak || current.backoffUntil) {
      await saveSyncMeta({
        gist: { ...current, failStreak: 0, backoffUntil: null },
        lastSyncAt: Date.now(),
        ...baseCommit,
      });
    } else {
      await saveSyncMeta({ lastSyncAt: Date.now(), ...baseCommit });
    }

    setStatus({
      phase: "ok",
      at: Date.now(),
      message: conflicts
        ? `同步完成 · ${conflicts} 处冲突按较新保留`
        : pushed || pulled
          ? "同步完成"
          : "已经是最新",
    });
    return { pulled, pushed, applied, conflicts };
  } catch (e) {
    const message = (e as Error).message || "同步失败";
    try {
      const streak = (cfg.failStreak ?? 0) + 1;
      await saveSyncMeta({ gist: { ...cfg, failStreak: streak, backoffUntil: Date.now() + backoffDelayMs(streak) } });
    } catch {
      /* 退避记录失败不阻碍报错 */
    }
    setStatus({ phase: "error", at: Date.now(), message });
    throw e;
  }
}
