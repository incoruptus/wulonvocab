import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpen, Brain, Coffee, ExternalLink, FileDown, Layers, Upload } from "lucide-react";
import { TopNav } from "@/components/app/TopNav";
import { AiGenerateHero } from "@/components/import/AiGenerateHero";
import { RotatingHeroTitle } from "@/components/home/RotatingHeroTitle";
import { Badge, Card } from "@/components/ui/misc";

export const metadata: Metadata = {
  title: "WulonVocab · 乌龙单词",
  description:
    "随身随心，随时随地！WulonVocab 是住在浏览器里的私人英语词库。字段结构由你自由定义，复习时机交给算法安排，攒够了词还能体面地排版打印成纸质书呢。",
};

const FEATURES = [
  {
    icon: Layers,
    title: "字段结构，按你的喜好来",
    desc: "音标、义项、例句、搭配、表格还有图片……十几种字段都可以按你的习惯增减和拖拽排序。哪怕中途改了字段名字，老数据也会自己乖乖跟过去。万一失手删掉了某个字段，原本的内容也只是退回未定义区待命，随时都能重新提拔回来，完全不必有心理负担哟。",
    href: "/books",
    link: "去我的词库看看",
  },
  {
    icon: Brain,
    title: "在快要忘掉的时刻，准时出现",
    desc: "复习调度就安心交给 FSRS-6 算法吧。新词先走三步认个脸熟，老词则会算准你记忆快要模糊的那一刻过来敲门。四档评级会直接告诉你下次见面的间隔。要是某天遇到实在背不动的顽固词，按一下先放下，它就会识趣地退避，咱们改天再战！",
    href: "/learn",
    link: "看看今日计划",
  },
  {
    icon: FileDown,
    title: "印在纸上，就是一本真正的书",
    desc: "在屏幕上背熟了，也可以把它们漂亮地落到纸面上！从 A4 到掌心大小的 32 开都能优雅地排出来，多栏布局、封面、索引和装订边距都已备好。无论是文字可搜索的矢量 PDF，还是超过 300 DPI 的高清 PNG 图包都能直接导出。拿去装订一下，就是一本相当端正的私人词典呢！",
    href: "/books",
    link: "挑一本去排版",
  },
] as const;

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

        {/* 三大能力 */}
        <section className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {FEATURES.map((f) => (
            <Card key={f.title} className="flex flex-col p-5">
              <span className="grid size-10 place-items-center rounded-xl bg-gray-100 text-gray-900">
                <f.icon className="size-5" />
              </span>
              <div className="t-h-16 mt-3">{f.title}</div>
              <p className="t-label-13 mt-2 flex-1 leading-relaxed text-gray-800">{f.desc}</p>
              <Link href={f.href} className="t-label-13 mt-3 inline-flex items-center gap-1 text-blue-900 hover:underline">
                {f.link} <ArrowRight className="size-3.5" />
              </Link>
            </Card>
          ))}
        </section>

        {/* 学习模式 */}
        <section className="mt-10 rounded-2xl border border-gray-300 bg-background-200 p-6">
          <div className="t-h-20">三种练习方式，单选或混搭都很棒。</div>
          <p className="t-label-13 mt-1 max-w-2xl text-gray-800">
            想要简单直接，就用熟悉度自评翻卡核对。想测测反应，限时四选一准备了中英互选与英英释义四种考法，里面还掺了真正的易混词来考验你哟。想再严格一点，就用 Cloze 模式把例句里挖掉的词填回去，或者直接动手拼写。你可以只挑一种专心刷，也能按权重调配混搭……没记住的词会在本轮稍后重新出现，直到你彻底拿下为止！
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <span className="rounded-full bg-background-100 px-3 py-1 text-[13px] shadow-geist-border">熟悉度自评</span>
            <span className="rounded-full bg-background-100 px-3 py-1 text-[13px] shadow-geist-border">限时四子型选择题</span>
            <span className="rounded-full bg-background-100 px-3 py-1 text-[13px] shadow-geist-border">Cloze 例句填空与拼写</span>
            <span className="rounded-full bg-background-100 px-3 py-1 text-[13px] shadow-geist-border">自动发音</span>
            <span className="wv-desktop-only rounded-full bg-background-100 px-3 py-1 text-[13px] shadow-geist-border">键盘 DFJK 与 WEIO 快捷操作</span>
          </div>
        </section>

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
