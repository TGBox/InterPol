import { MAX_GIF_FPS, countFrames, fitSize, outputFps } from "../shared/timing.js";
import type {
  Background,
  InterPolApi,
  Interpolation,
  OutputFormat,
  RenderProgress,
  RenderSettings,
  SourceImage,
} from "../shared/types.js";

declare global {
  interface Window {
    interpol: InterPolApi;
  }
}

interface LoadedImage extends SourceImage {
  element: HTMLImageElement;
}

const api = window.interpol;

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

const form = byId<HTMLFormElement>("settings");
const canvas = byId<HTMLCanvasElement>("preview");
const resultImage = byId<HTMLImageElement>("result-image");
const resultVideo = byId<HTMLVideoElement>("result-video");
const strip = byId<HTMLOListElement>("strip");

let images: LoadedImage[] = [];
let selected = 0;
let playing = true;
let busy = false;
let showingResult = false;
let dragged: number | null = null;
/** Disabled fields are missing from FormData, so an export keeps its settings here. */
let exportSettings: RenderSettings | null = null;

/** Longest edge of the interpolation preview; keeps the calculation short. */
const PREVIEW_EDGE = 640;

const MODE_HINTS: Record<Interpolation, string> = {
  ai: "Am besten für Fotos und Kamerabewegungen.",
  motion: "Oft besser für Grafiken mit großen Sprüngen, aber langsam.",
  blend: "Blendet weich über, ohne Bewegung zu berechnen.",
  none: "",
};

const numbers = new Intl.NumberFormat("de", { maximumFractionDigits: 2 });

function readSettings(): RenderSettings {
  if (exportSettings) return exportSettings;
  const data = new FormData(form);
  const first = images[0]?.element;
  const size = fitSize(
    first?.naturalWidth ?? 2,
    first?.naturalHeight ?? 2,
    Number(data.get("longestEdge")),
  );
  return {
    format: data.get("format") as OutputFormat,
    imagesPerSecond: Number(data.get("imagesPerSecond")),
    interpolation: data.get("interpolation") as Interpolation,
    factor: Number(data.get("between")) + 1,
    closeLoop: data.has("closeLoop"),
    background: data.get("background") as Background,
    ...size,
  };
}

function drawPreview(): void {
  const image = images[selected];
  if (!image) return;
  const { width, height, background } = readSettings();
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext("2d");
  if (!context) return;
  const { naturalWidth, naturalHeight } = image.element;
  const scale = Math.min(width / naturalWidth, height / naturalHeight);
  const w = naturalWidth * scale;
  const h = naturalHeight * scale;
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  context.drawImage(image.element, (width - w) / 2, (height - h) / 2, w, h);
  byId("position").textContent = `Bild ${selected + 1} von ${images.length}`;
}

function markSelected(): void {
  [...strip.children].forEach((item, i) => item.classList.toggle("selected", i === selected));
}

function select(index: number): void {
  selected = Math.max(0, Math.min(index, images.length - 1));
  markSelected();
  drawPreview();
}

function setPlaying(value: boolean): void {
  playing = value;
  byId("play").textContent = playing ? "Pause" : "Abspielen";
}

function showSource(): void {
  showingResult = false;
  resultImage.removeAttribute("src");
  resultVideo.removeAttribute("src");
  resultVideo.load();
  refreshStage();
}

function showResult(url: string, format: OutputFormat): void {
  showSource(); // Drops a previous result of the other kind.
  showingResult = true;
  // The query avoids a cached picture after exporting to the same file again.
  const fresh = `${url}?t=${Date.now()}`;
  if (format === "gif") resultImage.src = fresh;
  else resultVideo.src = fresh;
  refreshStage();
}

function refreshStage(): void {
  const hasImages = images.length > 0;
  byId("empty").hidden = hasImages;
  canvas.hidden = !hasImages || showingResult;
  resultImage.hidden = !showingResult || !resultImage.hasAttribute("src");
  resultVideo.hidden = !showingResult || !resultVideo.hasAttribute("src");
  byId("transport").hidden = !hasImages;
  byId("play").hidden = showingResult;
  byId("position").hidden = showingResult;
  byId("back-to-source").hidden = !showingResult;
}

function buildStrip(settings: RenderSettings): void {
  const ticks = settings.interpolation === "none" ? 0 : settings.factor - 1;
  strip.replaceChildren(
    ...images.map((image, index) => {
      const item = document.createElement("li");
      const frame = document.createElement("button");
      frame.type = "button";
      frame.className = "frame";
      frame.title = image.name;
      frame.draggable = !busy;
      const thumbnail = document.createElement("img");
      thumbnail.src = image.url;
      thumbnail.alt = image.name;
      const label = document.createElement("span");
      label.textContent = String(index + 1);
      frame.append(thumbnail, label);
      frame.addEventListener("click", () => {
        setPlaying(false);
        if (showingResult) showSource();
        select(index);
      });
      frame.addEventListener("dragstart", () => (dragged = index));
      frame.addEventListener("dragend", () => (dragged = null));
      item.addEventListener("dragover", (event) => {
        if (dragged === null) return;
        event.preventDefault();
        item.classList.add("drop-target");
      });
      item.addEventListener("dragleave", () => item.classList.remove("drop-target"));
      item.addEventListener("drop", (event) => {
        if (dragged === null) return;
        event.preventDefault();
        event.stopPropagation();
        move(dragged, index);
        dragged = null;
      });
      item.append(frame);

      const gap = document.createElement("div");
      gap.className = "ticks";
      if (index < images.length - 1 || settings.closeLoop) {
        gap.append(...Array.from({ length: ticks }, () => document.createElement("i")));
      }
      item.append(gap);
      return item;
    }),
  );
  markSelected();
}

function describe(settings: RenderSettings): string {
  if (images.length < 2) return "Für eine Animation brauchst du mindestens zwei Bilder.";
  const frames = countFrames(images.length, settings);
  const size = `${settings.width} × ${settings.height} px`;
  if (settings.format === "png") return `${frames} Bilder, ${size}`;
  const fps = outputFps(settings);
  if (!(fps > 0)) return "Bitte eine Geschwindigkeit angeben.";
  const text = `${frames} Frames, ${numbers.format(frames / fps)} s, ${size}, ${numbers.format(fps)} fps`;
  return settings.format === "gif" && fps > MAX_GIF_FPS
    ? `${text}. GIFs schaffen höchstens ${MAX_GIF_FPS} fps, überzählige Frames entfallen.`
    : text;
}

/** Redraws everything that depends on the image list or the settings. */
function refresh(): void {
  // Must come first: FormData skips the inputs of a disabled fieldset.
  byId<HTMLFieldSetElement>("fields").disabled = busy;
  const settings = readSettings();
  selected = Math.max(0, Math.min(selected, images.length - 1));
  byId("between").hidden = settings.interpolation === "none";
  byId("mode-hint").textContent = MODE_HINTS[settings.interpolation];
  byId("between-count").textContent = String(settings.factor - 1);
  byId("summary").textContent = describe(settings);
  byId("count").textContent =
    images.length === 0 ? "Noch keine Bilder" : images.length === 1 ? "1 Bild" : `${images.length} Bilder`;
  byId<HTMLButtonElement>("preview-interpolation").disabled = images.length < 2;
  byId<HTMLButtonElement>("export").disabled = busy || images.length < 2;
  document.querySelectorAll<HTMLButtonElement>("[data-action]").forEach((button) => {
    button.disabled = busy || (button.dataset.action !== "add" && images.length === 0);
  });
  buildStrip(settings);
  refreshStage();
  drawPreview();
}

function showMessage(text: string, kind: "info" | "error" | "done"): void {
  byId("message").hidden = text === "";
  byId("message").classList.toggle("error", kind === "error");
  byId("message-text").textContent = text;
  byId("reveal").hidden = kind !== "done";
}

function move(from: number, to: number): void {
  if (busy || to < 0 || to >= images.length) return;
  const [image] = images.splice(from, 1);
  images.splice(to, 0, image);
  selected = to;
  setPlaying(false);
  refresh();
}

async function addImages(sources: SourceImage[]): Promise<void> {
  if (sources.length === 0) return;
  const failed: string[] = [];
  const loaded = await Promise.all(
    sources.map(async (source): Promise<LoadedImage | null> => {
      const element = new Image();
      element.src = source.url;
      try {
        await element.decode();
        return { ...source, element };
      } catch {
        failed.push(source.name);
        return null;
      }
    }),
  );
  images.push(...loaded.filter((image) => image !== null));
  showMessage(failed.length ? `Nicht lesbar: ${failed.join(", ")}` : "", "error");
  showSource();
  refresh();
}

const PHASES: Record<RenderProgress["phase"], string> = {
  prepare: "Bilder vorbereiten",
  interpolate: "Zwischenframes berechnen",
  encode: "Datei schreiben",
};

async function run(preview: boolean): Promise<void> {
  if (!form.reportValidity()) return;
  const settings = readSettings();
  exportSettings = settings;
  busy = true;
  showMessage("", "info");
  refresh();
  const paths = images.map((image) => image.path);
  const result = preview
    ? await api.previewJob({
        images: paths,
        settings: {
          ...settings,
          ...fitSize(settings.width, settings.height, PREVIEW_EDGE),
          format: "mp4",
        },
      })
    : await api.exportJob({ images: paths, settings });
  busy = false;
  exportSettings = null;
  byId("progress").hidden = true;
  refresh();
  if (result.status === "error") showMessage(result.message, "error");
  if (result.status === "done") {
    if (!preview) showMessage(`Gespeichert: ${result.path}`, "done");
    if (result.url) showResult(result.url, preview ? "mp4" : settings.format);
  }
}

const actions: Record<string, () => void> = {
  add: () => void api.pickImages().then(addImages),
  left: () => move(selected, selected - 1),
  right: () => move(selected, selected + 1),
  reverse: () => {
    images.reverse();
    selected = images.length - 1 - selected;
    refresh();
  },
  remove: () => {
    images.splice(selected, 1);
    refresh();
  },
  clear: () => {
    images = [];
    showSource();
    refresh();
  },
};
document.querySelectorAll<HTMLButtonElement>("[data-action]").forEach((button) => {
  button.addEventListener("click", () => actions[button.dataset.action ?? ""]?.());
});

form.addEventListener("input", () => {
  // A shown result no longer matches the settings.
  if (showingResult) showSource();
  refresh();
});
form.addEventListener("submit", (event) => {
  event.preventDefault();
  void run(false);
});
byId("preview-interpolation").addEventListener("click", () => void run(true));
byId("play").addEventListener("click", () => setPlaying(!playing));
byId("back-to-source").addEventListener("click", showSource);
byId("cancel").addEventListener("click", () => void api.cancelExport());
byId("reveal").addEventListener("click", () => void api.revealResult());

api.onProgress(({ phase, done, total }) => {
  if (!busy) return;
  byId("progress").hidden = false;
  byId("progress-text").textContent = `${PHASES[phase]}: ${done} von ${total}`;
  byId<HTMLProgressElement>("progress-bar").value = done / total;
});

document.addEventListener("dragover", (event) => {
  event.preventDefault();
  if (!busy && event.dataTransfer?.types.includes("Files")) document.body.classList.add("dropping");
});
document.addEventListener("dragleave", (event) => {
  if (!event.relatedTarget) document.body.classList.remove("dropping");
});
document.addEventListener("drop", (event) => {
  event.preventDefault();
  document.body.classList.remove("dropping");
  const files = [...(event.dataTransfer?.files ?? [])];
  if (!busy && dragged === null && files.length) void api.resolveDropped(files).then(addImages);
});

let lastStep = 0;
function tick(now: number): void {
  const { imagesPerSecond } = readSettings();
  if (playing && !showingResult && images.length > 1 && imagesPerSecond > 0) {
    if (now - lastStep >= 1000 / imagesPerSecond) {
      lastStep = now;
      select((selected + 1) % images.length);
    }
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
refresh();

void api.isAiAvailable().then((available) => {
  if (available) return;
  const option = form.querySelector<HTMLOptionElement>('option[value="ai"]');
  if (!option) return;
  option.textContent = "KI (RIFE), nicht installiert";
  option.disabled = true;
  const mode = byId<HTMLSelectElement>("interpolation");
  if (mode.value === "ai") mode.value = "motion";
  refresh();
});
