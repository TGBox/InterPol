import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { InterPolApi, RenderProgress } from "../shared/types.js";

const api: InterPolApi = {
  isAiAvailable: () => ipcRenderer.invoke("is-ai-available"),
  pickImages: () => ipcRenderer.invoke("pick-images"),
  resolveDropped: (files) =>
    ipcRenderer.invoke("resolve-dropped", files.map((file) => webUtils.getPathForFile(file))),
  exportJob: (job) => ipcRenderer.invoke("export", job),
  previewJob: (job) => ipcRenderer.invoke("preview", job),
  cancelExport: () => ipcRenderer.invoke("cancel-export"),
  revealResult: () => ipcRenderer.invoke("reveal-result"),
  onProgress: (listener) => {
    ipcRenderer.on("progress", (_event, progress: RenderProgress) => listener(progress));
  },
};

contextBridge.exposeInMainWorld("interpol", api);
