"use client";

import { cloneElement, isValidElement, useEffect, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { ExternalLink, RefreshCw, Trash2, Wifi } from "lucide-react";
import type { LookupKind, LookupSourceConfig } from "@/lib/types";
import { runLookup } from "@/lib/lookup";
import {
  CUSTOM_PROVIDER_ID,
  PROVIDER_PRESETS,
  fetchModelList,
  matchProviderId,
  probeConnection,
  probeHint,
  type FetchedModel,
} from "@/lib/ai/providers";
import { defaultSchema } from "@/lib/presets";
import { useAppStore } from "@/lib/store";
import { Button, IconButton } from "@/components/ui/button";
import { Input, SwitchRow, Textarea } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Combobox } from "@/components/ui/combobox";
import { useSyncCommit } from "@/components/app/useSyncCommit";
import { Badge } from "@/components/ui/misc";
import { cx } from "@/lib/utils";
import { loadSourceCredentials, saveSourceCredentials, type SourceCredentials } from "@/lib/credentials";

/* ---------------- 数据源编辑器 ---------------- */

export function SourceEditor({ source, removable }: { source: LookupSourceConfig; removable: boolean }) {
  const updateSource = useAppStore((s) => s.updateLookupSource);
  const removeSource = useAppStore((s) => s.removeLookupSource);
  const dictionaries = useAppStore((s) => s.dictionaries);
  const { pending: syncPending, run: runSync } = useSyncCommit();
  const [testWord, setTestWord] = useState("abandon");
  const [testing, setTesting] = useState(false);
  const [providerId, setProviderId] = useState(() => matchProviderId(source.config.baseUrl));
  const [models, setModels] = useState<FetchedModel[] | null>(null);
  const [modelsBusy, setModelsBusy] = useState(false);
  const [probe, setProbe] = useState<{ busy: boolean; ok?: boolean; text?: string }>({ busy: false });
  const [credentials, setCredentials] = useState<SourceCredentials>({});
  const runtimeSource = { ...source, config: { ...source.config, ...credentials } };

  useEffect(() => {
    let alive = true;
    void loadSourceCredentials(source.id).then((stored) => {
      if (alive) setCredentials(stored);
    }).catch(() => {
      if (alive) toast.error("本机凭据读取失败，请重新打开此页");
    });
    return () => { alive = false; };
  }, [source.id]);

  const updateCredential = (key: string, value: string) => {
    const next = { ...credentials, [key]: value };
    setCredentials(next);
    void saveSourceCredentials(source.id, next).catch(() => toast.error("凭据保存失败，请重试"));
  };

  const modelOptions = useMemo(
    () =>
      (models ?? []).map((m) => ({
        value: m.id,
        label: m.id,
        badge: [m.vision ? "视觉" : "", m.free ? "免费" : "", m.contextK ? `${m.contextK}K` : ""]
          .filter(Boolean)
          .join(" · "),
      })),
    [models],
  );

  const activePreset = PROVIDER_PRESETS.find((p) => p.id === providerId);

  /** 服务商一键填充：只写 Base URL / 模型 / 视觉模型默认值，不动 Key 与自定义内容 */
  const applyPreset = (id: string) => {
    setProviderId(id);
    const preset = PROVIDER_PRESETS.find((p) => p.id === id);
    if (!preset) return; // 自定义：保留现有填写
    updateSource(source.id, {
      config: {
        baseUrl: preset.baseUrl,
        model: preset.models.fast,
        ...(preset.models.vision ? { visionModel: preset.models.vision } : {}),
      },
    });
    setModels(null);
    toast.success(`已经帮你按「${preset.label}」的预设填好地址啦，只要把你的 API Key 粘贴进来就能直接用。`);
  };

  const pullModels = async () => {
    if (!activePreset) {
      toast.error("自定义服务商没有现成的模型清单可以选，直接在框里手填你要用的模型名称就好了。");
      return;
    }
    setModelsBusy(true);
    const t = toast.loading("正在拉取模型列表…");
    try {
      const list = await fetchModelList(activePreset, runtimeSource.config.apiKey ?? "");
      setModels(list);
      toast.success(`拉取到 ${list.length} 个模型`, { id: t, description: "带「视觉」标注的模型可用于图片识别" });
    } catch (e) {
      toast.error(`拉取失败：${(e as Error).message}`, {
        id: t,
        description: "这家服务商可能没有开放 /models 模型列表接口，请直接手动输入模型名称吧。",
      });
    } finally {
      setModelsBusy(false);
    }
  };

  const runProbe = async () => {
    setProbe({ busy: true });
    try {
      const r = await probeConnection(runtimeSource.config.baseUrl ?? "", runtimeSource.config.apiKey ?? "", runtimeSource.config.model ?? "");
      const hint = r.ok ? "" : probeHint(r.status);
      setProbe({ busy: false, ok: r.ok, text: r.ok ? `连接成功 · ${r.latencyMs}ms` : `${r.status}${hint ? ` · ${hint}` : ""}` });
      if (r.ok) toast.success(`连接成功（${r.latencyMs}ms）`);
      else toast.error(`连接失败：${r.status}${hint ? ` · ${hint}` : ""}`);
    } catch (e) {
      setProbe({ busy: false, ok: false, text: (e as Error).message });
      toast.error((e as Error).message);
    }
  };

  const kindLabel: Record<LookupKind, string> = {
    freedict: "免费 · 无需配置",
    zerodict: "零配置 · 中英",
    localdict: "本地词库",
    youdao: "完整中文 · 需代理",
    ai: "OpenAI 兼容接口",
    http: "自定义接口",
  };

  const test = async () => {
    setTesting(true);
    const t = toast.loading("正在测试…");
    try {
      const schema = useAppStore.getState().books[0]?.schema ?? defaultSchema();
      const res = await runLookup(testWord.trim(), [{ ...runtimeSource, enabled: true }], schema, {
        localDictIds: dictionaries.map((d) => d.id),
      });
      const r = res[0];
      if (r?.ok) {
        toast.success(`连接测试非常顺利：耗时 ${r.tookMs}ms，成功带回了 ${Object.keys(r.draft?.values ?? {}).length} 个字段的数据！`, { id: t });
      } else {
        toast.error(`测试失败：${r?.error ?? "无结果"}`, { id: t });
      }
    } catch (e) {
      toast.error(`测试失败：${(e as Error).message}`, { id: t });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="rounded-xl bg-background-200 p-3 shadow-geist-border">
      <div className="flex items-center gap-2">
        <span className="t-label-14 flex-1 font-medium">{source.label}</span>
        <Badge variant="gray" size="sm">
          {kindLabel[source.kind]}
        </Badge>
        <SwitchRow
          label=""
          ariaLabel="启用此数据源"
          checked={source.enabled}
          loading={syncPending}
          disabled={syncPending}
          onCheckedChange={(v) => runSync(() => updateSource(source.id, { enabled: v }))}
        />
        {removable ? (
          <IconButton label="移除数据源" size="sm" className="text-gray-800 hover:text-red-900" onClick={() => removeSource(source.id)}>
            <Trash2 className="size-3.5" />
          </IconButton>
        ) : null}
      </div>

      {source.enabled ? (
        <div className="mt-3 space-y-2.5">
          {source.kind === "freedict" ? (
            <p className="t-label-12 text-gray-800">
              dictionaryapi.dev：这个开源接口已经好几年没有维护更新了，平时连接也是时好时坏的（所以默认帮你关掉啦）。更推荐改用旁边的「网络综合词典」或者内置的离线词库哟。
            </p>
          ) : null}

          {source.kind === "zerodict" ? (
            <p className="t-label-12 text-gray-800">
              零配置的综合词源组合：由 freedictionaryapi.com 负责提供音标、英英释义、例句、近反义词和词形变化，再搭配 MyMemory 提供中文释义（每天大约有 5,000 词的免费额度）。两边都不需要注册账号，也不用填任何 Key，开箱即用。
            </p>
          ) : null}

          {source.kind === "youdao" ? (
            <div className="space-y-2.5">
              <Labeled label="代理地址前缀（如果地址里包含 {url} 占位符，会自动替换成编码后的目标地址，没有的话就会直接拼接在前缀后面）">
                <Input
                  value={source.config.proxyPrefix ?? ""}
                  onChange={(e) => updateSource(source.id, { config: { proxyPrefix: e.target.value } })}
                  placeholder="https://your-proxy.example/?url="
                  className="t-mono-13"
                />
              </Labeled>
              <p className="t-label-12 text-gray-800">
                有道词典的网页接口由于跨域限制不允许浏览器直接访问，所以需要填一个中转代理地址才能联通（自己顺手搭一个或者找个现成的都可以）。不过它的单词发音音频（dictvoice）是不需要代理就能直接播放的哟。
              </p>
            </div>
          ) : null}

          {source.kind === "localdict" ? (
            <p className="t-label-12 text-gray-800">
              使用「本地词库」区域导入的词典（{dictionaries.length} 部已就绪）。导入 ECDICT 后，音标 / 释义 / 词形变化 / 考纲标签会自动排进对应字段。
            </p>
          ) : null}

          {source.kind === "ai" ? (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <Labeled label="服务商（一键填充）">
                  <Select
                    value={providerId}
                    onValueChange={applyPreset}
                    options={[
                      ...PROVIDER_PRESETS.map((p) => ({ value: p.id, label: p.label })),
                      { value: CUSTOM_PROVIDER_ID, label: "自定义（OpenAI 兼容）" },
                    ]}
                  />
                </Labeled>
                <Labeled label="API Base URL">
                  <Input
                    value={source.config.baseUrl ?? ""}
                    onChange={(e) => {
                      updateSource(source.id, { config: { baseUrl: e.target.value } });
                      setProviderId(matchProviderId(e.target.value));
                    }}
                    placeholder="https://api.deepseek.com/v1"
                    className="t-mono-13"
                  />
                </Labeled>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <Labeled label="模型">
                  <Combobox
                    value={source.config.model ?? ""}
                    onValueChange={(v) => updateSource(source.id, { config: { model: v } })}
                    options={modelOptions}
                    allowCustom
                    loading={modelsBusy}
                    placeholder="deepseek-chat / gpt-4o-mini …"
                    searchPlaceholder={models ? "搜索模型…" : "输入模型名（或先拉取列表）"}
                    emptyText="没有匹配的模型，回车直接使用输入的名字"
                    className="t-mono-13"
                  />
                  {models ? (
                    <div className="t-label-12 mt-1 text-gray-700">
                      已拉取 {models.length} 个模型，可搜索；标「视觉」的能看图
                    </div>
                  ) : null}
                </Labeled>
                <Labeled label="API Key（只保存在本机）">
                  <Input
                    type="password"
                    value={credentials.apiKey ?? ""}
                    onChange={(e) => updateCredential("apiKey", e.target.value)}
                    placeholder={activePreset?.keyHint ?? "sk-…（仅保存在本机）"}
                  />
                </Labeled>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="secondary" loading={modelsBusy} onClick={pullModels}>
                  <RefreshCw className="size-3.5" /> 拉取模型列表
                </Button>
                <Button size="sm" variant="secondary" loading={probe.busy} onClick={runProbe}>
                  <Wifi className="size-3.5" /> 测连接（只发 1 个 token）
                </Button>
                {activePreset?.createKeyUrl ? (
                  <a
                    href={activePreset.createKeyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="t-label-12 inline-flex items-center gap-1 text-blue-900 hover:underline"
                  >
                    获取 Key <ExternalLink className="size-3" />
                  </a>
                ) : null}
                {!probe.busy && probe.text ? (
                  <span className={cx("t-label-12", probe.ok ? "text-green-900" : "text-red-900")}>
                    {probe.ok ? "✓ " : "✗ "}
                    {probe.text}
                  </span>
                ) : null}
              </div>
              {activePreset?.note ? <p className="t-label-12 text-gray-700">{activePreset.note}</p> : null}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <Labeled label="视觉模型（选填，专门在导入单词表照片或扫描件的时候派上用场）">
                  <Input
                    value={source.config.visionModel ?? ""}
                    onChange={(e) => updateSource(source.id, { config: { visionModel: e.target.value } })}
                    placeholder={activePreset?.models.vision ?? "如 glm-4v-flash"}
                    className="t-mono-13"
                  />
                </Labeled>
                <Labeled label="释义语言">
                  <Input
                    value={source.config.language ?? "中文"}
                    onChange={(e) => updateSource(source.id, { config: { language: e.target.value } })}
                  />
                </Labeled>
              </div>
              <Labeled label="补充要求（可选）">
                <Textarea
                  rows={2}
                  value={source.config.extraPrompt ?? ""}
                  onChange={(e) => updateSource(source.id, { config: { extraPrompt: e.target.value } })}
                  placeholder="例如：面向考研，侧重熟词僻义与真题例句"
                  className="text-[13px]"
                />
              </Labeled>
            </div>
          ) : null}

          {source.kind === "http" ? (
            <div className="space-y-2.5">
              <Labeled label="URL 模板（用 {word} 占位）">
                <Input
                  value={source.config.urlTemplate ?? ""}
                  onChange={(e) => updateSource(source.id, { config: { urlTemplate: e.target.value } })}
                  placeholder="https://api.example.com/dict?q={word}"
                  className="t-mono-13"
                />
              </Labeled>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <Labeled label="请求方法">
                  <Select
                    value={source.config.method ?? "GET"}
                    onValueChange={(v) => updateSource(source.id, { config: { method: v } })}
                    options={[
                      { value: "GET", label: "GET" },
                      { value: "POST", label: "POST" },
                    ]}
                  />
                </Labeled>
                <Labeled label="结果路径（可选，点号取值）">
                  <Input
                    value={source.config.resultPath ?? ""}
                    onChange={(e) => updateSource(source.id, { config: { resultPath: e.target.value } })}
                    placeholder="data.entry / items[0]"
                    className="t-mono-13"
                  />
                </Labeled>
              </div>
              <Labeled label="请求头（JSON，可放 Authorization）">
                <Textarea
                  rows={2}
                  value={credentials.headers ?? ""}
                  onChange={(e) => updateCredential("headers", e.target.value)}
                  placeholder={"{}"}
                  className="t-mono-13"
                />
              </Labeled>
              <Labeled label="字段对照（JSON：字段名 → 返回内容里的位置；$ 代表整个返回）">
                <Textarea
                  rows={3}
                  value={source.config.mapping ?? "{}"}
                  onChange={(e) => updateSource(source.id, { config: { mapping: e.target.value } })}
                  placeholder={'{ "phonetic": "entry.ipa", "senses": "$.entry.senses" }'}
                  className="t-mono-13"
                />
              </Labeled>
            </div>
          ) : null}

          <div className="flex items-center gap-2">
            <Input value={testWord} onChange={(e) => setTestWord(e.target.value)} className="h-8 w-40 text-[13px]" placeholder="测试单词" />
            <Button size="sm" variant="secondary" loading={testing} onClick={test}>
              <RefreshCw className="size-3.5" /> 测试
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  const id = useId();
  const control =
    isValidElement(children) && !(children.props as { id?: string }).id
      ? cloneElement(children as React.ReactElement<{ id?: string }>, { id })
      : children;
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="t-label-12 block text-gray-800">
        {label}
      </label>
      {control}
    </div>
  );
}
