import { runProcess, type ProcessOptions } from "./process.js";

interface FfmpegOptions extends Pick<ProcessOptions, "cwd" | "signal" | "input"> {
  onFrame?: (frame: number) => void;
}

export function runFfmpeg(args: string[], { onFrame, ...options }: FfmpegOptions): Promise<void> {
  return runProcess(
    process.env.FFMPEG_PATH || "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-y", "-progress", "pipe:1", ...args],
    "FFmpeg wurde nicht gefunden. Bitte FFmpeg installieren und zum PATH hinzufügen oder FFMPEG_PATH setzen.",
    {
      ...options,
      onStdoutLine: (line) => {
        const match = /^frame=\s*(\d+)/.exec(line);
        if (match) onFrame?.(Number(match[1]));
      },
    },
  );
}
