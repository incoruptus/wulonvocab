"use client";

import {
  DitheringShapes,
  DitheringTypes,
  ShaderFitOptions,
  ditheringFragmentShader,
  getShaderColorFromString,
} from "@paper-design/shaders";
import { ShaderMount } from "@paper-design/shaders-react";
import type { CSSProperties } from "react";

/**
 * Paper Shaders 自带的 Dithering 在最后一步用 `step(.5, ...)` 做二值阈值，
 * 所以每个点只会瞬间开、瞬间关。这里把阈值换成窄幅 smoothstep，
 * 让同一像素的 alpha 随 shape 连续变化，点就会柔和地淡入淡出，
 * 方形点阵本身保持不变。
 */
const SOFT_THRESHOLD_SHADER = ditheringFragmentShader.replace(
  "float res = step(.5, shape + dithering);",
  "float res = smoothstep(.475, .525, shape + dithering);",
);

type Shape = keyof typeof DitheringShapes;
type DitherType = keyof typeof DitheringTypes;

interface SoftDitheringProps {
  colorFront: string;
  colorBack: string;
  shape: Shape;
  type: DitherType;
  size: number;
  speed: number;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  minPixelRatio?: number;
  style?: CSSProperties;
}

export function SoftDithering({
  colorFront,
  colorBack,
  shape,
  type,
  size,
  speed,
  scale = 1,
  offsetX = 0,
  offsetY = 0,
  minPixelRatio,
  style,
}: SoftDitheringProps) {
  const uniforms = {
    u_colorBack: getShaderColorFromString(colorBack),
    u_colorFront: getShaderColorFromString(colorFront),
    u_shape: DitheringShapes[shape],
    u_type: DitheringTypes[type],
    u_pxSize: size,
    u_fit: ShaderFitOptions.none,
    u_scale: scale,
    u_rotation: 0,
    u_offsetX: offsetX,
    u_offsetY: offsetY,
    u_originX: 0.5,
    u_originY: 0.5,
    u_worldWidth: 0,
    u_worldHeight: 0,
  };

  return (
    <ShaderMount
      fragmentShader={SOFT_THRESHOLD_SHADER}
      uniforms={uniforms}
      speed={speed}
      frame={0}
      minPixelRatio={minPixelRatio}
      style={style}
    />
  );
}
