"use client";

import { useEffect, useRef, useState } from "react";

const VERBS = ["学", "记", "背", "印"] as const;
const FIRST_ADJECTIVES = ["优雅", "高效", "轻便"] as const;
const SECOND_ADJECTIVES = ["可靠", "自主", "清晰"] as const;

const HOLD_MS = 3800;
const STAGGER_MS = 55;
const EXIT_MS = 640;

interface Frame {
  verb: string;
  first: string;
  second: string;
}

const BASE_FRAME: Frame = { verb: "学", first: "优雅", second: "可靠" };

function pick<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length)];
}

/** 动词按顺序轮转；两个形容词每一轮都重新随机搭配，避开上一轮。 */
export function nextFrame(prev: Frame): Frame {
  const verbIndex = VERBS.indexOf(prev.verb as (typeof VERBS)[number]);
  const verb = VERBS[(verbIndex + 1) % VERBS.length];
  const firstPool = FIRST_ADJECTIVES.filter((word) => word !== prev.first);
  const first = pick(firstPool.length ? firstPool : FIRST_ADJECTIVES);
  const secondPool = SECOND_ADJECTIVES.filter((word) => word !== prev.second);
  const second = pick(secondPool.length ? secondPool : SECOND_ADJECTIVES);
  return { verb, first, second };
}

function Roller({
  value,
  previous,
  token,
  delay,
}: {
  value: string;
  previous?: string;
  token: number;
  delay: number;
}) {
  const leaving = previous != null && previous !== value;
  return (
    <span className="wv-hero-slot">
      {leaving ? (
        <span
          key={`out-${token}`}
          aria-hidden
          className="wv-hero-out"
          style={{ animationDelay: `${delay}ms` }}
        >
          {previous}
        </span>
      ) : null}
      <span key={`in-${token}-${value}`} className="wv-hero-in" style={{ animationDelay: `${delay}ms` }}>
        {value}
      </span>
    </span>
  );
}

export function RotatingHeroTitle({ className }: { className?: string }) {
  const [frame, setFrame] = useState<Frame>(BASE_FRAME);
  const [previous, setPrevious] = useState<Frame | null>(null);
  const [token, setToken] = useState(0);
  const frameRef = useRef(frame);
  const clearRef = useRef<number | null>(null);

  useEffect(() => {
    frameRef.current = frame;
  }, [frame]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      const next = nextFrame(frameRef.current);
      setPrevious(frameRef.current);
      setFrame(next);
      frameRef.current = next;
      setToken((value) => value + 1);
      if (clearRef.current) window.clearTimeout(clearRef.current);
      clearRef.current = window.setTimeout(() => setPrevious(null), EXIT_MS + STAGGER_MS * 3 + 120);
    }, HOLD_MS);
    return () => {
      window.clearInterval(timer);
      if (clearRef.current) window.clearTimeout(clearRef.current);
    };
  }, []);

  return (
    <h1 className={className} aria-label="学你想学的，优雅而可靠。">
      <span aria-hidden className="inline">
        <Roller value={frame.verb} previous={previous?.verb} token={token} delay={0} />
        你想
        <Roller value={frame.verb} previous={previous?.verb} token={token} delay={STAGGER_MS} />
        的，
        <Roller value={frame.first} previous={previous?.first} token={token} delay={STAGGER_MS * 2} />
        而
        <Roller value={frame.second} previous={previous?.second} token={token} delay={STAGGER_MS * 3} />
        。
      </span>
    </h1>
  );
}
