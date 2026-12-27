import { BrowserWindow, app, dialog, ipcMain, shell } from "electron";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  IMAGE_EXTENSIONS,
  UserError,
  isSupportedImage,
  sortNaturally,
  validateJob,
} from "../core/job.js";
import { render } from "../core/render.js";
import { isRifeInstalled } from "../core/rife.js";
import type { ExportResult, OutputFormat, RenderJob, SourceImage } from "../shared/types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const RIFE_DIR = path.join(here, "../../vendor/rife");
const FORMAT_NAMES: Record<OutputFormat, string> = {
  gif: "GIF-Animation",
  mp4: "MP4-Video",
  webm: "WebM-Video",
  png: "PNG-Bilderserie",
};

let window: BrowserWindow | null = null;
let running: AbortController | null = null;
let lastResult: string | null = null;
let previewDir: string | null = null;
let previewCount = 0;

function toSourceImages(files: string[]): SourceImage[] {
  return sortNaturally(files.filter(isSupportedImage)).map((file) => ({
    path: file,
    name: path.basename(file),
    url: pathToFileURL(file).href,
  }));
}

function unusedFolder(parent: string): string {
  let folder = path.join(parent, "InterPol-Frames");
  for (let i = 2; existsSync(folder); i++) folder = path.join(parent, `InterPol-Frames-${i}`);
  return folder;
}

async function exportJob(owner: BrowserWindow, input: unknown): Promise<ExportResult> {
  const result = await runJob(owner, input, (job) => askTarget(owner, job.settings.format));
  if (result.status === "done") lastResult = result.path;
  return result;
}

async function askTarget(owner: BrowserWindow, format: OutputFormat): Promise<string | null> {
  if (format === "png") {
    const { filePaths } = await dialog.showOpenDialog(owner, {
      title: "Ordner für die Bilderserie wählen",
      buttonLabel: "Hier speichern",
      properties: ["openDirectory", "createDirectory"],
    });
    return filePaths[0] ? unusedFolder(filePaths[0]) : null;
  }
  const { filePath } = await dialog.showSaveDialog(owner, {
    title: "Exportieren",
    defaultPath: path.join(app.getPath("videos"), `Animation.${format}`),
    filters: [{ name: FORMAT_NAMES[format], extensions: [format] }],
  });
  return filePath || null;
}

/** A new file each time, because the window may still be playing the previous one. */
function previewTarget(): string {
  previewDir ??= mkdtempSync(path.join(app.getPath("temp"), "interpol-preview-"));
  return path.join(previewDir, `${++previewCount}.mp4`);
}

async function runJob(
  owner: BrowserWindow,
  input: unknown,
  chooseTarget: (job: RenderJob) => Promise<string | null> | string,
): Promise<ExportResult> {
  if (running) return { status: "error", message: "Es läuft bereits ein Export." };
  const controller = new AbortController();
  running = controller;
  try {
    const job = validateJob(input);
    const target = await chooseTarget(job);
    if (!target) return { status: "cancelled" };
    const frames = await render(job, target, {
      signal: controller.signal,
      rifeDir: RIFE_DIR,
      onProgress: (progress) => {
        if (!owner.isDestroyed()) owner.webContents.send("progress", progress);
      },
    });
    const url = job.settings.format === "png" ? null : pathToFileURL(target).href;
    return { status: "done", path: target, url, frames };
  } catch (error) {
    if (controller.signal.aborted) return { status: "cancelled" };
    if (error instanceof UserError) return { status: "error", message: error.message };
    console.error(error);
    const detail = error instanceof Error ? error.message : String(error);
    return { status: "error", message: `Der Export ist fehlgeschlagen: ${detail}` };
  } finally {
    running = null;
  }
}

function createWindow(): void {
  const created = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: "InterPol",
    icon: path.join(here, "../../assets/InterPol.ico"),
    backgroundColor: "#17191c",
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(here, "preload.cjs"), sandbox: true },
  });
  window = created;
  created.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  created.webContents.on("will-navigate", (event) => event.preventDefault());
  created.on("closed", () => {
    running?.abort();
    window = null;
  });
  void created.loadFile(path.join(here, "../renderer/index.html"));
}

ipcMain.handle("is-ai-available", () => isRifeInstalled(RIFE_DIR));
ipcMain.handle("pick-images", async () => {
  if (!window) return [];
  const { filePaths } = await dialog.showOpenDialog(window, {
    title: "Bilder auswählen",
    filters: [{ name: "Bilder", extensions: IMAGE_EXTENSIONS }],
    properties: ["openFile", "multiSelections"],
  });
  return toSourceImages(filePaths);
});
ipcMain.handle("resolve-dropped", (_event, files: unknown) =>
  Array.isArray(files) ? toSourceImages(files.filter((f) => typeof f === "string")) : [],
);
ipcMain.handle("export", (_event, job: unknown): Promise<ExportResult> | ExportResult =>
  window ? exportJob(window, job) : { status: "cancelled" },
);
ipcMain.handle("preview", (_event, job: unknown): Promise<ExportResult> | ExportResult =>
  window ? runJob(window, job, previewTarget) : { status: "cancelled" },
);
ipcMain.handle("cancel-export", () => running?.abort());
ipcMain.handle("reveal-result", () => {
  if (lastResult) shell.showItemInFolder(lastResult);
});

// Keep the process alive until a cancelled export has removed its temporary files.
app.on("window-all-closed", () => {
  const quitWhenIdle = (): void => {
    if (running) setTimeout(quitWhenIdle, 50);
    else app.quit();
  };
  quitWhenIdle();
});

app.on("will-quit", () => {
  if (previewDir) rmSync(previewDir, { recursive: true, force: true, maxRetries: 5 });
});

void app.whenReady().then(createWindow);
