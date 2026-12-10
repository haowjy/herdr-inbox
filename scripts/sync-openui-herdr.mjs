// Copies runtime packages/openui-herdr-js/*.js files into mods/herdr-inbox/openui-herdr-js/
// so mods/herdr-inbox/ remains a self-contained Herdr mod folder (no npm install required).
// Generator-only files (prompt.js) are excluded from the mod runtime copy.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const srcDir = path.join(root, "packages", "openui-herdr-js");
const dstDir = path.join(root, "mods", "herdr-inbox", "openui-herdr-js");

const EXCLUDE = new Set(["prompt.js"]);

fs.mkdirSync(dstDir, { recursive: true });
const files = fs
  .readdirSync(srcDir)
  .filter((f) => f.endsWith(".js") && !EXCLUDE.has(f))
  .sort();

// Remove any previously synced generator-only files
for (const excluded of EXCLUDE) {
  const stale = path.join(dstDir, excluded);
  if (fs.existsSync(stale)) fs.rmSync(stale);
}

for (const file of files) {
  fs.copyFileSync(path.join(srcDir, file), path.join(dstDir, file));
}
console.log(`synced ${files.length} files: packages/openui-herdr-js -> mods/herdr-inbox/openui-herdr-js`);
