// Copies packages/openui-herdr-js runtime files into mods/herdr-inbox/openui-herdr-js/
// so mods/herdr-inbox/ remains a self-contained Herdr mod folder (no npm install required).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const srcDir = path.join(root, "packages", "openui-herdr-js");
const dstDir = path.join(root, "mods", "herdr-inbox", "openui-herdr-js");

fs.mkdirSync(dstDir, { recursive: true });
for (const file of ["index.js", "library.js", "renderer.js", "ui-tokens.js"]) {
  fs.copyFileSync(path.join(srcDir, file), path.join(dstDir, file));
}
console.log(`synced packages/openui-herdr-js -> mods/herdr-inbox/openui-herdr-js`);
