import { existsSync } from "node:fs";
import path from "node:path";
import { runProcess, type ProcessOptions } from "./process.js";

const MODEL = "rife-v4.6"; // Only v4 models support more than one frame between two images.
const executable = (dir: string): string => path.join(dir, "rife-ncnn-vulkan.exe");

export function isRifeInstalled(dir: string): boolean {
  return existsSync(executable(dir)) && existsSync(path.join(dir, MODEL, "flownet.bin"));
}

interface RifeOptions extends Pick<ProcessOptions, "cwd" | "signal"> {
  onFrame?: (done: number) => void;
}

/**
 * Interpolates the numbered PNGs in `source` into `target` (both relative to cwd).
 * Writes `sourceCount * factor` frames; those after the last source image repeat it.
 */
export function runRife(
  dir: string,
  source: string,
  target: string,
  sourceCount: number,
  factor: number,
  { onFrame, ...options }: RifeOptions,
): Promise<void> {
  let done = 0;
  return runProcess(
    executable(dir),
    [
      "-v",
      "-i", source,
      "-o", target,
      "-n", String(sourceCount * factor),
      "-m", path.join(dir, MODEL),
      "-f", "%06d.png",
    ],
    "Das KI-Modell RIFE ist nicht installiert. Bitte im Projektordner „npm run setup:rife“ ausführen.",
    {
      ...options,
      onStderrLine: (line) => {
        if (line.trimEnd().endsWith(" done")) onFrame?.(++done);
      },
    },
  );
}
