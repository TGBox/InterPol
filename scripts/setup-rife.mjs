// Downloads RIFE (MIT licence, about 412 MB) and keeps only the parts that InterPol uses.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const NAME = "rife-ncnn-vulkan-20221029-windows";
const URL = `https://github.com/nihui/rife-ncnn-vulkan/releases/download/20221029/${NAME}.zip`;
// The release publishes no checksum; this one was taken from the file InterPol was tested with.
const SHA256 = "d8e4d772d26cd8006ef0ad0bc82eb191b53c68677d1ae2f42506d74cbbbea606";
const PARTS = ["rife-ncnn-vulkan.exe", "vcomp140.dll", "LICENSE", "rife-v4.6"];

const target = path.resolve("vendor/rife");
const temp = path.resolve("vendor/rife-download");
const zip = path.join(temp, "rife.zip");

await mkdir(temp, { recursive: true });
if (!existsSync(zip)) {
  console.log("RIFE wird heruntergeladen (412 MB) ...");
  const response = await fetch(URL);
  if (!response.ok || !response.body) throw new Error(`Download fehlgeschlagen: ${response.status}`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(zip));
}

const hash = createHash("sha256");
await pipeline(createReadStream(zip), hash);
if (hash.digest("hex") !== SHA256) {
  await rm(temp, { recursive: true, force: true });
  throw new Error("Die Prüfsumme stimmt nicht. Die Datei wurde gelöscht, bitte erneut versuchen.");
}

// The tar that ships with Windows can read zip files.
const tar = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
execFileSync(tar, ["-xf", zip, "-C", temp, ...PARTS.map((part) => `${NAME}/${part}`)]);
await mkdir(target, { recursive: true });
for (const part of PARTS) {
  await cp(path.join(temp, NAME, part), path.join(target, part), { recursive: true });
}
await rm(temp, { recursive: true, force: true });
console.log(`RIFE ist installiert: ${target}`);
