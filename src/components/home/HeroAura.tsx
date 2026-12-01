"use client";

import { useEffect, useState } from "react";
import { SoftDithering } from "./SoftDithering";

/**
 * 首页 Hero 右侧的点阵弥散光晕。
 * 基于 Paper Shaders 的 Dithering 着色器（阈值改为平滑过渡）：
 * 透明底色 + 单色墨点，点会柔和淡入淡出，外层用径向遮罩把边缘化开。
 */
export function HeroAura() {
  const [dark, setDark] = useState(true);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    const updateTheme = () => setDark(root.classList.contains("dark"));
    updateTheme();
    const observer = new MutationObserver(updateTheme);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotion = () => setReduced(motion.matches);
    updateMotion();
    motion.addEventListener("change", updateMotion);

    return () => {
      observer.disconnect();
      motion.removeEventListener("change", updateMotion);
    };
  }, []);

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <div className="wv-hero-aura-blue absolute inset-0">
        <SoftDithering
          colorBack="#00000000"
          colorFront={dark ? "#3f8cff" : "#0068d6"}
          shape="simplex"
          type="4x4"
          size={3}
          speed={reduced ? 0 : 0.22}
          scale={0.5}
          offsetX={0.16}
          offsetY={-0.12}
          minPixelRatio={1}
          style={{ width: "100%", height: "100%" }}
        />
      </div>
      <div className="wv-hero-aura-violet absolute inset-0">
        <SoftDithering
          colorBack="#00000000"
          colorFront={dark ? "#9a7bff" : "#7c3aed"}
          shape="simplex"
          type="8x8"
          size={2.6}
          speed={reduced ? 0 : 0.16}
          scale={0.62}
          offsetX={-0.22}
          offsetY={0.18}
          minPixelRatio={1}
          style={{ width: "100%", height: "100%" }}
        />
      </div>
    </div>
  );
}
