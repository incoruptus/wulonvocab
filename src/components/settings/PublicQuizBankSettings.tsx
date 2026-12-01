"use client";

import { useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useAppStore } from "@/lib/store";
import { useSyncCommit } from "@/components/app/useSyncCommit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Badge } from "@/components/ui/misc";
import { prefetchPublicQuizBank } from "@/lib/study/quizBank";
import { normalizePublicQuizBankUrl } from "@/lib/study/quizBankUrl";
import {
  customPublicQuizBankSettings,
  disabledPublicQuizBankSettings,
  OFFICIAL_PUBLIC_QUIZ_BANK_URL,
  officialPublicQuizBankSettings,
  resolvePublicQuizBank,
} from "@/lib/study/publicQuizBankProvider";
import {
  getPublicQuizBankStatus,
  publishPublicQuizBankStatus,
  subscribePublicQuizBankStatus,
  type PublicQuizBankStatus,
} from "@/lib/study/publicQuizBankCache";

const STATUS_LABEL: Record<PublicQuizBankStatus["state"], string> = {
  idle: "尚未检查",
  loading: "正在检查",
  ready: "已更新",
  cached: "缓存可用",
  error: "读取失败",
  off: "已停用",
};

/** 词库题库页与学习设置共用的公共源控件，避免两处语义漂移。 */
export function PublicQuizBankSettings() {
  const settings = useAppStore((s) => s.settings);
  const setSettings = useAppStore((s) => s.setSettings);
  const { pending, run } = useSyncCommit();
  const inputId = useId();
  const resolved = useMemo(() => resolvePublicQuizBank(settings), [settings]);
  const savedCustom = settings.customQuizBankUrl ?? (resolved.mode === "custom" ? settings.quizBankUrl ?? "" : "");
  const [customDraft, setCustomDraft] = useState(savedCustom);
  const [status, setStatus] = useState<PublicQuizBankStatus | null>(null);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setCustomDraft(savedCustom));
    return () => cancelAnimationFrame(raf);
  }, [savedCustom]);

  useEffect(() => {
    let alive = true;
    const sync = () => {
      void getPublicQuizBankStatus().then((next) => {
        if (alive) setStatus(next);
      });
    };
    const unsubscribe = subscribePublicQuizBankStatus(sync);
    sync();
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (resolved.mode === "off") {
      publishPublicQuizBankStatus({ url: "", state: "off", checkedAt: null });
    }
  }, [resolved.mode]);

  const activeStatus = status && (resolved.mode === "off" || status.url === resolved.url) ? status : null;
  const statusLabel = resolved.mode === "off"
    ? STATUS_LABEL.off
    : !resolved.url
      ? "地址无效"
      : STATUS_LABEL[activeStatus?.state ?? "idle"];

  const enableOfficial = () => {
    run(async () => {
      await setSettings(officialPublicQuizBankSettings(settings.customQuizBankUrl ?? customDraft));
      toast.success("已启用官方公共题库");
      void prefetchPublicQuizBank(OFFICIAL_PUBLIC_QUIZ_BANK_URL, { force: true });
      return true;
    });
  };

  const refresh = () => {
    const url = resolved.url;
    if (!url) return;
    run(async () => {
      const ok = await prefetchPublicQuizBank(url, { force: true });
      if (!ok) toast.error("更新失败，仍可使用本机缓存或本地题目");
      return true;
    });
  };

  const saveCustom = () => {
    const normalized = normalizePublicQuizBankUrl(customDraft);
    if (!normalized) {
      toast.error("自定义公共题库必须使用有效的 HTTPS 地址");
      return;
    }
    run(async () => {
      await setSettings(customPublicQuizBankSettings(normalized));
      toast.success("已启用自定义公共题库");
      void prefetchPublicQuizBank(normalized, { force: true });
      return true;
    });
  };

  const disable = () => {
    run(async () => {
      await setSettings(disabledPublicQuizBankSettings(settings.customQuizBankUrl ?? customDraft));
      toast.success("已停用公共题库，个人题与本地回退仍可使用");
      return true;
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <div className="t-label-13 font-medium text-gray-900">公共题库来源</div>
          <p className="t-label-12 text-gray-700">官方公共题库会在需要时按分片匿名读取，你也可以随时切换成自己的自定义地址，或者干脆把它停用。</p>
        </div>
        <Badge size="sm" variant={resolved.mode === "off" ? "gray" : "blue"}>{resolved.label}</Badge>
      </div>

      <div className="rounded-lg bg-background-200 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="t-label-13 font-medium text-gray-900">{statusLabel}</span>
          {resolved.url && resolved.mode !== "official" ? (
            <Button size="sm" variant="secondary" disabled={pending} onClick={refresh}>
              <RefreshCw className="size-3.5" /> 刷新题库
            </Button>
          ) : null}
        </div>
        {activeStatus?.questionCount !== undefined ? (
          <p className="t-label-12 mt-1.5 text-gray-700">
            {activeStatus.questionCount} 道题，覆盖 {activeStatus.wordCount ?? 0} 个词
          </p>
        ) : null}
        {activeStatus?.checkedAt ? (
          <p className="t-label-12 mt-1 text-gray-700">最近验证：{new Date(activeStatus.checkedAt).toLocaleString("zh-CN", { hour12: false })}</p>
        ) : null}
        {activeStatus?.error ? <p className="t-label-12 mt-1 text-red-900">{activeStatus.error}</p> : null}
        <p className="t-label-12 mt-2 break-all text-gray-700">{resolved.url ?? "当前不会读取公共题库"}</p>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button className="sm:flex-1" disabled={pending} onClick={enableOfficial}>
          {resolved.mode === "official" ? "刷新官方题库" : "一键启用官方题库"}
        </Button>
        <Button variant="secondary" disabled={pending || resolved.mode === "off"} onClick={disable}>停用公共题库</Button>
      </div>

      <div className="space-y-2 border-t border-gray-300 pt-3.5">
        <label htmlFor={inputId} className="t-label-13 block font-medium text-gray-900">自定义公共题库</label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id={inputId}
            type="url"
            value={customDraft}
            onChange={(event) => setCustomDraft(event.target.value)}
            placeholder="https://gist.githubusercontent.com/…/raw/…json"
          />
          <Button variant="secondary" disabled={pending || !customDraft.trim()} onClick={saveCustom}>保存并启用</Button>
        </div>
        <p className="t-label-12 text-gray-700">
          {savedCustom ? "你填写的自定义地址已经妥善存好啦，就算切回官方源或者暂时停用，这串地址也依然会为你留着。" : "同时支持单文件格式或 64 分片清单格式的公共题库，读取过程完全匿名，不会保存任何 GitHub 凭据。"}
        </p>
      </div>
    </div>
  );
}

/**
 * 词库题库页用的精简版：只显示当前公共题库状态与一键启用/刷新，
 * 完整配置（自定义地址、停用）集中在「我的 → 题库」。
 */
export function PublicQuizBankSummary({ showManageLink = true }: { showManageLink?: boolean }) {
  const settings = useAppStore((s) => s.settings);
  const setSettings = useAppStore((s) => s.setSettings);
  const { pending, run } = useSyncCommit();
  const resolved = useMemo(() => resolvePublicQuizBank(settings), [settings]);
  const [status, setStatus] = useState<PublicQuizBankStatus | null>(null);

  useEffect(() => {
    let alive = true;
    const sync = () => {
      void getPublicQuizBankStatus().then((next) => {
        if (alive) setStatus(next);
      });
    };
    const unsubscribe = subscribePublicQuizBankStatus(sync);
    sync();
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  const activeStatus = status && (resolved.mode === "off" || status.url === resolved.url) ? status : null;
  const statusText = resolved.mode === "off"
    ? "公共题库当前处于停用状态，平时学习时会直接调用你的个人题库与本地兜底题目。"
    : activeStatus?.state === "ready"
      ? `公共题库缓存已更新：当前共收录 ${activeStatus.questionCount ?? 0} 道题，覆盖了 ${activeStatus.wordCount ?? 0} 个单词。`
      : activeStatus?.state === "cached"
        ? activeStatus.error
          ? "更新失败，仍在使用本机缓存。"
          : "目前正在使用本机缓存的公共题，等连上网络之后会在后台悄悄通过条件请求检查更新。"
        : activeStatus?.state === "error"
          ? "最近一次联网读取没能成功，不过别担心，学习时会继续稳稳使用本机已有的缓存或本地题目。"
          : "尚未检查；学习时会按需读取。";

  const enableOfficial = () => {
    run(async () => {
      await setSettings(officialPublicQuizBankSettings(settings.customQuizBankUrl ?? ""));
      toast.success("已启用官方公共题库");
      void prefetchPublicQuizBank(OFFICIAL_PUBLIC_QUIZ_BANK_URL, { force: true });
      return true;
    });
  };

  const refresh = () => {
    const url = resolved.url;
    if (!url) return;
    run(async () => {
      const ok = await prefetchPublicQuizBank(url, { force: true });
      if (!ok) toast.error("更新失败，仍可使用本机缓存或本地题目");
      return true;
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="t-label-13 font-medium text-gray-900">公共题库</span>
        <Badge size="sm" variant={resolved.mode === "off" ? "gray" : "blue"}>{resolved.label}</Badge>
        {showManageLink ? (
          <Link href="/settings/quiz" className="ml-auto t-label-12 text-blue-900 hover:underline">去题库中心管理</Link>
        ) : null}
      </div>
      <p className="t-label-12 text-gray-700">{statusText}</p>
      <div className="flex flex-wrap items-center gap-2">
        {resolved.mode === "official" ? (
          <Button size="sm" variant="secondary" disabled={pending} onClick={refresh}>
            <RefreshCw className="size-3.5" /> 刷新官方题库
          </Button>
        ) : (
          <Button size="sm" disabled={pending} onClick={enableOfficial}>一键启用官方题库</Button>
        )}
        <span className="t-label-12 text-gray-700">题库与词库彼此独立，当两层题库同时启用时，会始终按照先个人、后公共的顺序为你供题。</span>
      </div>
    </div>
  );
}
