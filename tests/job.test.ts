import { describe, expect, it } from "vitest";
import { UserError, isSupportedImage, sortNaturally, validateJob } from "../src/core/job.js";
import { countFrames, fitSize, outputFps } from "../src/shared/timing.js";
import type { RenderSettings } from "../src/shared/types.js";

const settings: RenderSettings = {
  format: "gif",
  imagesPerSecond: 5,
  interpolation: "motion",
  factor: 4,
  closeLoop: false,
  width: 320,
  height: 240,
  background: "black",
};

describe("job", () => {
  it("sorts numbered files naturally", () => {
    expect(sortNaturally(["C/bild10.png", "C/bild2.png", "C/Bild1.png"])).toEqual([
      "C/Bild1.png",
      "C/bild2.png",
      "C/bild10.png",
    ]);
  });

  it("recognises supported images regardless of case", () => {
    expect(isSupportedImage("a.JPG")).toBe(true);
    expect(isSupportedImage("a.txt")).toBe(false);
  });

  it("accepts a valid job and rejects invalid ones", () => {
    const images = ["a.png", "b.png"];
    expect(validateJob({ images, settings }).images).toEqual(images);
    for (const bad of [
      undefined,
      { images: ["a.png"], settings },
      { images: ["a.png", "b.exe"], settings },
      { images, settings: { ...settings, imagesPerSecond: NaN } },
      { images, settings: { ...settings, factor: 1 } },
      { images, settings: { ...settings, width: 321 } },
      { images, settings: { ...settings, background: "red,movie=x" } },
    ]) {
      expect(() => validateJob(bad)).toThrow(UserError);
    }
  });
});

describe("timing", () => {
  it("counts frames with and without a closed loop", () => {
    expect(countFrames(5, { ...settings, interpolation: "none" })).toBe(5);
    expect(countFrames(5, settings)).toBe(17);
    expect(countFrames(5, { ...settings, closeLoop: true })).toBe(20);
  });

  it("raises the frame rate by the factor", () => {
    expect(outputFps(settings)).toBe(20);
    expect(outputFps({ ...settings, imagesPerSecond: 0.1, factor: 3 })).toBe(0.3);
  });

  it("fits sizes to even dimensions without enlarging", () => {
    expect(fitSize(4000, 3000, 1280)).toEqual({ width: 1280, height: 960 });
    expect(fitSize(101, 51, 1280)).toEqual({ width: 102, height: 52 });
  });
});
