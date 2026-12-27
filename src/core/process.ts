import { spawn } from "node:child_process";
import { UserError } from "./job.js";

export interface ProcessOptions {
  cwd: string;
  signal: AbortSignal;
  /** Data for stdin. */
  input?: Buffer;
  onStdoutLine?: (line: string) => void;
  onStderrLine?: (line: string) => void;
}

function lineReader(onLine: (line: string) => void): (text: string) => void {
  let pending = "";
  return (text) => {
    const lines = (pending + text).split("\n");
    pending = lines.pop() ?? "";
    lines.forEach(onLine);
  };
}

/** Runs a program and settles only after it has ended, so its files are free again. */
export function runProcess(
  command: string,
  args: string[],
  missingMessage: string,
  { cwd, signal, input, onStdoutLine = () => {}, onStderrLine = () => {} }: ProcessOptions,
): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const child = spawn(command, args, { cwd, windowsHide: true });
    const abort = (): void => void child.kill();
    signal.addEventListener("abort", abort, { once: true });

    let errors = "";
    const readStderr = lineReader(onStderrLine);
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      errors = (errors + text).slice(-2000);
      readStderr(text);
    });
    child.stdout.setEncoding("utf8").on("data", lineReader(onStdoutLine));

    // The program may stop reading early; the exit code reports the actual problem.
    child.stdin.on("error", () => {});
    child.stdin.end(input);

    child.on("error", (error: NodeJS.ErrnoException) => {
      signal.removeEventListener("abort", abort);
      reject(error.code === "ENOENT" ? new UserError(missingMessage) : error);
    });
    child.on("close", (code) => {
      signal.removeEventListener("abort", abort);
      if (signal.aborted) reject(signal.reason);
      else if (code === 0) resolve();
      else reject(new Error(errors.trim() || `${command} exited with code ${code}`));
    });
  });
}
