export const PLATE_WIDTHS = [320, 640, 1280] as const;
export type PlateWidth = (typeof PLATE_WIDTHS)[number];

/**
 * 图版宽度选择：按“容器渲染宽度 × 设备像素比”向上取整，选 320 / 640 / 1280 中最小够用的一档。
 * 超过 1280 时封顶 1280（图版为合成插画，不追求更高像素）。
 */
export function pickPlateWidth(renderedCssWidth: number, dpr: number): PlateWidth {
  const ratio = dpr > 0 ? dpr : 1;
  const need = Math.ceil(Math.max(0, renderedCssWidth) * ratio);
  if (need <= 320) return 320;
  if (need <= 640) return 640;
  return 1280;
}
