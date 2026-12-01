"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, Cloud } from "lucide-react";
import { BASE_PATH } from "@/lib/paths";
import { useAppStore } from "@/lib/store";
import { cx } from "@/lib/utils";

/** 只在这六个一级界面显示：首页、学习、词库、导入、AI Skill、我的 */
const PRIMARY_PATHS = new Set(["/", "/learn", "/books", "/import", "/skill", "/settings"]);
const SYNC_HINT = "建议登录 GitHub，享受舒适而丝滑的跨端同步体验！";

function normalizePath(pathname: string | null): string {
  let path = pathname || "/";
  if (BASE_PATH && (path === BASE_PATH || path.startsWith(`${BASE_PATH}/`))) {
    path = path.slice(BASE_PATH.length) || "/";
  }
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return path || "/";
}

/**
 * 未登录 GitHub 时的同步引导条。
 * 固定单行：文字放不下时按「静止 → 走马灯一次 → 静止」循环，
 * 右侧渐隐收尾，箭头本身是通往 GitHub 身份的链接。
 */
export function GitHubLoginBanner() {
  const pathname = usePathname();
  const hydrated = useAppStore((state) => state.hydrated);
  const identity = useAppStore((state) => state.settings.githubIdentity);
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(0);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(motion.matches);
    update();
    motion.addEventListener("change", update);
    return () => motion.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!hydrated || identity || !PRIMARY_PATHS.has(normalizePath(pathname))) return;
    const measure = () => {
      const viewport = viewportRef.current;
      const track = trackRef.current;
      if (!viewport || !track) return;
      setOverflow(Math.max(0, track.scrollWidth - viewport.clientWidth));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (viewportRef.current) observer.observe(viewportRef.current);
    if (trackRef.current) observer.observe(trackRef.current);
    void document.fonts?.ready.then(measure).catch(() => undefined);
    return () => observer.disconnect();
  }, [pathname, identity, hydrated]);

  if (!hydrated || identity || !PRIMARY_PATHS.has(normalizePath(pathname))) return null;

  const marquee = overflow > 1 && !reduced;

  return (
    <div className="flex h-10 items-center gap-2 overflow-hidden rounded-xl border border-blue-400/50 bg-blue-100 pl-3 pr-1 text-[13px] leading-none text-gray-1000 dark:border-blue-400/40 dark:bg-blue-200/20">
      <Cloud className="size-4 shrink-0 text-blue-900" strokeWidth={2.2} aria-hidden />
      <div ref={viewportRef} className={cx("min-w-0 flex-1 overflow-hidden", marquee && "wv-sync-fade")}>
        <span
          ref={trackRef}
          className={cx("inline-block whitespace-nowrap align-middle", marquee && "wv-sync-marquee")}
          style={marquee ? ({ "--wv-shift": `-${overflow + 12}px` } as React.CSSProperties) : undefined}
        >
          {SYNC_HINT}
        </span>
      </div>
      <Link
        href="/settings/identity"
        aria-label="前往 GitHub 身份连接"
        title="前往 GitHub 身份连接"
        className="grid size-8 shrink-0 place-items-center rounded-lg text-blue-900 transition-colors hover:bg-blue-200/70 dark:hover:bg-blue-300/30"
      >
        <ArrowRight className="size-4" />
      </Link>
    </div>
  );
}
