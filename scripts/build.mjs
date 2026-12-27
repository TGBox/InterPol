import { build } from "esbuild";
import { cp, rm } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });

const common = { bundle: true, target: "es2022", sourcemap: true, logLevel: "info" };
await Promise.all([
  build({
    ...common,
    entryPoints: ["src/main/main.ts"],
    outfile: "dist/main/main.js",
    platform: "node",
    format: "esm",
    external: ["electron"],
  }),
  // Sandboxed preload scripts must be CommonJS.
  build({
    ...common,
    entryPoints: ["src/main/preload.ts"],
    outfile: "dist/main/preload.cjs",
    platform: "node",
    format: "cjs",
    external: ["electron"],
  }),
  build({
    ...common,
    entryPoints: ["src/renderer/renderer.ts"],
    outfile: "dist/renderer/renderer.js",
    platform: "browser",
    format: "esm",
  }),
  cp("src/renderer/index.html", "dist/renderer/index.html"),
  cp("src/renderer/style.css", "dist/renderer/style.css"),
]);
