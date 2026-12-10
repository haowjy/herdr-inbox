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

// Keep mod VERSION, skill metadata.version, and herdr.md expected version in lockstep with root package.json.
const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
if (!version) throw new Error("root package.json is missing a version");
fs.writeFileSync(path.join(root, "mods", "openui-dashboard", "VERSION"), `${version}\n`);
const skillMd = path.join(root, "skills", "live-dashboard", "SKILL.md");
if (fs.existsSync(skillMd)) {
  const prev = fs.readFileSync(skillMd, "utf8");
  const next = prev.replace(/(^\s+version:\s*")[^"]+(")/m, `$1${version}$2`);
  if (next !== prev) fs.writeFileSync(skillMd, next);
}
const herdrRef = path.join(root, "skills", "live-dashboard", "references", "herdr.md");
if (fs.existsSync(herdrRef)) {
  const prev = fs.readFileSync(herdrRef, "utf8");
  const next = prev
    .replace(/(\*\*Expected mod version:\*\* `)[^`]+(`)/, `$1${version}$2`)
    .replace(/(older than `)[^`]+(`)/, `$1${version}$2`);
  if (next !== prev) fs.writeFileSync(herdrRef, next);
}

console.log(`synced ${files.length} files + VERSION (${version}): packages/openui-herdr-js -> mods/openui-dashboard/openui-herdr-js`);
