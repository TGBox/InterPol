export type OutputFormat = "gif" | "mp4" | "webm" | "png";
export type Interpolation = "none" | "blend" | "motion" | "ai";
export type Background = "black" | "white";

export interface RenderSettings {
  format: OutputFormat;
  /** Source images shown per second. In-between frames do not change the speed. */
  imagesPerSecond: number;
  interpolation: Interpolation;
  /** Steps from one source image to the next; 4 means three in-between frames. */
  factor: number;
  /** Also interpolate from the last image back to the first one. */
  closeLoop: boolean;
  width: number;
  height: number;
  /** Fills transparent areas and the bars around images with another aspect ratio. */
  background: Background;
}

export interface RenderJob {
  images: string[];
  settings: RenderSettings;
}

export interface RenderProgress {
  phase: "prepare" | "interpolate" | "encode";
  done: number;
  total: number;
}

export interface SourceImage {
  path: string;
  name: string;
  url: string;
}

export type ExportResult =
  | { status: "done"; path: string; url: string | null; frames: number }
  | { status: "cancelled" }
  | { status: "error"; message: string };

/** API exposed to the renderer by the preload script. */
export interface InterPolApi {
  /** Whether the AI interpolation (RIFE) is installed. */
  isAiAvailable(): Promise<boolean>;
  pickImages(): Promise<SourceImage[]>;
  resolveDropped(files: File[]): Promise<SourceImage[]>;
  exportJob(job: RenderJob): Promise<ExportResult>;
  /** Renders a small temporary video that shows the in-between frames. */
  previewJob(job: RenderJob): Promise<ExportResult>;
  cancelExport(): Promise<void>;
  revealResult(): Promise<void>;
  onProgress(listener: (progress: RenderProgress) => void): void;
}
