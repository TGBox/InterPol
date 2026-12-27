import { copyFile, mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { MAX_GIF_FPS, countFrames, outputFps } from "../shared/timing.js";
import type { RenderJob, RenderProgress, RenderSettings } from "../shared/types.js";
import { runFfmpeg } from "./ffmpeg.js";
import { UserError } from "./job.js";
import { runRife } from "./rife.js";

const PREPARE_WORKERS = 4;
const FRAME_PATTERN = "%06d.png";

const frameName = (index: number): string => `${String(index + 1).padStart(6, "0")}.png`;

export interface RenderOptions {
  signal: AbortSignal;
  /** Folder of the RIFE program, needed for the "ai" interpolation. */
  rifeDir: string;
  onProgress?: (progress: RenderProgress) => void;
}

/**
 * Renders a job to `target`: a file, or a new folder for the "png" format.
 * The target is only touched once everything has succeeded.
 * Returns the number of rendered frames.
 */
export async function render(
  job: RenderJob,
  target: string,
  { signal, rifeDir, onProgress = () => {} }: RenderOptions,
): Promise<number> {
  const { settings } = job;
  const workDir = await mkdtemp(path.join(os.tmpdir(), "interpol-"));
  try {
    const total = countFrames(job.images.length, settings);
    await prepareImages(job, path.join(workDir, "source"), signal, onProgress);

    let frames = "source";
    if (settings.interpolation !== "none") {
      frames = "frames";
      await mkdir(path.join(workDir, frames));
      const options = {
        cwd: workDir,
        signal,
        onFrame: (done: number) =>
          onProgress({ phase: "interpolate", done: Math.min(done, total), total }),
      };
      if (settings.interpolation === "ai") {
        const sources = (await readdir(path.join(workDir, "source"))).length;
        await runRife(rifeDir, "source", frames, sources, settings.factor, options);
        // Drop the repeated frames after the last image.
        for (let i = total; i < sources * settings.factor; i++) {
          await rm(path.join(workDir, frames, frameName(i)), { force: true });
        }
      } else {
        await runFfmpeg(interpolationArgs(settings, total), options);
      }
    }

    const rendered = await readdir(path.join(workDir, frames));
    if (rendered.length !== total) {
      throw new Error(`Expected ${total} frames, got ${rendered.length}`);
    }

    if (settings.format === "png") {
      await mkdir(target);
      for (const [index, name] of rendered.sort().entries()) {
        signal.throwIfAborted();
        await copyFile(path.join(workDir, frames, name), path.join(target, `frame_${name}`));
        onProgress({ phase: "encode", done: index + 1, total });
      }
      return total;
    }

    const output = `output.${settings.format}`;
    onProgress({ phase: "encode", done: 0, total });
    for (const args of encodeArgs(settings, frames, output)) {
      await runFfmpeg(args, {
        cwd: workDir,
        signal,
        onFrame: (done) => onProgress({ phase: "encode", done: Math.min(done, total), total }),
      });
    }
    await copyFile(path.join(workDir, output), target);
    return total;
  } finally {
    await rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/** Converts all images to numbered PNGs of the same size. */
async function prepareImages(
  { images, settings }: RenderJob,
  directory: string,
  signal: AbortSignal,
  onProgress: (progress: RenderProgress) => void,
): Promise<void> {
  await mkdir(directory);
  const { width, height, background } = settings;
  const filter =
    `color=c=${background}:s=${width}x${height},format=rgb24[bg];` +
    `[0:v]scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba[fg];` +
    `[bg][fg]overlay=(W-w)/2:(H-h)/2:format=rgb,format=rgb24`;

  // A failing worker must stop the others before the work directory is removed.
  const failure = new AbortController();
  const anySignal = AbortSignal.any([signal, failure.signal]);
  let next = 0;
  let done = 0;
  const worker = async (): Promise<void> => {
    while (next < images.length && !anySignal.aborted) {
      const index = next++;
      const image = images[index];
      try {
        // Piping makes FFmpeg detect the type by content and keeps "%" in names harmless.
        const input = await readFile(image);
        await runFfmpeg(
          ["-i", "pipe:0", "-filter_complex", filter, "-frames:v", "1", "-update", "1", frameName(index)],
          { cwd: directory, signal: anySignal, input },
        );
      } catch (error) {
        if (anySignal.aborted || error instanceof UserError) throw error;
        throw new UserError(`Das Bild „${path.basename(image)}“ konnte nicht gelesen werden.`, {
          cause: error,
        });
      }
      onProgress({ phase: "prepare", done: ++done, total: images.length });
    }
  };
  const results = await Promise.allSettled(
    Array.from({ length: PREPARE_WORKERS }, () =>
      worker().catch((error: unknown) => {
        failure.abort(error);
        throw error;
      }),
    ),
  );
  signal.throwIfAborted();
  if (failure.signal.aborted) throw failure.signal.reason;
  const rejected = results.find((result) => result.status === "rejected");
  if (rejected) throw rejected.reason;

  if (settings.interpolation !== "none" && settings.closeLoop) {
    await copyFile(
      path.join(directory, frameName(0)),
      path.join(directory, frameName(images.length)),
    );
  }
}

/** Runs at one image per second, so the frame positions do not depend on the final speed. */
export function interpolationArgs(settings: RenderSettings, total: number): string[] {
  // The search range grows with the picture; objects that move further turn into ghosts.
  const range = Math.max(32, Math.round(Math.max(settings.width, settings.height) / 5));
  const mode =
    settings.interpolation === "blend"
      ? "mi_mode=blend"
      : `mi_mode=mci:mc_mode=aobmc:me_mode=bidir:me=umh:search_param=${range}`;
  // minterpolate needs one frame of look-ahead and would otherwise drop the last segment.
  const filter =
    `tpad=stop=1:stop_mode=clone,` + `minterpolate=fps=${settings.factor}:${mode}:scd=none`;
  return [
    "-framerate", "1",
    "-i", `source/${FRAME_PATTERN}`,
    "-vf", filter,
    "-frames:v", String(total),
    `frames/${FRAME_PATTERN}`,
  ];
}

/** Returns the FFmpeg runs that turn numbered frames into the output file. */
export function encodeArgs(settings: RenderSettings, frames: string, output: string): string[][] {
  const fps = outputFps(settings);
  const input = ["-framerate", String(fps), "-i", `${frames}/${FRAME_PATTERN}`];

  if (settings.format === "gif") {
    const limit = fps > MAX_GIF_FPS ? `fps=${MAX_GIF_FPS}` : "null";
    return [
      [...input, "-vf", `${limit},palettegen`, "-update", "1", "palette.png"],
      [
        ...input,
        "-i", "palette.png",
        "-lavfi", `[0:v]${limit}[v];[v][1:v]paletteuse=dither=sierra2_4a:diff_mode=rectangle`,
        "-loop", "0",
        output,
      ],
    ];
  }

  const codec =
    settings.format === "mp4"
      ? ["-c:v", "libx264", "-crf", "18", "-preset", "medium", "-movflags", "+faststart"]
      : ["-c:v", "libvpx-vp9", "-crf", "24", "-b:v", "0", "-row-mt", "1"];
  return [
    [
      ...input,
      "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
      "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
      ...codec,
      output,
    ],
  ];
}
