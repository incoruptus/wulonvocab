"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { GitFork } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { githubAvatarUrl } from "@/lib/githubIdentity";
import { loadGitHubAuth, type GitHubAuthRecord } from "@/lib/githubOAuth";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/misc";

/**
 * 「我的」页账号头部：头像、显示名与本机授权状态。
 * 身份资料随同步传播；本机授权只代表这台设备可以直接读写同步 Gist。
 */
export function ProfileHeader() {
  const identity = useAppStore((s) => s.settings.githubIdentity);
  const [localAuth, setLocalAuth] = useState<GitHubAuthRecord | null>(null);
  const [checkedAt, setCheckedAt] = useState(0);

  useEffect(() => {
    let alive = true;
    void loadGitHubAuth().then((auth) => {
      if (!alive) return;
      setLocalAuth(auth);
      setCheckedAt(Date.now());
    });
    return () => {
      alive = false;
    };
  }, []);

  const tokenExpired = Boolean(localAuth?.tokens.expiresAt && localAuth.tokens.expiresAt <= checkedAt + 60_000);

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-4">
        {identity ? (
          <span
            role="img"
            aria-label={`${identity.displayName} 的 GitHub 头像`}
            className="size-14 shrink-0 rounded-full bg-gray-200 bg-cover bg-center sm:size-16"
            style={{ backgroundImage: `url("${githubAvatarUrl(identity)}")` }}
          />
        ) : (
          <span className="grid size-14 shrink-0 place-items-center rounded-full bg-gray-100 text-gray-900 sm:size-16">
            <GitFork className="size-6" />
          </span>
        )}
        <div className="min-w-0 flex-1 basis-52">
          {identity ? (
            <>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h2 className="t-h-20 truncate">{identity.displayName}</h2>
                <Badge variant={!localAuth ? "gray" : tokenExpired ? "amber" : "green"} size="sm">
                  {!localAuth ? "资料已同步 · 本机未授权" : tokenExpired ? "本机授权已过期" : "本机已授权"}
                </Badge>
              </div>
              <p className="t-label-13 mt-1 text-gray-700">@{identity.login} · GitHub ID {identity.githubId}</p>
              <p className="t-label-12 mt-1 text-gray-700">
                {localAuth
                  ? tokenExpired
                    ? "本机授权已经过期了呢，不过下次同步前会自动尝试为你刷新。要是刷新没能成功，再劳烦你手动重新连接一下吧。"
                    : "这台设备已经妥善保存了授权，接下来的多设备自动同步都会直接用它来跑腿。"
                  : "你的公开身份资料已经跟着同步过来啦，不过这台设备本身还没有连接过 GitHub。先连接一次授权，它才能直接为你读写同步空间哟。"}
              </p>
            </>
          ) : (
            <>
              <h2 className="t-h-20">未连接 GitHub</h2>
              <p className="t-label-13 mt-1 max-w-[60ch] text-gray-800">
                不登录账号也能在本地完整使用所有词库与学习功能。登录 GitHub 之后，则可以在多台设备之间自动对齐同一份加密空间。
              </p>
            </>
          )}
        </div>
        <Link href="/settings/identity" className="w-full shrink-0 sm:w-auto">
          <Button variant={identity ? "secondary" : "default"} size="sm" className="w-full sm:w-auto">
            <GitFork className="size-3.5" /> {identity ? "管理账号" : "连接 GitHub"}
          </Button>
        </Link>
      </div>
    </Card>
  );
}
