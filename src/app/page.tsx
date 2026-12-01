import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpen, Brain, Coffee, ExternalLink, Upload } from "lucide-react";
import { TopNav } from "@/components/app/TopNav";
import { AiGenerateHero } from "@/components/import/AiGenerateHero";
import { AbilityGrid } from "@/components/home/AbilityGrid";
import { RotatingHeroTitle } from "@/components/home/RotatingHeroTitle";
import { Badge } from "@/components/ui/misc";

export const metadata: Metadata = {
  title: "WulonVocab · 乌龙单词",
  description:
    "随身随心，随时随地！WulonVocab 是住在浏览器里的私人英语词库。字段结构由你自由定义，复习时机交给算法安排，攒够了词还能体面地排版打印成纸质书呢。",
};

export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <TopNav />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-24 pt-10 sm:px-6 sm:py-16">
        {/* Hero */}
        <section className="relative overflow-hidden rounded-3xl border border-gray-300 bg-gradient-to-br from-background-100 to-background-200 px-6 py-12 sm:px-12 sm:py-16">
          <div
            className="pointer-events-none absolute -right-24 -top-28 size-80 rounded-full opacity-[0.12]"
            style={{ background: "radial-gradient(circle, #0068d6, transparent 70%)" }}
          />
          <div
            className="pointer-events-none absolute -bottom-32 right-40 size-72 rounded-full opacity-[0.10]"
            style={{ background: "radial-gradient(circle, #7c3aed, transparent 70%)" }}
          />
          <div className="flex flex-wrap items-center gap-3">
            <span
              aria-hidden
              className="grid size-11 shrink-0 place-items-center rounded-2xl bg-black text-white shadow-geist-border"
            >
              <Coffee className="size-6" strokeWidth={2.2} />
            </span>
            <span className="t-h-24 tracking-[-0.02em]">WulonVocab</span>
            <span className="t-label-14 text-gray-700">乌龙单词</span>
            <Badge variant="blue" size="sm">
              词库 · 复习 · 成书
            </Badge>
          </div>
          <RotatingHeroTitle className="t-h-32 mt-6 max-w-2xl text-gray-1000" />
          <p className="t-copy-14 mt-4 max-w-xl text-gray-900">
            随身随心，随时随地！把平时遇到的生词规整地收进 WulonVocab 吧。怎么设计字段、按什么节奏复习，甚至最后印成什么开本的小册子，全都由你做主。所有数据默认安稳地留在本地，也欢迎你登录 GitHub 账户以实现多端同步……安全感就是这么简单！
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/learn"
              className="t-button inline-flex h-11 items-center gap-2 rounded-lg bg-gray-1000 px-5 text-background-100 transition-colors hover:bg-gray-900"
            >
              <Brain className="size-4" /> 开始学习
            </Link>
            <Link
              href="/books"
              className="t-button inline-flex h-11 items-center gap-2 rounded-lg bg-background-100 px-5 text-gray-1000 shadow-geist-border transition-colors hover:bg-gray-100"
            >
              <BookOpen className="size-4" /> 我的词库
            </Link>
            <Link
              href="/import"
              className="t-button inline-flex h-11 items-center gap-2 rounded-lg px-4 text-gray-900 transition-colors hover:bg-gray-100 hover:text-gray-1000"
            >
              <Upload className="size-4" /> 导入词表 <ArrowRight className="size-3.5" />
            </Link>
          </div>
        </section>

        {/* 四大能力 */}
        <AbilityGrid />

        {/* AI 生成词库（首页入口） */}
        <section className="mt-10 rounded-2xl border border-gray-300 bg-background-100 p-6">
          <AiGenerateHero />
          <p className="t-label-12 mt-4 border-t border-gray-300 pt-3 text-gray-700">
            如果平时有更习惯的外部 AI Agent，把这里的{" "}
            <Link href="/skill" className="text-blue-900 hover:underline">
              AI Skill 规范文件
            </Link>{" "}
            交给它就行了哟！只要是按照规范生成的 JSON 词表，就可以准确无误地导进 WulonVocab。
          </p>
        </section>

        {/* Footer */}
        <footer className="mt-12 flex flex-wrap items-center justify-between gap-3 border-t border-gray-300 pt-6">
          <span className="t-label-12 text-gray-700">来自 Caddy Wulon · 乌龙罐</span>
          <div className="flex items-center gap-4">
            <a
              href="https://incoruptus.github.io/wulonvocab/"
              className="t-label-12 inline-flex items-center gap-1 text-gray-800 hover:text-gray-1000"
              target="_blank"
              rel="noreferrer"
            >
              在线版
            </a>
            <a
              href="https://github.com/incoruptus/wulonvocab"
              className="t-label-12 inline-flex items-center gap-1 text-gray-800 hover:text-gray-1000"
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink className="size-3.5" /> GitHub
            </a>
          </div>
        </footer>
      </main>
    </div>
  );
}
