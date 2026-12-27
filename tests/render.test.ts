import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UserError } from "../src/core/job.js";
import { render } from "../src/core/render.js";
import { isRifeInstalled } from "../src/core/rife.js";
import type { RenderSettings } from "../src/shared/types.js";

const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;

const rifeDir = path.resolve("vendor/rife");

const settings: RenderSettings = {
  format: "png",
  imagesPerSecond: 5,
  interpolation: "motion",
  factor: 4,
  closeLoop: false,
  width: 160,
  height: 120,
  background: "black",
};

/** Decodes a file to raw RGB; the length also reveals the number of frames. */
function decode(file: string): Buffer {
  return execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", "pipe:0", "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
    { input: readFileSync(file), maxBuffer: 1 << 28 },
  );
}

/** Horizontal centre of the bright pixels. */
function centre(rgb: Buffer): number {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < 160 * 120; i++) {
    if (rgb[i * 3] > 128) {
      sum += i % 160;
      count++;
    }
  }
  return sum / count;
}

describe.skipIf(!hasFfmpeg)("render", { timeout: 60_000 }, () => {
  let dir = "";
  let images: string[] = [];
  const signal = new AbortController().signal;

  beforeAll(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), "interpol-test-"));
    images = [0, 1, 2].map((i) => {
      const png = execFileSync("ffmpeg", [
        "-v", "error", "-f", "lavfi", "-i", "color=black:s=160x120",
        "-vf", `drawbox=x=${20 + i * 16}:y=40:w=40:h=40:color=white:t=fill`,
        "-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "-",
      ]);
      // "%" and umlauts must not confuse FFmpeg's file name patterns.
      const file = path.join(dir, `Bild 50%d ü${i}.png`);
      writeFileSync(file, png);
      return file;
    });
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it.each(["motion", "blend"] as const)("creates %s frames between the images", async (interpolation) => {
    const target = path.join(dir, interpolation);
    expect(await render({ images, settings: { ...settings, interpolation } }, target, { signal, rifeDir })).toBe(9);
    const frames = readdirSync(target).sort().map((name) => decode(path.join(target, name)));
    expect(frames).toHaveLength(9);
    // Source images stay at their positions.
    expect(centre(frames[0])).toBeCloseTo(centre(decode(images[0])), 0);
    expect(centre(frames[4])).toBeCloseTo(centre(decode(images[1])), 0);
    expect(centre(frames[8])).toBeCloseTo(centre(decode(images[2])), 0);
    expect(frames[2].equals(frames[0])).toBe(false);
    expect(frames[2].equals(frames[4])).toBe(false);
  });

  it.skipIf(!isRifeInstalled(rifeDir))("creates AI frames between the images", async () => {
    const ai = { ...settings, interpolation: "ai" as const };
    const target = path.join(dir, "ai");
    expect(await render({ images, settings: ai }, target, { signal, rifeDir })).toBe(9);
    const frames = readdirSync(target).sort().map((name) => decode(path.join(target, name)));
    const centres = frames.map(centre);
    expect(centres[0]).toBeCloseTo(centre(decode(images[0])), 0);
    expect(centres[4]).toBeCloseTo(centre(decode(images[1])), 0);
    expect(centres[8]).toBeCloseTo(centre(decode(images[2])), 0);
    expect(centres[2]).toBeGreaterThan(centres[0] + 4);
    expect(centres[2]).toBeLessThan(centres[4] - 4);

    const loop = { ...ai, closeLoop: true };
    const loopTarget = path.join(dir, "ai-loop");
    expect(await render({ images, settings: loop }, loopTarget, { signal, rifeDir })).toBe(12);
    expect(readdirSync(loopTarget)).toHaveLength(12);
  });

  it("explains how to install a missing AI model", async () => {
    const ai = { ...settings, interpolation: "ai" as const };
    const missing = path.join(dir, "missing");
    await expect(
      render({ images, settings: ai }, path.join(dir, "no-ai"), { signal, rifeDir: missing }),
    ).rejects.toThrow(/setup:rife/);
  });

  it("works with only two images", async () => {
    const target = path.join(dir, "two");
    expect(await render({ images: images.slice(0, 2), settings }, target, { signal, rifeDir })).toBe(5);
    expect(readdirSync(target)).toHaveLength(5);
  });

  it.each(["gif", "mp4", "webm"] as const)("encodes %s with all frames", async (format) => {
    const target = path.join(dir, `out.${format}`);
    await render({ images, settings: { ...settings, format, closeLoop: true } }, target, { signal, rifeDir });
    expect(decode(target).length / (160 * 120 * 3)).toBe(12);
  });

  it("respects the EXIF orientation of photos", async () => {
    const jpg = execFileSync("ffmpeg", [
      "-v", "error", "-f", "lavfi", "-i", "color=black:s=160x120",
      "-vf", "drawbox=x=0:y=0:w=80:h=120:color=white:t=fill",
      "-frames:v", "1", "-f", "image2pipe", "-c:v", "mjpeg", "-",
    ]);
    // APP1 segment with a single tag: orientation 3 (rotated by 180 degrees).
    const exif = Buffer.from(
      "ffe100224578696600004d4d002a00000008000101120003000000010003000000000000",
      "hex",
    );
    const photo = path.join(dir, "foto.jpg");
    writeFileSync(photo, Buffer.concat([jpg.subarray(0, 2), exif, jpg.subarray(2)]));
    const target = path.join(dir, "exif");
    const plain = { ...settings, interpolation: "none" as const };
    await render({ images: [photo, photo], settings: plain }, target, { signal, rifeDir });
    expect(centre(decode(path.join(target, "frame_000001.png")))).toBeGreaterThan(100);
  });

  it("names the unreadable image and leaves no output behind", async () => {
    const broken = path.join(dir, "kaputt.png");
    writeFileSync(broken, "not an image");
    const target = path.join(dir, "broken.gif");
    const job = { images: [images[0], broken], settings: { ...settings, format: "gif" as const } };
    const result = render(job, target, { signal, rifeDir });
    await expect(result).rejects.toThrow(/kaputt\.png/);
    await expect(result).rejects.toBeInstanceOf(UserError);
    expect(existsSync(target)).toBe(false);
  });

  it("can be cancelled", async () => {
    const controller = new AbortController();
    const target = path.join(dir, "cancelled");
    const result = render({ images, settings }, target, {
      signal: controller.signal,
      rifeDir,
      onProgress: () => controller.abort(),
    });
    await expect(result).rejects.toThrow();
    expect(existsSync(target)).toBe(false);
  });
});
