"use client";

import { useEffect, useRef, useState } from "react";
import { GitFork, LogOut } from "lucide-react";
import { toast } from "sonner";
import { useAppStore } from "@/lib/store";
import { githubAvatarUrl } from "@/lib/githubIdentity";
import {
  buildGitHubAuthorizationUrl,
  clearGitHubAuth,
  clearGitHubOAuthSession,
  completeGitHubAuthorization,
  createGitHubOAuthSession,
  getGitHubOAuthConfig,
  loadGitHubAuth,
  loadGitHubOAuthSession,
  parseGitHubAuthorizationCallback,
  saveGitHubOAuthSession,
  type GitHubAuthRecord,
} from "@/lib/githubOAuth";
import { SettingsShell } from "@/components/settings/SettingsShell";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Badge, Card, EmptyState } from "@/components/ui/misc";

export function GitHubIdentitySection() {
  const identity = useAppStore((state) => state.settings.githubIdentity);
  const connectIdentity = useAppStore((state) => state.connectGitHubIdentity);
  const updateDisplayName = useAppStore((state) => state.updateGitHubDisplayName);
  const disconnectIdentity = useAppStore((state) => state.disconnectGitHubIdentity);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [localAuth, setLocalAuth] = useState<GitHubAuthRecord | null>(null);
  const [checkedAt, setCheckedAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const identityRef = useRef(identity);
  const callbackTask = useRef<Promise<void> | null>(null);

  useEffect(() => {
    identityRef.current = identity;
  }, [identity]);

  useEffect(() => {
    let cancelled = false;
    const initialize = async () => {
      const config = getGitHubOAuthConfig();
      setConfigured(Boolean(config));
      setLocalAuth(await loadGitHubAuth());
      setCheckedAt(Date.now());
      const query = new URLSearchParams(window.location.search);
      if (!query.has("code") && !query.has("error") && !query.has("state") && !callbackTask.current) return;

      if (!callbackTask.current) {
        callbackTask.current = (async () => {
          const session = loadGitHubOAuthSession();
          const callback = parseGitHubAuthorizationCallback(window.location.search, session?.state ?? "");
          window.history.replaceState(null, "", window.location.pathname);
          clearGitHubOAuthSession();
          if (!session) throw new Error("授权会话已过期，请重新连接 GitHub");
          if (!callback.ok) throw new Error(callback.error);
          const verified = await completeGitHubAuthorization({
            session,
            code: callback.code,
            previousIdentity: identityRef.current,
          });
          setBusy(false);
          connectIdentity(verified);
        })();
      }

      setBusy(true);
      setError("");
      try {
        await callbackTask.current;
        if (cancelled) return;
        setLocalAuth(await loadGitHubAuth());
        setCheckedAt(Date.now());
        toast.success("GitHub 身份已连接");
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "GitHub 连接失败");
      } finally {
        if (!cancelled) setBusy(false);
      }
    };
    void initialize();
    return () => { cancelled = true; };
  }, [connectIdentity]);

  const startConnection = async () => {
    const config = getGitHubOAuthConfig();
    if (!config) {
      setError("尚未配置 GitHub 授权与令牌交换服务");
      return;
    }
    callbackTask.current = null;
    setBusy(true);
    setError("");
    try {
      const session = await createGitHubOAuthSession(config);
      saveGitHubOAuthSession(session);
      window.location.assign(await buildGitHubAuthorizationUrl(session));
    } catch (cause) {
      setBusy(false);
      setError(cause instanceof Error ? cause.message : "无法启动 GitHub 授权");
    }
  };

  const disconnect = async () => {
    setBusy(true);
    setError("");
    try {
      await clearGitHubAuth();
      disconnectIdentity();
      setLocalAuth(null);
      toast.success("已断开 GitHub 身份与本机授权");
    } catch {
      setError("本机授权清理失败，请重试");
    } finally {
      setBusy(false);
    }
  };

  const tokenExpired = Boolean(localAuth?.tokens.expiresAt && localAuth.tokens.expiresAt <= checkedAt + 60_000);

  return (
    <SettingsShell title="GitHub 身份" desc="连接后可用于贡献署名，并授权应用自动创建或认领同步 Gist。显示名可以修改，GitHub 数字 ID 与登录名只能来自验证后的账号。">
      <Card className="space-y-4">
        {identity ? (
          <div className="flex flex-col items-center gap-3 py-2 text-center" data-testid="github-profile">
            <span
              role="img"
              aria-label={`${identity.displayName} 的 GitHub 头像`}
              className="size-16 rounded-full bg-gray-200 bg-cover bg-center"
              style={{ backgroundImage: `url("${githubAvatarUrl(identity)}")` }}
            />
            <div className="min-w-0">
              <h2 className="t-h-20">{identity.displayName}</h2>
              <p className="t-label-13 mt-1 text-gray-700">{`@${identity.login} · GitHub ID ${identity.githubId}`}</p>
            </div>
            <Badge variant={!localAuth ? "gray" : tokenExpired ? "amber" : "green"}>
              {!localAuth ? "资料已同步 · 本机未授权" : tokenExpired ? "本机授权已过期" : "本机已授权"}
            </Badge>
            <p className="t-label-12 max-w-[52ch] text-gray-700">显示名用于贡献署名；GitHub 登录不授予本地管理员权限。</p>
          </div>
        ) : null}

        {error ? <p role="alert" className="rounded-lg bg-red-700/10 p-3 text-sm text-red-900">{error}</p> : null}

        {identity ? (
          <div className="space-y-4">
            <DisplayNameEditor
              key={identity.displayName}
              value={identity.displayName}
              busy={busy}
              onSave={(name) => {
                updateDisplayName(name);
                toast.success("显示名已保存");
              }}
            />
            <p className="t-label-12 text-gray-700">
              {localAuth
                ? tokenExpired
                  ? "本机授权已过期，下次同步前会自动刷新；刷新失败时请重新连接 GitHub。"
                  : "这台设备已保存授权，同步时会用它读取或写入 Gist；令牌不会随同步传播。"
                : "这里只同步了 GitHub 公开资料；要在本机自动同步，需要在这台设备连接一次 GitHub。"}
            </p>
            <div className="flex flex-wrap gap-2">
              {configured ? <Button variant="secondary" disabled={busy} onClick={() => void startConnection()}>{busy ? "连接中…" : "重新连接 GitHub"}</Button> : null}
              <Button variant="error" disabled={busy} onClick={() => void disconnect()}><LogOut className="size-3.5" /> 断开连接</Button>
            </div>
          </div>
        ) : (
          <EmptyState
            icon={<GitFork className="size-4" />}
            title="连接 GitHub"
            desc={configured === false ? "GitHub 授权与令牌交换服务尚未配置。当前仍可下载贡献包，应用不会伪装成已连接。" : "连接后只同步公开身份资料；访问令牌与刷新令牌仅保存在这台设备。"}
            action={
              <Button disabled={busy || configured === null || configured === false} onClick={() => void startConnection()}>
                <GitFork className="size-4" /> {busy ? "连接中…" : "连接 GitHub"}
              </Button>
            }
          />
        )}
      </Card>

      <Card className="space-y-2">
        <h2 className="t-h-16">登录与同步</h2>
        <p className="t-label-13 text-gray-800">连接后，跨端同步页会先只读检查现有同步 Gist，再在你确认后切换。旧 Gist 与旧 Token 不会自动删除，学习数据不会重置。</p>
        <p className="t-label-13 text-gray-800">新设备登录 GitHub 后会优先用账号派生密钥自动认领同一份加密工作区；手工配对码仅作为回退。自动迁移会先验证旧数据可解密，再切换同步入口。</p>
      </Card>

      <Card className="space-y-2">
        <h2 className="t-h-16">身份与令牌边界</h2>
        <p className="t-label-13 text-gray-800">网页授权使用随机 state 与 S256 PKCE。Client Secret 只由极轻令牌交换服务保管，浏览器不读取，也不写入同步包、备份或公共题包。</p>
        <p className="t-label-13 text-gray-800">访问令牌与刷新令牌保存在独立本机凭据库。应用只直接请求 GitHub 公开资料，不在学习过程中查询 Issue 或 PR。</p>
        <p className="t-label-13 text-gray-800">逐题上传与公共状态回传仍未开放。公共仓库与 CODEOWNERS 仍决定真实管理权限。</p>
      </Card>
    </SettingsShell>
  );
}

/** 草稿以当前显示名为键；身份资料从同步更新时自然重建，避免在 effect 里回写 state。 */
function DisplayNameEditor({ value, busy, onSave }: { value: string; busy: boolean; onSave: (name: string) => void }) {
  const [draft, setDraft] = useState(value);
  const next = draft.trim();
  return (
    <Field label="显示名" htmlFor="github-display-name" hint="随应用设置同步，并用于未来的公共贡献署名；不是身份验证凭据。">
      <div id="github-display-name-control" className="flex flex-wrap gap-2">
        <Input id="github-display-name" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={80} className="min-w-0 flex-1" />
        <Button variant="secondary" disabled={busy || !next || next === value} onClick={() => onSave(next)}>保存显示名</Button>
      </div>
    </Field>
  );
}
