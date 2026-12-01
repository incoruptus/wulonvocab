"use client";

import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { SettingsShell } from "@/components/settings/SettingsShell";
import { AcknowledgmentsDialog } from "@/components/app/Acknowledgments";
import { PrinciplesAccordion } from "@/components/settings/PrinciplesAccordion";
import { Card, CardTitle } from "@/components/ui/misc";
import pkg from "../../../../package.json";

export default function AboutSettingsPage() {
  const [ackOpen, setAckOpen] = useState(false);
  return (
    <SettingsShell title="关于">
      <Card className="space-y-3">
        <CardTitle desc={`版本 ${pkg.version} · 来自 Caddy Wulon · 乌龙罐`}>WulonVocab（乌龙单词）</CardTitle>
        <p className="t-label-13 text-gray-800">
          WulonVocab 是一个专注本地的个人词汇工坊。没有多余的后台打扰，数据随身随心，随时随地！在这里把词库整理成顺眼的样子，跟着算法踏实积累掌握证据，最后把它们排成一本能拿在手里的书……今天也请愉快地背单词吧！
        </p>
        <div className="flex flex-wrap items-center gap-3 border-t border-gray-300 pt-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- 静态导出 + 外链头像，刻意使用原生 img */}
          <img
            src="https://github.com/incoruptus.png"
            alt="Caddy Wulon 的头像"
            width={36}
            height={36}
            className="size-9 shrink-0 rounded-full bg-gray-100 shadow-geist-border"
          />
          <div className="min-w-0">
            <div className="t-label-13 text-gray-1000">@incoruptus</div>
            <div className="t-label-12 text-gray-700">因为相信，所以看见。</div>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1">
            <button
              type="button"
              onClick={() => setAckOpen(true)}
              className="t-label-12 text-gray-800 underline-offset-2 hover:text-gray-1000 hover:underline"
            >
              鸣谢与技术栈
            </button>
            <a
              href="https://github.com/incoruptus"
              target="_blank"
              rel="noreferrer"
              className="t-label-12 inline-flex items-center gap-1 text-gray-800 hover:text-gray-1000"
            >
              <ExternalLink className="size-3.5" /> 作者的 GitHub
            </a>
            <a
              href="https://github.com/incoruptus/wulonvocab"
              target="_blank"
              rel="noreferrer"
              className="t-label-12 inline-flex items-center gap-1 text-gray-800 hover:text-gray-1000"
            >
              <ExternalLink className="size-3.5" /> 项目主页
            </a>
          </div>
        </div>
      </Card>
      <PrinciplesAccordion />
      <AcknowledgmentsDialog open={ackOpen} onOpenChange={setAckOpen} />
    </SettingsShell>
  );
}
