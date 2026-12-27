import { spawn } from "node:child_process";
import { UserError } from "./job.js";

export interface FfmpegOptions {
  cwd: string;
  signal: AbortSignal;
  /** Data for stdin, read by FFmpeg as "pipe:0". */
  input?: Buffer;
  onFrame?: (frame: number) => void;
}

/** Runs FFmpeg and settles only after the process has ended, so its files are free again. */
export function runFfmpeg(args: string[], options: FfmpegOptions): Promise<void> {
  const { cwd, signal, input, onFrame } = options;
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const child = spawn(
      process.env.FFMPEG_PATH || "ffmpeg",
      ["-hide_banner", "-loglevel", "error", "-y", "-progress", "pipe:1", ...args],
      { cwd, windowsHide: true },
    );
    const abort = (): void => void child.kill();
    signal.addEventListener("abort", abort, { once: true });

    let errors = "";
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      errors = (errors + text).slice(-2000);
    });

    let pending = "";
    child.stdout.setEncoding("utf8").on("data", (text: string) => {
      const lines = (pending + text).split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        const match = /^frame=\s*(\d+)/.exec(line);
        if (match) onFrame?.(Number(match[1]));
      }
    });

    // FFmpeg may stop reading early; the exit code reports the actual problem.
    child.stdin.on("error", () => {});
    child.stdin.end(input);

    child.on("error", (error: NodeJS.ErrnoException) => {
      signal.removeEventListener("abort", abort);
      reject(
        error.code === "ENOENT"
          ? new UserError(
              "FFmpeg wurde nicht gefunden. Bitte FFmpeg installieren und zum PATH hinzufügen oder FFMPEG_PATH setzen.",
            )
          : error,
      );
    });
    child.on("close", (code) => {
      signal.removeEventListener("abort", abort);
      if (signal.aborted) reject(signal.reason);
      else if (code === 0) resolve();
      else reject(new Error(errors.trim() || `FFmpeg exited with code ${code}`));
    });
  });
}
