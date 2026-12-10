// Copies packages/openui-herdr-js/*.js runtime files into mods/openui-dashboard/openui-herdr-js/
// so mods/openui-dashboard/ remains a self-contained Herdr mod folder (no npm install required).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const srcDir = path.join(root, "packages", "openui-herdr-js");
const dstDir = path.join(root, "mods", "openui-dashboard", "openui-herdr-js");

fs.mkdirSync(dstDir, { recursive: true });
const files = fs.readdirSync(srcDir).filter((f) => f.endsWith(".js")).sort();
for (const file of files) {
  fs.copyFileSync(path.join(srcDir, file), path.join(dstDir, file));
}
console.log(`synced ${files.length} files: packages/openui-herdr-js -> mods/openui-dashboard/openui-herdr-js`);
