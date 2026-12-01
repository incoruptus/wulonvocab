"use client";

import { useEffect, useState, type ComponentType } from "react";
import Link from "next/link";
import { ArrowRight, Brain, ChevronDown, Cloud, Layers, Printer } from "lucide-react";
import { cx } from "@/lib/utils";

interface Ability {
  id: string;
  icon: ComponentType<{ className?: string }>;
  title: string;
  summary: string;
  description: string;
  tags: string[];
  href: string;
  link: string;
}

const ABILITIES: Ability[] = [
  {
    id: "schema",
    icon: Layers,
    title: "字段结构，按你的喜好来",
    summary: "十几种字段自由拼装，改名迁移、删掉也能捞回来。",
    description:
      "音标、义项、例句、搭配、表格还有图片……十几种字段都可以按你的习惯增减和拖拽排序。哪怕中途改了字段名字，老数据也会自己乖乖跟过去。万一失手删掉了某个字段，原本的内容也只是退回未定义区待命，随时都能重新提拔回来，完全不必有心理负担哟。",
    tags: ["音标", "词性与释义", "例句", "表格", "图片"],
    href: "/books",
    link: "去我的词库看看",
  },
  {
    id: "memory",
    icon: Brain,
    title: "在快要忘掉的时刻，准时出现",
    summary: "FSRS-6 算准遗忘时机，三种练习方式随你混搭。",
    description:
      "复习调度就安心交给 FSRS-6 算法吧。新词先走三步认个脸熟，老词则会算准你记忆快要模糊的那一刻过来敲门，四档评级会直接告诉你下次见面的间隔。练习也不止一种：熟悉度自评翻卡核对，限时四选一准备了中英互选与英英释义四种考法，Cloze 则把例句里挖掉的词填回去，还能继续练拼写。只挑一种专心刷，或按权重调配混搭都行，没记住的词会在本轮稍后重新出现，直到你彻底拿下为止。要是某天遇到实在背不动的顽固词，按一下先放下，它就会识趣地退避，咱们改天再战！",
    tags: ["FSRS-6", "熟悉度自评", "四子型选择题", "Cloze 与拼写", "混搭"],
    href: "/learn",
    link: "看看今日计划",
  },
  {
    id: "print",
    icon: Printer,
    title: "印在纸上，就是一本真正的书",
    summary: "A4 到 32 开，双栏、封面、索引都能排。",
    description:
      "在屏幕上背熟了，也可以把它们漂亮地落到纸面上！从 A4 到掌心大小的 32 开都能优雅地排出来，多栏布局、封面、索引和装订边距都已备好。无论是文字可搜索的矢量 PDF，还是超过 300 DPI 的高清 PNG 图包都能直接导出。拿去装订一下，就是一本相当端正的私人词典呢！",
    tags: ["矢量 PDF", "300+ DPI", "封面与索引", "装订边距"],
    href: "/books",
    link: "挑一本去排版",
  },
  {
    id: "sync",
    icon: Cloud,
    title: "随身随心，随时随地",
    summary: "本地优先，换台设备也能接着往下背。",
    description:
      "词库、学习进度与偏好设置首先安稳地留在本机浏览器里，不注册账号也能完整使用。登录 GitHub 后，应用会自动创建或认领专属的加密 Gist，新设备登录同一账号即可认领同一片同步空间；不想走账号登录，也能导出离线同步包，或两台设备面对面扫码直传。所有内容先在本机锁成密文再上传，合并、删除墓碑与冲突预览都替你处理妥当。",
    tags: ["本地优先", "Gist 自动同步", "离线同步包", "面对面直传"],
    href: "/settings/sync",
    link: "配置跨端同步",
  },
];

function AbilityCard({
  ability,
  open,
  onToggle,
  onHover,
  canHover,
}: {
  ability: Ability;
  open: boolean;
  onToggle: () => void;
  onHover: (hovering: boolean) => void;
  canHover: boolean;
}) {
  const Icon = ability.icon;
  const panelId = `ability-panel-${ability.id}`;
  return (
    <div
      className={cx(
        "rounded-2xl border p-4 shadow-geist-border transition-[background-color,border-color] duration-300 sm:p-5",
        open ? "border-gray-400 bg-background-200" : "border-gray-300 bg-background-100",
      )}
      onMouseEnter={canHover ? () => onHover(true) : undefined}
      onMouseLeave={canHover ? () => onHover(false) : undefined}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full items-start gap-3 text-left"
      >
        <span
          className={cx(
            "grid size-10 shrink-0 place-items-center rounded-xl transition-colors duration-300",
            open ? "bg-blue-100 text-blue-900" : "bg-gray-100 text-gray-900",
          )}
        >
          <Icon className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="t-h-16 block">{ability.title}</span>
          <span className="t-label-12 mt-1 block text-gray-700">{ability.summary}</span>
        </span>
        <ChevronDown
          className={cx(
            "mt-1 size-4 shrink-0 text-gray-700 transition-transform duration-300",
            open && "rotate-180",
          )}
        />
      </button>
      <div
        id={panelId}
        aria-hidden={!open}
        className={cx(
          "grid transition-[grid-template-rows] duration-300 ease-out",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="overflow-hidden">
          <div className="pt-3">
            <p className="t-label-13 leading-relaxed text-gray-800">{ability.description}</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {ability.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-background-100 px-2.5 py-0.5 text-[12px] text-gray-800 shadow-geist-border"
                >
                  {tag}
                </span>
              ))}
            </div>
            <Link
              href={ability.href}
              tabIndex={open ? 0 : -1}
              className="t-label-13 mt-3 inline-flex items-center gap-1 text-blue-900 hover:underline"
            >
              {ability.link} <ArrowRight className="size-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AbilityGrid() {
  const [canHover, setCanHover] = useState(false);
  const [pinned, setPinned] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);

  useEffect(() => {
    const query = window.matchMedia("(hover: hover) and (pointer: fine)");
    const update = () => setCanHover(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const openId = hovered ?? pinned;

  return (
    <section className="mt-10">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <span className="t-label-12 font-medium tracking-[0.14em] text-gray-700">四大能力</span>
        <span className="t-label-12 text-gray-700">{canHover ? "悬停或点击展开细节" : "点击展开细节"}</span>
      </div>
      <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
        {ABILITIES.map((ability) => (
          <AbilityCard
            key={ability.id}
            ability={ability}
            open={openId === ability.id}
            canHover={canHover}
            onHover={(hovering) => setHovered(hovering ? ability.id : null)}
            onToggle={() => setPinned((current) => (current === ability.id ? null : ability.id))}
          />
        ))}
      </div>
    </section>
  );
}
