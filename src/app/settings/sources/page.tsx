"use client";

import { toast } from "sonner";
import { Plus } from "lucide-react";
import type { LookupKind } from "@/lib/types";
import { useAppStore } from "@/lib/store";
import { SettingsShell } from "@/components/settings/SettingsShell";
import { SourceEditor } from "@/components/settings/SourceEditor";
import { Button } from "@/components/ui/button";

export default function SourcesSettingsPage() {
  const sources = useAppStore((s) => s.lookupSources);
  const addSource = useAppStore((s) => s.addLookupSource);
  return (
    <SettingsShell title="检索数据源" desc="查一个词可以同时派多个数据源出去搜集情报，拿回来的结果会按来源分好组等你挑选。这里的开关和配置都会跟着跨端同步，至于 API 密钥则只会严密地锁在本机。">
      <div className="space-y-3">
        {sources.map((source) => (
          <SourceEditor key={source.id} source={source} removable={!["freedict", "localdict", "ai", "http"].includes(source.id)} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { kind: "http", label: "自定义 HTTP API" },
            { kind: "ai", label: "AI 数据源" },
          ] as { kind: LookupKind; label: string }[]
        ).map((opt) => (
          <Button
            key={opt.kind}
            variant="secondary"
            size="sm"
            onClick={() => {
              addSource({
                kind: opt.kind,
                label: opt.label,
                enabled: false,
                config:
                  opt.kind === "ai"
                    ? { baseUrl: "", model: "", language: "中文" }
                    : { urlTemplate: "", method: "GET", resultPath: "", mapping: "{}" },
              });
              toast.success("已添加数据源，请填写配置并启用");
            }}
          >
            <Plus className="size-3.5" /> {opt.label}
          </Button>
        ))}
      </div>
    </SettingsShell>
  );
}
