import path from "node:path";
import type { RenderJob, RenderSettings } from "../shared/types.js";

/** An error whose message is written for the user. */
export class UserError extends Error {}

export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "bmp"];
export const MAX_EDGE = 4096;

export function isSupportedImage(file: string): boolean {
  return IMAGE_EXTENSIONS.includes(path.extname(file).slice(1).toLowerCase());
}

/** Sorts by file name so that "bild2" comes before "bild10". */
export function sortNaturally(files: string[]): string[] {
  const collator = new Intl.Collator("de", { numeric: true, sensitivity: "base" });
  return [...files].sort((a, b) => collator.compare(path.basename(a), path.basename(b)));
}

function isOneOf(value: unknown, allowed: readonly string[]): boolean {
  return typeof value === "string" && allowed.includes(value);
}

function isInteger(value: unknown, min: number, max: number): boolean {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
}

/** Checks a job that crossed the process boundary. */
export function validateJob(input: unknown): RenderJob {
  const job = (input ?? {}) as Partial<RenderJob>;
  const images: unknown = job.images;
  if (!Array.isArray(images) || !images.every((i) => typeof i === "string" && isSupportedImage(i))) {
    throw new UserError("Die Bilderliste enthält nicht unterstützte Dateien.");
  }
  if (images.length < 2) throw new UserError("Bitte mindestens zwei Bilder hinzufügen.");

  const s = (job.settings ?? {}) as Partial<RenderSettings>;
  if (
    typeof s.imagesPerSecond !== "number" ||
    !(s.imagesPerSecond >= 0.1 && s.imagesPerSecond <= 60)
  ) {
    throw new UserError("Die Geschwindigkeit muss zwischen 0,1 und 60 Bildern pro Sekunde liegen.");
  }
  if (!isInteger(s.factor, 2, 16)) {
    throw new UserError("Es sind 1 bis 15 Zwischenframes möglich.");
  }
  if (
    !isInteger(s.width, 2, MAX_EDGE) ||
    !isInteger(s.height, 2, MAX_EDGE) ||
    (s.width as number) % 2 !== 0 ||
    (s.height as number) % 2 !== 0
  ) {
    throw new UserError(`Die Ausgabegröße muss gerade und höchstens ${MAX_EDGE} Pixel groß sein.`);
  }
  if (
    !isOneOf(s.format, ["gif", "mp4", "webm", "png"]) ||
    !isOneOf(s.interpolation, ["none", "blend", "motion", "ai"]) ||
    !isOneOf(s.background, ["black", "white"]) ||
    typeof s.closeLoop !== "boolean"
  ) {
    throw new UserError("Ungültige Exporteinstellungen.");
  }
  return { images: images as string[], settings: s as RenderSettings };
}
