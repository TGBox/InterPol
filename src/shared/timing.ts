import type { RenderSettings } from "./types.js";

/** GIF delays are whole centiseconds and browsers slow down anything below 2. */
export const MAX_GIF_FPS = 50;

type Timing = Pick<RenderSettings, "interpolation" | "factor" | "closeLoop" | "imagesPerSecond">;

/** Number of frames after interpolation, including the source images. */
export function countFrames(imageCount: number, settings: Timing): number {
  if (settings.interpolation === "none" || imageCount < 2) return imageCount;
  return settings.closeLoop
    ? imageCount * settings.factor
    : (imageCount - 1) * settings.factor + 1;
}

export function outputFps(settings: Timing): number {
  const factor = settings.interpolation === "none" ? 1 : settings.factor;
  return Math.round(settings.imagesPerSecond * factor * 1000) / 1000;
}

/** Fits a size into the given longest edge. Video codecs need even dimensions. */
export function fitSize(
  width: number,
  height: number,
  longestEdge: number,
): { width: number; height: number } {
  const scale = Math.min(1, longestEdge / Math.max(width, height));
  const even = (value: number): number => Math.max(2, Math.round((value * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}
