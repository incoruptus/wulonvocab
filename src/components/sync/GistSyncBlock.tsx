"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { BookOpen, Cloud, Copy, GitFork, KeyRound, RefreshCw, RotateCcw } from "lucide-react";
import { loadGitHubAuth, getGitHubOAuthConfig, type GitHubAuthRecord } from "@/lib/githubOAuth";
import { loadSyncMeta, saveSyncMeta } from "@/lib/sync/meta";
import { generatePairCode, isPairCodeWellFormed, normalizePairCode } from "@/lib/sync/crypto";
import { ensureAccountKeyFile, recoverPairCodeFromAccount } from "@/lib/sync/accountKey";
import { markSyncIdle, markSyncOff, markSyncSynced, runGistSync, subscribeSyncStatus, type SyncStatus } from "@/lib/sync/engine";
import { githubGistAccessFromAuth, inspectGitHubGistMigration, type GitHubGistMigrationPlan } from "@/lib/sync/githubGist";
import { loadGitHubSyncOptions } from "@/lib/sync/githubSyncOptions";
import { syncDeps } from "@/components/sync/syncDeps";
import type { SyncMeta } from "@/lib/sync/types";
import { Button, IconButton } from "@/components/ui/button";
import { Input, SwitchRow } from "@/components/ui/field";
import { Badge, Card, CardTitle } from "@/components/ui/misc";
import { Dialog, DialogBody, DialogFooter, DialogHeader } from "@/components/ui/overlay";
import { formatDateTime } from "@/lib/utils";
import { SyncGuideDialog } from "@/components/sync/SyncGuideDialog";

const PHASE_META: Record<SyncStatus["phase"], { label: string; variant: "gray" | "blue" | "green" | "amber" }> = {
  off: { label: "未开启", variant: "gray" },
  idle: { label: "待同步", variant: "gray" },
  syncing: { label: "同步中…", variant: "blue" },
  ok: { label: "已同步", variant: "green" },
  error: { label: "需要处理", variant: "amber" },
};

interface MigrationDraft {
  plan: GitHubGistMigrationPlan;
  pairCode: string;
  allowCreate: boolean;
}

const PLAN_TITLE: Record<GitHubGistMigrationPlan["kind"], string> = {
  "reuse-current": "继续使用当前同步 Gist",
  "reuse-candidate": "认领现有同步 Gist",
  "create-new": "创建新的同步 Gist",
  blocked: "暂时无法切换",
};

/** 配对码、手工 Token 与 GitHub 本机授权共用的 Gist 配置卡。 */
export function GistSyncBlock() {
  const [meta, setMeta] = useState<SyncMeta | null>(null);
  const [auth, setAuth] = useState<GitHubAuthRecord | null>(null);
  const [checkedAt, setCheckedAt] = useState(0);
  const [tokenDraft, setTokenDraft] = useState("");
  const [codeDraft, setCodeDraft] = useState("");
  const [status, setStatus] = useState<SyncStatus>({ phase: "off", at: null });
  const [guideOpen, setGuideOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [confirm, setConfirm] = useState<null | { kind: "regen" | "newgist" }>(null);
  const [migration, setMigration] = useState<MigrationDraft | null>(null);

  const refresh = useCallback(async () => {
    const m = await loadSyncMeta();
    setMeta(m);
    setAuth(await loadGitHubAuth());
    setCheckedAt(Date.now());
    setTokenDraft(m.gist?.token ?? "");
    setCodeDraft(m.gist?.pairCode ?? "");
    return m;
  }, []);

  useEffect(() => {
    let alive = true;
    void loadSyncMeta().then(async (m) => {
      if (!alive) return;
      const localAuth = await loadGitHubAuth();
      if (!alive) return;
      setMeta(m);
      setAuth(localAuth);
      setCheckedAt(Date.now());
      setTokenDraft(m.gist?.token ?? "");
      setCodeDraft(m.gist?.pairCode ?? "");
    });
    const unsub = subscribeSyncStatus((s) => {
      setStatus(s);
      if (s.phase === "ok") void loadSyncMeta().then((m) => { if (alive) setMeta(m); });
    });
    return () => {
      alive = false;
      unsub();
    };
  }, []);

  const gist = meta?.gist ?? null;
  const githubMode = gist?.tokenSource === "github-app";
  const configured = Boolean(gist?.pairCode && isPairCodeWellFormed(gist.pairCode) && (githubMode || gist.token));
  const hasGistConfig = Boolean(gist);
  const authReady = Boolean(auth && (!auth.tokens.expiresAt || auth.tokens.expiresAt > checkedAt));

  useEffect(() => {
    if (!configured) {
      if (hasGistConfig) markSyncOff();
      return;
    }
    if (status.phase === "syncing" || status.phase === "error" || status.phase === "ok") return;
    if (meta?.lastSyncAt) markSyncSynced(meta.lastSyncAt);
    else markSyncIdle();
  }, [configured, hasGistConfig, status.phase, meta?.lastSyncAt]);

  /** 同步成功后维护账号密钥封装；失败不影响同步结果。 */
  const ensureAccountKeyAfterSync = useCallback(async () => {
    try {
      const latest = await loadSyncMeta();
      const cfg = latest.gist;
      if (!cfg || cfg.tokenSource !== "github-app" || !cfg.gistId || !cfg.pairCode) return;
      const config = getGitHubOAuthConfig();
      const localAuth = await loadGitHubAuth();
      if (!config || !localAuth) return;
      await ensureAccountKeyFile({
        cfg: { ...cfg, token: localAuth.tokens.accessToken },
        accessToken: localAuth.tokens.accessToken,
        tokenExchangeUrl: config.tokenExchangeUrl,
      });
    } catch {
      /* 账号密钥是增强路径，失败时保留手工配对码 */
    }
  }, []);

  const kick = useCallback(async (manual: boolean) => {
    if (manual) setBusy(true);
    try {
      const current = (await loadSyncMeta()).gist;
      const out = await runGistSync(syncDeps, { manual, ...await loadGitHubSyncOptions(current) });
      if (manual) {
        const parts: string[] = [];
        const a = out.applied;
        if (a) parts.push(`新增 ${a.booksAdded + a.entriesAdded} · 更新 ${a.booksUpdated + a.entriesUpdated} · 删除 ${a.booksDeleted + a.entriesDeleted}`);
        if (out.conflicts) parts.push(`${out.conflicts} 处冲突按较新保留`);
        toast.success(out.pulled || out.pushed ? "同步完成" : "已经是最新", { description: parts.join(" · ") || undefined });
      }
      void ensureAccountKeyAfterSync();
    } catch (e) {
      if (manual) toast.error(`同步失败：${(e as Error).message}`);
    } finally {
      if (manual) setBusy(false);
    }
  }, [ensureAccountKeyAfterSync]);

  const patchGist = async (patch: Partial<NonNullable<SyncMeta["gist"]>>) => {
    const m = await loadSyncMeta();
    const base = m.gist ?? { enabled: false, token: "", gistId: null, pairCode: "", lastPushHash: null };
    await saveSyncMeta({ gist: { ...base, ...patch } }, { strict: true });
    await refresh();
  };

  const prepareGitHub = async () => {
    setPreparing(true);
    try {
      const localAuth = await loadGitHubAuth();
      const access = githubGistAccessFromAuth(localAuth);
      const m = await loadSyncMeta();
      let pairCode = m.gist?.pairCode && isPairCodeWellFormed(m.gist.pairCode) ? m.gist.pairCode : "";
      if (!pairCode) {
        const config = getGitHubOAuthConfig();
        if (!config) throw new Error("尚未配置 GitHub 授权与令牌交换服务");
        try {
          const recovered = await recoverPairCodeFromAccount({
            accessToken: access.accessToken,
            tokenExchangeUrl: config.tokenExchangeUrl,
            excludeGistIds: m.gist?.excludeGistIds,
          });
          if (recovered) {
            pairCode = recovered.pairCode;
            const base = m.gist ?? { enabled: true, token: "", gistId: null, pairCode: "" };
            await saveSyncMeta({ gist: { ...base, enabled: true, pairCode: recovered.pairCode } }, { strict: false });
          }
        } catch (error) {
          throw new Error(`读取账号同步密钥失败：${(error as Error).message}。可稍后重试，或手动输入配对码`);
        }
      }
      if (!pairCode) pairCode = generatePairCode();
      const cfg = {
        enabled: true,
        token: m.gist?.token ?? "",
        tokenSource: "manual" as const,
        gistId: m.gist?.gistId ?? null,
        pairCode,
        excludeGistIds: m.gist?.excludeGistIds ?? [],
      };
      const plan = await inspectGitHubGistMigration({ cfg, access, allowCreate: true });
      setMigration({ plan, pairCode, allowCreate: false });
    } catch (e) {
      toast.error(`无法检查 GitHub 同步：${(e as Error).message}`);
    } finally {
      setPreparing(false);
    }
  };

  const confirmMigration = async () => {
    if (!migration || migration.plan.kind === "blocked") return;
    if (migration.plan.kind === "create-new" && !migration.allowCreate) return;
    setPreparing(true);
    try {
      const m = await loadSyncMeta();
      const fallback = m.gist?.token && m.gist.tokenSource !== "github-app"
        ? { config: m.gist, base: m.base, baseGistId: m.baseGistId ?? null }
        : m.gistFallback ?? null;
      const next = {
        ...(m.gist ?? { enabled: true, token: "", gistId: null, pairCode: migration.pairCode }),
        enabled: true,
        tokenSource: "github-app" as const,
        pairCode: migration.pairCode,
        gistId: migration.plan.targetGistId,
        allowCreate: migration.allowCreate,
        lastPushHash: null,
        failStreak: 0,
        backoffUntil: null,
        excludeGistIds: migration.plan.kind === "create-new" ? [] : m.gist?.excludeGistIds ?? [],
      };
      await saveSyncMeta({ gist: next, base: null, baseGistId: null, gistFallback: fallback }, { strict: true });
      setMigration(null);
      await refresh();
      toast.success("已切换到 GitHub 登录授权，可立即同步或等待自动同步");
      void (async () => {
        try {
          const config = getGitHubOAuthConfig();
          const localAuth = await loadGitHubAuth();
          if (!config || !localAuth) return;
          await ensureAccountKeyFile({
            cfg: { ...next, token: localAuth.tokens.accessToken },
            accessToken: localAuth.tokens.accessToken,
            tokenExchangeUrl: config.tokenExchangeUrl,
          });
        } catch {
          /* 账号密钥是增强路径，失败时继续用手工配对码 */
        }
      })();
    } catch (e) {
      toast.error(`切换失败：${(e as Error).message}`);
    } finally {
      setPreparing(false);
    }
  };

  const rollbackToManual = async () => {
    const m = await loadSyncMeta();
    if (!m.gistFallback) return;
    setPreparing(true);
    try {
      await saveSyncMeta({
        gist: { ...m.gistFallback.config, enabled: m.gist?.enabled ?? false },
        base: m.gistFallback.base,
        baseGistId: m.gistFallback.baseGistId ?? null,
      }, { strict: true });
      await refresh();
      toast.success("已恢复切换前的手工 Token 与中转站配置");
    } catch (e) {
      toast.error(`回退失败：${(e as Error).message}`);
    } finally {
      setPreparing(false);
    }
  };

  const copyCode = async () => {
    if (!codeDraft) return;
    try {
      await navigator.clipboard.writeText(codeDraft);
      toast.success("配对码已复制，发给要同步的设备就行（有几台发几台）");
    } catch {
      toast.info("复制失败，请手动选中复制");
    }
  };

  const statusMeta = PHASE_META[status.phase];

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Cloud className="size-4 text-gray-800" />
          <span className="t-label-13 font-medium text-gray-1000">GitHub 自动同步</span>
          <Badge variant={statusMeta.variant} size="sm">{statusMeta.label}</Badge>
          <span className="t-label-12 text-gray-700">
            {status.phase === "error" && status.message ? <span className="text-amber-900">{status.message}</span>
              : meta?.lastSyncAt ? `上次同步 ${formatDateTime(meta.lastSyncAt)}`
                : configured ? "还没有同步过" : null}
          </span>
          <div className="ml-auto">
            <Button variant="tertiary" size="sm" onClick={() => setGuideOpen(true)}><BookOpen className="size-3.5" /> 同步向导</Button>
          </div>
        </div>

        {!configured ? (
          <div className="rounded-lg bg-amber-700/10 p-2.5 t-label-12 text-amber-900">
            目前还没有配置好同步空间呢。你可以登录 GitHub 让系统自动创建或认领，也可以在下方手动填写配对码与 Token。所有内容在上传前都会先用同步密钥严密加密。
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-3 border-t border-gray-300 pt-3">
          <Button size="sm" onClick={() => void kick(true)} loading={busy || status.phase === "syncing"} disabled={!configured}>
            <RefreshCw className="size-3.5" /> 立即同步
          </Button>
          <span className="t-label-12 text-gray-700">
            {configured ? "点这里会立刻为你手动拉取并推送一次，平时交给自动同步在后台默默打理就好了。" : "配置完成后可手动同步。"}
          </span>
        </div>
      </Card>

      <Card className="space-y-4">
        <CardTitle desc="账号派生密钥或手工配对码负责锁定同一份加密空间，GitHub 授权负责跑腿读写，而 Gist 仓库则是密文实际落脚的地方。">同步空间</CardTitle>

        <div className={githubMode ? "space-y-4" : "grid gap-4 sm:grid-cols-2"}>
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              <KeyRound className="size-3.5 text-gray-800" />
              <span className="t-label-13 font-medium text-gray-900">配对码</span>
              {codeDraft ? isPairCodeWellFormed(codeDraft) ? null : <Badge variant="amber" size="sm">格式待确认</Badge> : <Badge variant="gray" size="sm">未设置</Badge>}
            </div>
            <div className="flex items-center gap-2">
              <Input value={codeDraft} onChange={(e) => setCodeDraft(e.target.value.toUpperCase())} onBlur={() => codeDraft && codeDraft !== gist?.pairCode && void patchGist({ pairCode: normalizePairCode(codeDraft) })} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" className="font-mono text-[13px] tracking-wide" />
              <IconButton label="复制配对码" onClick={() => void copyCode()} disabled={!codeDraft}><Copy className="size-3.5" /></IconButton>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <Button size="sm" variant="secondary" onClick={() => setConfirm({ kind: "regen" })}><RefreshCw className="size-3.5" /> 生成新码</Button>
              <span className="t-label-12 text-gray-700">同一串码配到每台设备</span>
            </div>
          </div>

          {githubMode ? (
            <div className="space-y-2 border-t border-gray-300 pt-3">
              <div className="flex items-center gap-1.5">
                <GitFork className="size-3.5 text-gray-800" />
                <span className="t-label-13 font-medium text-gray-900">GitHub 登录授权</span>
                <Badge variant={authReady ? "green" : "amber"} size="sm">{authReady ? "本机已授权" : "需要重新连接"}</Badge>
              </div>
              <p className="t-label-12 text-gray-700">{authReady ? `@${auth?.login} 已授权应用查找、认领或创建专属的同步 Gist。你的用户令牌只会安分地留在本机凭据库里。` : "本机授权已过期，请到 GitHub 身份页重新连接。"}</p>
              <SwitchRow label="没有中转站时自动创建" hint="这项开关默认是关着的。如果账号下已经有现成的同步 Gist，会先以只读方式核验并帮你认领回来。" checked={gist?.allowCreate === true} onCheckedChange={(v) => void patchGist({ allowCreate: v })} />
              {meta?.gistFallback ? <Button size="sm" variant="secondary" loading={preparing} onClick={() => void rollbackToManual()}><RotateCcw className="size-3.5" /> 恢复手工 Token 配置</Button> : null}
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <Cloud className="size-3.5 text-gray-800" />
                <span className="t-label-13 font-medium text-gray-900">GitHub Token</span>
                {gist?.token ? <Badge variant="green" size="sm">已保存</Badge> : <Badge variant="gray" size="sm">未设置</Badge>}
              </div>
              <div className="flex items-center gap-2">
                <Input type="password" value={tokenDraft} onChange={(e) => setTokenDraft(e.target.value)} placeholder="ghp_… 或 github_pat_…" className="font-mono text-[13px]" />
                <Button size="sm" variant="secondary" disabled={!tokenDraft || tokenDraft === gist?.token} onClick={() => void patchGist({ token: tokenDraft.trim() }).then(() => toast.success("Token 已保存（只留在这台设备）"))}>保存</Button>
              </div>
              <div className="t-label-12 text-gray-700">
                {gist?.gistId ? "这串 Token 只会留在这台设备上，专门用来读写下方指定的仓库。" : "第一次执行同步的时候，会在你的 GitHub 账号下自动创建一个私密的 secret Gist。"}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-gray-300 pt-3">
          <span className="t-label-12 inline-flex items-center gap-1 text-gray-700"><Cloud className="size-3.5" /> 存放位置</span>
          <span className="t-mono-12 text-gray-900">
            {gist?.gistId ? `${gist.gistId.slice(0, 8)}…${gist.gistId.slice(-4)}` : "尚未创建"}
          </span>
          {!githubMode && gist?.gistId ? (
            <button type="button" className="t-label-12 underline underline-offset-2 text-gray-700 hover:text-gray-1000" onClick={() => setConfirm({ kind: "newgist" })}>
              重新创建
            </button>
          ) : null}
          <span className="t-label-12 text-gray-700">
            {gist?.gistId ? "secret Gist，只通过应用读写。" : githubMode ? "首次同步会在账号下创建或认领。" : "知道链接的人仍可读到密文。"}
          </span>
        </div>

        {!githubMode && authReady ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-gray-300 pt-3">
            <GitFork className="size-4 text-gray-800" />
            <span className="t-label-12 text-gray-700">已连接 @{auth?.login}，可不再手工管理 Token 与 Gist。</span>
            <Button size="sm" variant="secondary" loading={preparing} onClick={() => void prepareGitHub()}>使用 GitHub 登录授权</Button>
          </div>
        ) : null}
      </Card>

      <Card>
        <SwitchRow label="自动同步" hint="打开应用后、切回前台时、恢复联网时以及常驻每满 30 分钟都会自动触发同步。除此之外，外观以外的设置改动也会立即同步到云端确认哟。" checked={Boolean(gist?.enabled)} onCheckedChange={(v) => void patchGist({ enabled: v })} />
      </Card>

      <SyncGuideDialog open={guideOpen} onOpenChange={setGuideOpen} />

      <Dialog open={Boolean(migration)} onOpenChange={(v) => !v && setMigration(null)}>
        <DialogHeader title={migration ? PLAN_TITLE[migration.plan.kind] : ""} desc="这一步只会安静地读取并验证现有的 Gist，绝对不会创建、修改或删除你云端的任何内容。" />
        <DialogBody className="space-y-3">
          {migration?.plan.kind === "blocked" ? <p className="t-label-13 text-amber-900">{migration.plan.reason}</p> : null}
          {migration && migration.plan.kind !== "blocked" && migration.plan.kind !== "create-new" ? (
            <div className="space-y-1 t-label-13 text-gray-800">
              <p>目标仓库：<span className="font-mono">{migration.plan.targetGistId}</span></p>
              <p>远端内容：{migration.plan.remoteStats.books} 本词库 · {migration.plan.remoteStats.entries} 个词条</p>
              <p>已经用当前的同步密钥顺利解开密文啦！确认切换后会先做一次稳妥的保守合并，随后推送到云端并核对写回的内容。</p>
            </div>
          ) : null}
          {migration?.plan.kind === "create-new" ? (
            <>
              <p className="t-label-13 text-gray-800">在当前账号下找了一圈，还没有发现能用这把密钥解开的中转站呢。只有把下面的开关打开并确认，下次同步时才会为你创建一个全新的加密 Gist。</p>
              <SwitchRow label="允许自动创建同步 Gist" hint="原有的旧 Gist 与旧 Token 都会完好地保留在原处，不会自作主张帮你删掉的。" checked={migration.allowCreate} onCheckedChange={(allowCreate) => setMigration({ ...migration, allowCreate })} />
            </>
          ) : null}
          {meta?.gist?.token && !githubMode ? <p className="t-label-12 text-gray-700">切换之前用过的手工 Token、中转站地址与基准快照都会留在本机备份好，什么时候想切回来都能随时恢复。</p> : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => setMigration(null)}>取消</Button>
          <Button loading={preparing} disabled={!migration || migration.plan.kind === "blocked" || (migration.plan.kind === "create-new" && !migration.allowCreate)} onClick={() => void confirmMigration()}>确认切换</Button>
        </DialogFooter>
      </Dialog>

      <Dialog open={Boolean(confirm)} onOpenChange={(v) => !v && setConfirm(null)}>
        <DialogHeader title={confirm?.kind === "regen" ? "生成新的配对码？" : "重新创建同步仓库？"} desc={confirm?.kind === "regen" ? "换了新码之后，其他设备也需要用这串新配对码重新对一下暗号才能继续同步，之前已经存好的旧内容是不会丢的哟。" : "这样做会在你的 GitHub 账号上新建一个 Gist 中转站。老的那个依然留在你的账号里不会被删掉，之后有空可以自己去清理。"} />
        <DialogBody>
          <p className="t-label-13 text-gray-800">{confirm?.kind === "regen" ? "确认之后就会生成一串全新的配对码并换下旧码。记得下次同步前，去你的其他设备上把这串新码粘贴进去哟。" : "确认之后会断开当前的仓库连接，等到下次同步时，就会在你的 GitHub 账号上重新创建一个新的 Gist 了。"}</p>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => setConfirm(null)}>取消</Button>
          <Button onClick={() => {
            const kind = confirm?.kind;
            setConfirm(null);
            if (kind === "regen") {
              const code = generatePairCode();
              void patchGist({ pairCode: code, lastPushHash: null }).then(() => toast.success("新配对码已生成，记得复制给每一台设备"));
            } else {
              const excludes = [...(gist?.excludeGistIds ?? []), ...(gist?.gistId ? [gist.gistId] : [])];
              void patchGist({ gistId: null, lastPushHash: null, excludeGistIds: excludes }).then(() => toast.success("下次同步会创建新的 Gist"));
            }
          }}>确认</Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}
