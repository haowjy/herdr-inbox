#!/usr/bin/env node
// List the dashboard pages agents keep: whose each one is, its title, how many
// answers it waits on, its sub-dashboards, and the dashboard:// links it holds.
// An agent runs this to find another agent's page id before linking it, or to
// see its own sub-dashboards after a restart. Node only; reads files, writes none.
//
//   node pages.mjs            pages in your herdr space (all pages outside herdr)
//   node pages.mjs --all      every space
//   node pages.mjs --json     machine-readable
//   node pages.mjs --dir D    read pages from D instead
//
// Waiting counts use the same parser and control analysis as the mod's sidebar.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createOpenUI } from "./lang-core.js";
import { createOpenUIHerdrLibrary } from "./openui-herdr-js/library.js";
import { analyzeControls, parseAnswersJsonl, parsePageId } from "./core.js";

const MOD_DIR = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const opts = { all: false, json: false, dir: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--all") opts.all = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--dir" && argv[i + 1]) opts.dir = path.resolve(argv[++i]);
    else if (a === "-h" || a === "--help") opts.help = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  return opts;
}

function defaultPagesDir() {
  if (process.env.HC_TERMINAL_ID) {
    const home = process.env.HERDR_APP_HOME || path.join(os.homedir(), ".config", "herdr-app");
    return path.join(home, "data", "pages");
  }
  if (process.env.OPENUI_DASHBOARD_DIR) return path.resolve(process.env.OPENUI_DASHBOARD_DIR);
  return path.join(os.homedir(), ".openui-dashboard", "pages");
}

function read(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

function makeParser() {
  const ui = createOpenUI();
  const config = JSON.parse(read(path.join(MOD_DIR, "config.json")) ?? "null");
  const { library } = createOpenUIHerdrLibrary(ui, config);
  return ui.createParser(library.toJSONSchema(), "Stack");
}

// First CardHeader's title, else the folder name: what the user sees on top.
function titleOf(source, fallback) {
  const m = /CardHeader\(\s*"((?:[^"\\]|\\.)*)"/.exec(source);
  return m ? JSON.parse(`"${m[1]}"`) : fallback;
}

function linksOf(source) {
  const out = new Set();
  for (const m of source.matchAll(/dashboard:\/\/([^"\s)]+)/g)) out.add(m[1].replace(/\/+$/, ""));
  return [...out];
}

function loadPages(dir) {
  const parser = makeParser();
  const pages = new Map();
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const pageDir = path.join(dir, ent.name);
    const source = read(path.join(pageDir, "page.oui"));
    if (source === null) continue;
    const meta = JSON.parse(read(path.join(pageDir, "meta.json")) ?? "{}");
    const parsed = parser.parse(source);
    const controls = parsed.root ? analyzeControls(parsed.root, source).controls : [];
    const sent = parseAnswersJsonl(read(path.join(pageDir, "answers.jsonl")) ?? "");
    const ended = Boolean(meta.ended);
    const { subName, baseTerminal } = parsePageId(ent.name);
    pages.set(ent.name, {
      pageId: ent.name,
      parent: subName ? baseTerminal : null,
      title: titleOf(source, ent.name),
      agent: meta.agent ?? null,
      space: meta.space ?? null,
      spaceName: meta.space_name ?? null,
      ended,
      waiting: ended ? 0 : controls.filter((c) => !sent.has(c.key)).length,
      updatedAt: meta.updated_at ?? null,
      links: linksOf(source),
      dir: pageDir,
    });
  }
  // A sub-dashboard has its parent's terminal, so it inherits space and liveness.
  for (const p of pages.values()) {
    const parent = p.parent && pages.get(p.parent);
    if (!parent) continue;
    p.space ??= parent.space;
    p.spaceName ??= parent.spaceName;
    p.agent ??= parent.agent;
    p.ended = parent.ended;
  }
  for (const p of pages.values()) {
    p.subpages = [...pages.values()].filter((s) => s.parent === p.pageId).map((s) => s.pageId);
    p.brokenLinks = p.links.filter((l) => !pages.has(l));
  }
  return pages;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 12).map((l) => l.replace(/^\/\/ ?/, "")).join("\n") + "\n");
    return;
  }
  const dir = opts.dir ?? defaultPagesDir();
  if (!fs.existsSync(dir)) {
    process.stdout.write(opts.json ? "[]\n" : `No pages yet (${dir} does not exist).\n`);
    return;
  }
  const pages = loadPages(dir);
  const own = process.env.HC_TERMINAL_ID ? pages.get(process.env.HC_TERMINAL_ID) : null;
  const space = !opts.all && own?.space ? own.space : null;
  const shown = [...pages.values()]
    .filter((p) => !space || p.space === space)
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));

  if (opts.json) {
    process.stdout.write(JSON.stringify(shown, null, 2) + "\n");
    return;
  }
  if (shown.length === 0) {
    process.stdout.write("No pages.\n");
    return;
  }
  const lines = [];
  if (space) lines.push(`Pages in space "${own.spaceName ?? space}" (--all for every space):`, "");
  for (const p of shown.filter((p) => !p.parent || !pages.has(p.parent))) {
    const bits = [p.agent, !space && p.spaceName, p.ended ? "ended" : "live", p.waiting ? `${p.waiting} waiting` : null].filter(Boolean);
    lines.push(`dashboard://${p.pageId}  ${p.title}`);
    lines.push(`  ${bits.join(" · ")}${p.pageId === own?.pageId ? " · this is you" : ""}`);
    for (const id of p.subpages) {
      const s = pages.get(id);
      lines.push(`  └ dashboard://${id}  ${s.title}${s.waiting ? ` · ${s.waiting} waiting` : ""}`);
    }
    const links = p.links.filter((l) => !p.subpages.includes(l));
    if (links.length) lines.push(`  links to: ${links.join(", ")}`);
    if (p.brokenLinks.length) lines.push(`  broken links (no such page): ${p.brokenLinks.join(", ")}`);
    lines.push("");
  }
  process.stdout.write(lines.join("\n"));
}

try {
  main();
} catch (err) {
  process.stderr.write(`pages.mjs: ${err.message}\n`);
  process.exit(1);
}
