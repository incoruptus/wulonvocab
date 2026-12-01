"use client";

import { useEffect, useState } from "react";

const VERBS = ["学", "记", "背", "印"] as const;
const PAIRS = [
  ["优雅", "可靠"],
  ["高效", "自主"],
  ["轻便", "清晰"],
] as const;

/** 首页主标题：按文案稿的轮换槽位轻微轮播，尊重 reduced-motion。 */
export function RotatingHeroTitle({ className }: { className?: string }) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % VERBS.length);
    }, 3600);
    return () => window.clearInterval(timer);
  }, []);

  const verb = VERBS[index];
  const [first, second] = PAIRS[index];
  return (
    <h1 className={className}>
      {verb}你想{verb}的，{first}而{second}。
    </h1>
  );
}
