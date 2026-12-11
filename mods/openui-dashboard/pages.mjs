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
import {
  analyzeControls,
  extractButtonAction,
  isSafeName,
  parentPageId,
  parseAnswersJsonl,
  parseDashboardLink,
} from "./core.js";

const SELF = fileURLToPath(import.meta.url);
const MOD_DIR = path.dirname(SELF);

function parseArgs(argv, defaults = {}) {
  const opts = { all: Boolean(defaults.all), json: false, dir: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--all") opts.all = true;
    else if (a === "--json") opts.json = true;
    else if (a === "-d" || a === "--dir") {
      if (!argv[i + 1]) throw new Error(`${a} requires a path`);
      opts.dir = path.resolve(argv[++i]);
    } else if (a === "-h" || a === "--help") opts.help = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  return opts;
}

function usageText() {
  const out = [];
  for (const line of fs.readFileSync(SELF, "utf8").split("\n").slice(1)) {
    if (!line.startsWith("//")) break;
    out.push(line.replace(/^\/\/ ?/, ""));
  }
  return out.join("\n") + "\n";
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

function readJson(file, fallback) {
  const raw = read(file);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function makeParser() {
  const ui = createOpenUI();
  const config = readJson(path.join(MOD_DIR, "config.json"), null);
  const { library } = createOpenUIHerdrLibrary(ui, config);
  return ui.createParser(library.toJSONSchema(), "Stack");
}

// First CardHeader's title (else folder name) and every @OpenUrl("dashboard://...")
// link in the rendered AST, ignoring unreferenced statements and prose/code blocks.
function titleAndLinks(root, fallback) {
  let title = null;
  const links = new Set();
  const seen = new WeakSet();

  function walk(val) {
    if (!val || typeof val !== "object") return;
    if (seen.has(val)) return;
    seen.add(val);
    if (Array.isArray(val)) {
      for (const item of val) walk(item);
      return;
    }
    if (val.type === "element") {
      if (title === null && val.typeName === "CardHeader") {
        const t = String(val.props?.title ?? "").trim();
        if (t) title = t;
      }
      if (val.props?.action && typeof val.props.action === "object") {
        const act = extractButtonAction(val);
        if (act.kind === "open_url") {
          const target = parseDashboardLink(act.url);
          if (target) links.add(target);
        }
      }
      if (val.props && typeof val.props === "object") {
        for (const [k, v] of Object.entries(val.props)) {
          if (k !== "action") walk(v);
        }
      }
      return;
    }
    for (const v of Object.values(val)) {
      if (v && typeof v === "object") walk(v);
    }
  }

  walk(root);
  return { title: title ?? fallback, links: [...links] };
}

function loadPages(dir) {
  const parser = makeParser();
  const pages = new Map();
  const unanswered = new Map();
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isDirectory() || !isSafeName(ent.name)) continue;
    const pageDir = path.join(dir, ent.name);
    const source = read(path.join(pageDir, "page.oui"));
    if (source === null) continue;
    const rawMeta = readJson(path.join(pageDir, "meta.json"), null);
    const meta = rawMeta && typeof rawMeta === "object" && !Array.isArray(rawMeta) ? rawMeta : {};
    let parsed = { root: null };
    try {
      parsed = parser.parse(source);
    } catch {}
    const controls = parsed.root ? analyzeControls(parsed.root, source).controls : [];
    const sent = parseAnswersJsonl(read(path.join(pageDir, "answers.jsonl")) ?? "");
    const { title, links } = titleAndLinks(parsed.root, ent.name);
    unanswered.set(ent.name, controls.filter((c) => !sent.has(c.key)).length);
    pages.set(ent.name, {
      pageId: ent.name,
      parent: parentPageId(ent.name),
      title,
      agent: meta.agent ?? null,
      space: meta.space ?? null,
      spaceName: meta.space_name ?? null,
      ended: Boolean(meta.ended),
      waiting: 0,
      updatedAt: meta.updated_at ?? null,
      links,
      dir: pageDir,
      subpages: [],
      brokenLinks: [],
    });
  }
  // A sub-dashboard has its parent's terminal, so it inherits space and liveness
  // before waiting counts are derived.
  for (const p of pages.values()) {
    const parent = p.parent && pages.get(p.parent);
    if (parent) {
      if (parent.space != null) {
        p.space = parent.space;
        p.spaceName = parent.spaceName;
      }
      p.agent ??= parent.agent;
      p.ended = parent.ended;
      parent.subpages.push(p.pageId);
    }
    p.waiting = p.ended ? 0 : unanswered.get(p.pageId);
  }
  for (const p of pages.values()) {
    p.subpages.sort();
    p.brokenLinks = p.links.filter((l) => !pages.has(l));
  }
  return pages;
}

export function runPages(argv = process.argv.slice(2), defaults = {}) {
  const opts = parseArgs(argv, defaults);
  if (opts.help) {
    process.stdout.write(usageText());
    return;
  }
  const dir = opts.dir ?? defaults.defaultDir ?? defaultPagesDir();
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
      const subBits = [
        s.waiting ? `${s.waiting} waiting` : null,
        s.brokenLinks.length ? `broken links: ${s.brokenLinks.join(", ")}` : null,
      ].filter(Boolean);
      lines.push(`  └ dashboard://${id}  ${s.title}${subBits.length ? ` · ${subBits.join(" · ")}` : ""}`);
    }
    const links = p.links.filter((l) => !p.subpages.includes(l) && pages.has(l));
    if (links.length) lines.push(`  links to: ${links.join(", ")}`);
    if (p.brokenLinks.length) lines.push(`  broken links (no such page): ${p.brokenLinks.join(", ")}`);
    lines.push("");
  }
  process.stdout.write(lines.join("\n"));
}

function isMain() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(SELF);
  } catch {
    return path.resolve(process.argv[1]) === SELF;
  }
}

if (isMain()) {
  try {
    runPages(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`pages.mjs: ${err.message}\n`);
    process.exit(1);
  }
}
