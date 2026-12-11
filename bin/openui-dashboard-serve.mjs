#!/usr/bin/env node
// Standalone web fallback for openui-dashboard (no Herdr required).
// Watches a pages directory, merges/validates .oui OpenUI Lang patches with the
// exact same @openuidev/lang-core + library.js schema as the Herdr mod, serves a
// live browser dashboard over SSE, and lets you copy formatted answers back to
// any coding agent terminal.

import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { createOpenUI } from "../mods/openui-dashboard/lang-core.js";
import { createOpenUIHerdrLibrary } from "../packages/openui-herdr-js/library.js";
import {
  analyzeControls,
  applyPatches,
  isSafeName,
  parseAnswersJsonl,
  serializeFormMeta,
} from "../mods/openui-dashboard/core.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const MOD_DIR = path.join(REPO_ROOT, "mods", "openui-dashboard");
const PROMPT_PATH = path.join(MOD_DIR, "openui", "PROMPT.md");

function parseArgs(argv) {
  const opts = {
    dir: null,
    port: 4173,
    host: "127.0.0.1",
    help: false,
    promptPath: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") {
      opts.help = true;
    } else if (a === "--prompt-path") {
      opts.promptPath = true;
    } else if ((a === "-d" || a === "--dir") && argv[i + 1]) {
      opts.dir = path.resolve(argv[++i]);
    } else if ((a === "-p" || a === "--port") && argv[i + 1]) {
      opts.port = Number(argv[++i]);
    } else if (a === "--host" && argv[i + 1]) {
      opts.host = argv[++i];
    }
  }
  return opts;
}

function defaultPagesDir() {
  if (process.env.OPENUI_DASHBOARD_DIR) {
    return path.resolve(process.env.OPENUI_DASHBOARD_DIR);
  }
  return path.join(os.homedir(), ".openui-dashboard", "pages");
}

async function readTextSafe(p) {
  try {
    return await fsp.readFile(p, "utf8");
  } catch {
    return null;
  }
}

const NODE_PATCH_IO = {
  readText: readTextSafe,
  async writeText(p, text) {
    await fsp.mkdir(path.dirname(p), { recursive: true });
    const tmp = `${p}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await fsp.writeFile(tmp, text, "utf8");
    await fsp.rename(tmp, p);
  },
  async unlink(p) {
    await fsp.rm(p, { force: true });
  },
  async rename(from, to) {
    await fsp.mkdir(path.dirname(to), { recursive: true });
    await fsp.rename(from, to);
  },
};

class StandaloneStore {
  constructor(pagesDir) {
    this.pagesDir = pagesDir;
    this.version = 0;
    this.pages = new Map();
    this.clients = new Set();

    let config = null;
    try {
      config = JSON.parse(fs.readFileSync(path.join(MOD_DIR, "config.json"), "utf8"));
    } catch {}

    this.ui = createOpenUI();
    const { library, componentSignatures } = createOpenUIHerdrLibrary(this.ui, config);
    this.componentSignatures = componentSignatures;
    this.parser = this.ui.createParser(library.toJSONSchema(), "Stack");
    this.syncing = false;
    this.queued = false;
  }

  async sync() {
    if (this.syncing) {
      this.queued = true;
      return;
    }
    this.syncing = true;
    try {
      await fsp.mkdir(this.pagesDir, { recursive: true });
      const entries = (await fsp.readdir(this.pagesDir, { withFileTypes: true }))
        .filter((e) => e.isDirectory() && isSafeName(e.name))
        .map((e) => e.name)
        .sort();

      const present = new Set(entries);
      let changed = false;
      for (const id of [...this.pages.keys()]) {
        if (!present.has(id)) {
          this.pages.delete(id);
          changed = true;
        }
      }

      for (const pageId of entries) {
        if (await this.syncPage(pageId)) changed = true;
      }

      if (changed) this.broadcast();
    } finally {
      this.syncing = false;
      if (this.queued) {
        this.queued = false;
        this.sync();
      }
    }
  }

  async syncPage(pageId) {
    const dir = path.join(this.pagesDir, pageId);
    let meta = null;
    const metaRaw = await readTextSafe(path.join(dir, "meta.json"));
    if (metaRaw) {
      try {
        meta = JSON.parse(metaRaw);
      } catch {}
    }
    if (!meta) {
      meta = {
        terminal: pageId,
        agent: pageId,
        space_name: "Standalone",
        ended: false,
        updated_at: Date.now(),
      };
    }

    let currentSource = (await readTextSafe(path.join(dir, "page.oui"))) ?? "";
    let errorText = (await readTextSafe(path.join(dir, "error.txt"))) ?? null;
    const patchDir = path.join(dir, "patches");
    let patchFiles = [];
    try {
      patchFiles = (await fsp.readdir(patchDir))
        .filter((f) => f.endsWith(".oui") && isSafeName(f))
        .sort();
    } catch {}

    const patchRes = await applyPatches(dir, currentSource, errorText, patchFiles, NODE_PATCH_IO, {
      ui: this.ui,
      parser: this.parser,
      componentSignatures: this.componentSignatures,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    });
    currentSource = patchRes.source;
    errorText = patchRes.errorText;
    const appliedAny = patchRes.appliedAny;
    const changedFiles = appliedAny || patchRes.rejectedAny;
    let metaDirty = !metaRaw;
    if (appliedAny) {
      meta.updated_at = Date.now();
      metaDirty = true;
    }

    if (metaDirty) {
      await fsp.writeFile(path.join(dir, "meta.json"), JSON.stringify(meta, null, 2), "utf8");
    }

    const answersRaw = (await readTextSafe(path.join(dir, "answers.jsonl"))) ?? "";
    const metaOut = metaDirty ? JSON.stringify(meta, null, 2) : (metaRaw ?? "");
    const prev = this.pages.get(pageId);
    if (
      !changedFiles &&
      prev &&
      prev.source === currentSource &&
      prev.errorText === errorText &&
      prev.answersRaw === answersRaw &&
      prev.metaRaw === metaOut
    ) {
      return false;
    }

    let parsed = null;
    let controls = [];
    let formMeta = {};
    if (currentSource) {
      parsed = this.parser.parse(currentSource);
      const analysis = analyzeControls(parsed.root, currentSource, { annotate: true });
      controls = analysis.controls;
      formMeta = serializeFormMeta(analysis.formMeta);
    }

    const sentMap = parseAnswersJsonl(answersRaw);
    const waitingCount = controls.filter((c) => !sentMap.has(c.key)).length;

    this.pages.set(pageId, {
      pageId,
      agent: meta.agent || pageId,
      space_name: meta.space_name || "Standalone",
      ended: Boolean(meta.ended),
      updated_at: meta.updated_at || Date.now(),
      source: currentSource,
      root: parsed?.root ?? null,
      controls,
      formMeta,
      waitingCount,
      errorText,
      answersRaw,
      metaRaw: metaOut,
    });
    return true;
  }

  broadcast() {
    this.version += 1;
    const msg = `data: ${JSON.stringify({ version: this.version })}\n\n`;
    for (const res of [...this.clients]) {
      try {
        res.write(msg);
      } catch {
        this.clients.delete(res);
      }
    }
  }

  snapshot() {
    const pages = [...this.pages.values()]
      .filter((p) => p.root || p.errorText)
      .sort((a, b) => {
        if ((b.waitingCount > 0) !== (a.waitingCount > 0)) {
          return b.waitingCount > 0 ? 1 : -1;
        }
        return (b.updated_at || 0) - (a.updated_at || 0);
      })
      .map(({ source, ...rest }) => rest);

    return {
      version: this.version,
      pagesDir: this.pagesDir,
      manualPath: path.join(REPO_ROOT, "skills", "live-dashboard", "SKILL.md"),
      pages,
    };
  }
}

const INDEX_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>openui-dashboard — Standalone Dashboard</title>
<style>
  :root {
    --bg: #ffffff;
    --chrome: #f6f6f7;
    --surface: #fafafa;
    --raised: #f1f2f4;
    --hover: #eceef1;
    --selected: #e7eefc;
    --fg: #18181b;
    --muted: #646974;
    --dim: #8b919d;
    --border: #e3e5e9;
    --accent: #2563eb;
    --accent-fg: #ffffff;
    --solid: #18181b;
    --solid-fg: #ffffff;
    --done: #15803d;
    --working: #b45309;
    --blocked: #b91c1c;
    --text-xs: 11px;
    --text-sm: 12px;
    --text-md: 13px;
    --text-lg: 14px;
    --radius-sm: 4px;
    --radius-md: 6px;
    --radius-lg: 8px;
    --font: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #14161a;
      --chrome: #1a1d22;
      --surface: #1e2128;
      --raised: #242830;
      --hover: #2a2f3a;
      --selected: #1f2c44;
      --fg: #eef0f4;
      --muted: #9aa2b1;
      --dim: #737b8b;
      --border: #2e333e;
      --accent: #60a5fa;
      --accent-fg: #0b1120;
      --solid: #eef0f4;
      --solid-fg: #14161a;
      --done: #4ade80;
      --working: #fbbf24;
      --blocked: #f87171;
    }
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; background: var(--bg); color: var(--fg); font: var(--text-md)/1.5 var(--font); }
  .app { display: grid; grid-template-columns: 270px 1fr; height: 100vh; }
  .sidebar { background: var(--chrome); border-right: 1px solid var(--border); display: flex; flex-direction: column; overflow: hidden; }
  .side-hdr { padding: 10px 12px; border-bottom: 1px solid var(--border); display: flex; align-items: center; justify-content: space-between; font-size: var(--text-sm); font-weight: 600; }
  .badge { font-size: var(--text-xs); padding: 1px 6px; border-radius: var(--radius-sm); background: color-mix(in srgb, var(--accent) 18%, transparent); color: var(--accent); font-weight: 600; }
  .side-list { flex: 1; overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 4px; }
  .row { padding: 7px 9px; border-radius: var(--radius-md); cursor: pointer; background: var(--surface); border: 1px solid transparent; display: flex; flex-direction: column; gap: 2px; }
  .row:hover { background: var(--hover); }
  .row.active { background: var(--selected); border-color: color-mix(in srgb, var(--accent) 35%, transparent); }
  .row-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  .row-title { font-size: var(--text-sm); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .row-meta { font-size: var(--text-xs); color: var(--dim); display: flex; align-items: center; gap: 6px; }
  .main { display: flex; flex-direction: column; min-width: 0; height: 100vh; }
  .page-hdr { min-height: 32px; padding: 6px 16px; border-bottom: 1px solid var(--border); display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: var(--text-xs); color: var(--muted); }
  .page-hdr-left { display: flex; align-items: center; gap: 6px; min-width: 0; overflow: hidden; }
  .page-hdr-title { font-size: var(--text-sm); font-weight: 500; color: var(--fg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .page-hdr-tid { font-size: var(--text-xs); color: var(--dim); flex: none; }
  .page-hdr-right { font-size: var(--text-xs); color: var(--muted); flex: none; }
  .page-scroll { flex: 1; overflow-y: auto; padding: 16px 24px 24px; }
  .page-inner { max-width: 820px; margin: 0 auto; }
  .composer-dock { background: var(--bg); border-top: 1px solid var(--border); padding: 8px 16px 10px; display: flex; flex-direction: column; }
  .attached-strip { margin: 0 6px; padding: 5px 10px; border-radius: var(--radius-lg) var(--radius-lg) 0 0; background: var(--raised); border: 1px solid var(--border); border-bottom: none; display: flex; flex-direction: column; gap: 4px; max-height: 180px; overflow-y: auto; font-size: var(--text-sm); }
  .attached-top { display: flex; align-items: center; justify-content: space-between; }
  #staged-rows { display: flex; flex-direction: column; gap: 4px; }
  .staged-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .staged-label { flex: 0 0 180px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .staged-details { flex: 1; min-width: 0; padding: 3px 8px; border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--surface, var(--bg)); color: inherit; font: inherit; }
  .staged-x { flex: none; width: 24px; height: 24px; border: none; border-radius: var(--radius-md); background: none; color: var(--dim, inherit); cursor: pointer; }
  .staged-x:hover { background: var(--hover, var(--raised)); }
  .attached-left { display: flex; align-items: center; gap: 6px; }
  .composer-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 8px; display: flex; flex-direction: column; gap: 6px; }
  .composer-card:focus-within { border-color: var(--accent); }
  .composer-top { display: flex; align-items: flex-start; gap: 6px; }
  .composer-ta { width: 100%; border: none !important; background: transparent !important; resize: vertical; outline: none; padding: 2px 4px !important; min-height: 44px; max-height: 200px; font: var(--text-md)/1.45 var(--font); color: var(--fg); }
  .composer-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .composer-hint { font-size: var(--text-xs); color: var(--dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .stack { display: flex; flex-direction: column; gap: 12px; }
  .stack.row-dir { flex-direction: row; flex-wrap: wrap; }
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 14px; display: flex; flex-direction: column; gap: 10px; }
  .card.sunk { background: var(--raised); }
  .card.clear { background: transparent; border: none; padding: 0; }
  .card-hdr-title { font-size: var(--text-lg); font-weight: 600; }
  .card-hdr-sub { font-size: var(--text-sm); color: var(--muted); }
  .inline-hdr-title { font-size: 14px; font-weight: 600; }
  .inline-hdr-sub { font-size: 12.5px; color: var(--muted); margin-top: 2px; }
  .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; }
  .kpi-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; }
  .icon-text { display: flex; align-items: center; gap: 8px; }
  .icon-badge { width: 22px; height: 22px; border-radius: 6px; background: var(--raised); border: 1px solid var(--border); display: inline-flex; align-items: center; justify-content: center; font-size: 11px; color: var(--muted); flex: none; }
  .icon-badge.success { color: #16a34a; border-color: rgba(22,163,74,.35); }
  .icon-badge.info { color: var(--accent); border-color: rgba(37,99,235,.35); }
  .icon-badge.warning { color: #d97706; border-color: rgba(217,119,6,.35); }
  .icon-badge.error { color: #dc2626; border-color: rgba(220,38,38,.35); }
  .metric-val { font-size: 20px; font-weight: 700; letter-spacing: -0.01em; }
  .metric-sub { font-size: 12px; color: var(--muted); margin-left: 6px; font-weight: 400; }
  .img-block { max-width: 100%; border-radius: 8px; border: 1px solid var(--border); display: block; }
  .img-gallery { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
  .callout { padding: 10px 12px; border-radius: var(--radius-md); background: var(--raised); border-left: 3px solid var(--accent); display: flex; flex-direction: column; gap: 2px; }
  .callout.warning { border-left-color: var(--working); }
  .callout.success { border-left-color: var(--done); }
  .callout.danger, .callout.error { border-left-color: var(--blocked); }
  .callout-title { font-weight: 600; font-size: var(--text-md); }
  .callout-body { color: var(--muted); font-size: var(--text-sm); }
  .tags { display: flex; flex-wrap: wrap; gap: 6px; }
  .tag { font-size: var(--text-xs); padding: 2px 8px; border-radius: 999px; background: var(--raised); border: 1px solid var(--border); color: var(--muted); }
  .tag.info { color: var(--accent); } .tag.success { color: var(--done); } .tag.warning { color: var(--working); } .tag.danger { color: var(--blocked); }
  .btns { display: flex; flex-wrap: wrap; gap: 6px; }
  .btns.col-dir { flex-direction: column; align-items: flex-start; }
  .btn { padding: 5px 12px; border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--raised); color: var(--fg); font: 500 var(--text-sm) var(--font); cursor: pointer; }
  .btn:hover:not(:disabled) { background: var(--hover); }
  .btn:focus-visible, .expand-btn:focus-visible, .opt-card:focus-visible, .tab-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .btn:disabled { cursor: default; opacity: 0.5; }
  .btn.ghost { background: transparent; border-color: transparent; color: var(--muted); padding: 5px 8px; }
  .btn.ghost:hover:not(:disabled) { background: var(--hover); color: var(--fg); }
  .btn.primary { background: var(--solid); color: var(--solid-fg); border-color: var(--solid); }
  .btn.primary:hover:not(:disabled) { opacity: 0.9; background: var(--solid); }
  .btn.accent { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); font-weight: 600; }
  .btn.accent:hover:not(:disabled) { opacity: 0.9; background: var(--accent); }
  .btn.selected { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); }
  .btn.selected:hover:not(:disabled) { opacity: 0.9; background: var(--accent); }
  .btn.destructive { background: var(--blocked); color: #fff; border-color: var(--blocked); }
  .btn.destructive:hover:not(:disabled) { opacity: 0.9; background: var(--blocked); }
  .opt-cards { display: flex; flex-direction: column; gap: 6px; }
  .opt-card { text-align: left; padding: 10px 12px; border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--bg); color: var(--fg); cursor: pointer; }
  .opt-card:hover:not(:disabled) { background: var(--hover); }
  .opt-card:disabled { opacity: 0.55; cursor: default; }
  .opt-card.selected { border-color: var(--accent); background: var(--selected); }
  .opt-card-title { font-weight: 600; font-size: var(--text-md); }
  .opt-card-desc { font-size: var(--text-sm); color: var(--muted); margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; font-size: var(--text-sm); }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); }
  th { color: var(--muted); font-weight: 600; font-size: var(--text-xs); }
  pre { margin: 0; padding: 10px 12px; border-radius: var(--radius-md); background: var(--raised); border: 1px solid var(--border); overflow-x: auto; font: var(--text-sm)/1.45 var(--mono); }
  code { font-family: var(--mono); font-size: 0.92em; background: var(--raised); padding: 1px 4px; border-radius: var(--radius-sm); }
  pre code { background: none; padding: 0; }
  hr { border: none; border-top: 1px solid var(--border); margin: 4px 0; }
  input[type="text"], textarea, select { width: 100%; padding: 7px 9px; border-radius: var(--radius-md); border: 1px solid var(--border); background: var(--bg); color: var(--fg); font: var(--text-md) var(--font); }
  label.field-lbl { display: block; font-weight: 600; font-size: var(--text-sm); margin-bottom: 4px; }
  .choice-list { display: flex; flex-direction: column; gap: 6px; }
  .choice-item { display: flex; align-items: flex-start; gap: 8px; padding: 7px 10px; border-radius: var(--radius-md); background: var(--bg); border: 1px solid var(--border); cursor: pointer; }
  .choice-item:hover { background: var(--hover); }
  .tabs-bar { display: flex; gap: 4px; border-bottom: 1px solid var(--border); padding-bottom: 6px; }
  .tab-btn { padding: 4px 10px; border-radius: var(--radius-md); border: none; background: transparent; color: var(--muted); cursor: pointer; font: 500 var(--text-sm) var(--font); }
  .tab-btn:hover { background: var(--hover); color: var(--fg); }
  .tab-btn.active { background: var(--selected); color: var(--fg); }
  details { border: 1px solid var(--border); border-radius: var(--radius-md); padding: 8px 10px; background: var(--bg); }
  summary { cursor: pointer; font-weight: 600; font-size: var(--text-md); }
  .step { display: flex; gap: 10px; align-items: flex-start; }
  .step-num { width: 22px; height: 22px; border-radius: 999px; background: var(--raised); border: 1px solid var(--border); display: grid; place-items: center; font-size: var(--text-xs); font-weight: 600; flex: none; }
  .empty { max-width: 560px; margin: 48px auto; display: flex; flex-direction: column; gap: 10px; color: var(--muted); }
  .chart-bars { display: flex; flex-direction: column; gap: 6px; }
  .hbar-row { display: grid; grid-template-columns: 120px 1fr 48px; align-items: center; gap: 8px; font-size: var(--text-sm); }
  .hbar-track { height: 10px; background: var(--raised); border-radius: 999px; overflow: hidden; }
  .hbar-fill { height: 100%; border-radius: 999px; }
  .vbars { display: flex; align-items: flex-end; gap: 10px; height: 120px; padding-top: 10px; }
  .vbar-col { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 4px; height: 100%; justify-content: flex-end; }
  .vbar-fill { width: 100%; max-width: 36px; border-radius: var(--radius-sm) var(--radius-sm) 0 0; }
  .legend { display: flex; flex-wrap: wrap; gap: 10px; font-size: var(--text-xs); color: var(--muted); margin-top: 4px; }
  .legend-dot { width: 8px; height: 8px; border-radius: 999px; display: inline-block; margin-right: 4px; }
  .err-box { padding: 10px 12px; border-radius: var(--radius-md); border: 1px solid var(--blocked); background: color-mix(in srgb, var(--blocked) 10%, transparent); color: var(--blocked); font-family: var(--mono); font-size: var(--text-xs); white-space: pre-wrap; margin-bottom: 12px; }
</style>
</head>
<body>
<div class="app">
  <aside class="sidebar">
    <div class="side-hdr">
      <span>openui-dashboard</span>
      <span class="badge" id="total-waiting">0</span>
    </div>
    <div class="side-list" id="side-list"></div>
  </aside>
  <main class="main">
    <div class="page-hdr" id="page-hdr">Standalone fallback — Copy answers to paste into any agent</div>
    <div class="page-scroll"><div class="page-inner" id="page-root"></div></div>
    <div class="composer-dock" id="composer-dock" style="display:none">
      <div class="attached-strip" id="attached-strip" style="display:none">
        <div class="attached-top">
          <div class="attached-left">
            <span class="badge" id="staged-badge">0</span>
            <span id="staged-count"></span>
          </div>
          <button class="btn ghost" id="btn-clear-staged" type="button" style="padding:2px 6px;font-size:11px">Clear staged</button>
        </div>
        <div id="staged-rows"></div>
      </div>
      <div class="composer-card">
        <textarea class="composer-ta" id="composer-ta" rows="2" placeholder="Add context, follow-up questions, or a note for this agent…"></textarea>
        <div class="composer-foot">
          <span class="composer-hint">Enter adds a new line · Copy pastes with [openui-dashboard]</span>
          <div class="btns">
            <button class="btn ghost" id="btn-clear" type="button" style="display:none">Clear</button>
            <button class="btn accent" id="btn-copy" type="button">Copy</button>
          </div>
        </div>
      </div>
    </div>
  </main>
</div>
<script type="module">
import { buildFormPayload, extractButtonAction as extractBtn, formatAnswers, formatDuration, parentPageId, parseDashboardLink } from "/core.js";
const PALETTE = ["#2563eb","#16a34a","#d97706","#dc2626","#7c3aed","#0891b2"];
let data = { pages: [], pagesDir: "", manualPath: "" };
let selectedId = null;
const stagedByPage = new Map(); // pageId -> Map(ctrlKey, {label, message})
const noteByPage = new Map();   // pageId -> string
// pageId -> Map(ctrlKey, details). Kept through unstage and re-pick so a
// slip doesn't lose typing; cleared on Clear.
const detailsByPage = new Map();
let focusDetailsKey = null;     // ctrlKey whose details box takes focus on next render
const formState = new Map();    // pageId::formKey -> Map(name, val)
const tabState = new Map();     // tabId -> index

function ageStr(ms) {
  return ms ? formatDuration(Math.max(0, Date.now() - ms), { subMinute: "<1m" }) : "";
}

function getStaged(pageId) {
  if (!stagedByPage.has(pageId)) stagedByPage.set(pageId, new Map());
  return stagedByPage.get(pageId);
}

function getFormMap(pageId, formKey) {
  const k = pageId + "::" + formKey;
  if (!formState.has(k)) formState.set(k, new Map());
  return formState.get(k);
}

function getDetails(pageId) {
  if (!detailsByPage.has(pageId)) detailsByPage.set(pageId, new Map());
  return detailsByPage.get(pageId);
}

// Staged answers in the order their questions appear on the page.
function stagedInPageOrder(pageId) {
  const page = data.pages.find((p) => p.pageId === pageId);
  const order = new Map((page?.controls || []).map((c, i) => [c.key, i]));
  return [...getStaged(pageId).entries()].sort(
    ([a], [b]) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity)
  );
}

function formatStaged(pageId) {
  const pageDir = data.pagesDir ? data.pagesDir + "/" + pageId : "";
  const details = getDetails(pageId);
  const items = stagedInPageOrder(pageId).map(([k, it]) => ({ ...it, details: details.get(k) || "" }));
  return formatAnswers(items, noteByPage.get(pageId) || "", pageDir);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

function stageAnswer(pageId, ctrlKey, label, message, { toggle = true } = {}) {
  const m = getStaged(pageId);
  const cur = m.get(ctrlKey);
  if (toggle && cur && cur.message === message) m.delete(ctrlKey);
  else {
    m.set(ctrlKey, { label, message });
    focusDetailsKey = ctrlKey;
  }
  render();
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = String(text);
  return e;
}

function renderMarkdown(text) {
  const wrap = el("div", "md");
  const lines = String(text ?? "").split("\\n");
  for (const line of lines) {
    if (!line.trim()) continue;
    const p = el("div");
    p.style.marginBottom = "4px";
    const parts = line.split(/(\`[^\`]+\`|\\*\\*[^*]+\\*\\*)/g);
    for (const part of parts) {
      if (part.startsWith("\`") && part.endsWith("\`")) p.appendChild(el("code", "", part.slice(1, -1)));
      else if (part.startsWith("**") && part.endsWith("**")) p.appendChild(el("strong", "", part.slice(2, -2)));
      else p.appendChild(document.createTextNode(part));
    }
    wrap.appendChild(p);
  }
  return wrap;
}

function renderNode(node, page, ctx = {}) {
  if (!node || typeof node !== "object") return document.createTextNode("");
  const p = node.props || {};
  const t = node.typeName;
  const staged = getStaged(page.pageId);

  if (t === "Stack") {
    const d = el("div", "stack" + (p.direction === "row" ? " row-dir" : ""));
    for (const c of p.children || []) d.appendChild(renderNode(c, page, ctx));
    return d;
  }
  if (t === "Card") {
    const d = el("div", "card " + (p.variant || "card"));
    for (const c of p.children || []) d.appendChild(renderNode(c, page, ctx));
    return d;
  }
  if (t === "CardHeader") {
    const d = el("div");
    if (p.title) d.appendChild(el("div", "card-hdr-title", p.title));
    if (p.subtitle) d.appendChild(el("div", "card-hdr-sub", p.subtitle));
    return d;
  }
  if (t === "InlineHeader") {
    const d = el("div");
    if (p.title || p.heading) d.appendChild(el("div", "inline-hdr-title", p.title || p.heading));
    if (p.subtitle || p.description) d.appendChild(el("div", "inline-hdr-sub", p.subtitle || p.description));
    return d;
  }
  if (t === "OverviewCardBlock") {
    const d = el("div", "kpi-grid");
    for (const c of p.items || p.cards || []) d.appendChild(renderNode(c, page, ctx));
    return d;
  }
  if (t === "OverviewCardItem") {
    const d = el("div", "kpi-card");
    const top = p.top ?? p.label;
    const bottom = p.bottom ?? p.metric;
    if (top) d.appendChild(typeof top === "string" ? el("div", "inline-hdr-title", top) : renderNode(top, page, ctx));
    if (bottom) d.appendChild(typeof bottom === "string" ? el("div", "metric-val", bottom) : renderNode(bottom, page, ctx));
    if (p.description) d.appendChild(el("div", "inline-hdr-sub", p.description));
    return d;
  }
  if (t === "Icon") {
    const name = String(p.name || "").toLowerCase();
    const sym = name.includes("check") ? "✓" : name.includes("alert") || name.includes("warn") ? "!" : name.includes("help") ? "?" : name.includes("zap") ? "⚡" : name.includes("git") ? "⎇" : "•";
    return el("span", "icon-badge " + (p.variant || ""), sym);
  }
  if (t === "IconText") {
    const d = el("div", "icon-text");
    if (p.icon) {
      const ic = renderNode(p.icon, page, ctx);
      const v = p.iconVariant || p.variant;
      if (v && ic.classList) ic.classList.add(v);
      d.appendChild(ic);
    }
    const textWrap = el("div");
    if (p.title || p.text) textWrap.appendChild(el("div", "inline-hdr-title", p.title || p.text));
    if (p.subtitle || p.description) textWrap.appendChild(el("div", "inline-hdr-sub", p.subtitle || p.description));
    d.appendChild(textWrap);
    return d;
  }
  if (t === "MetricIndicatorInline") {
    const d = el("div");
    d.appendChild(el("span", "metric-val", p.value ?? p.label ?? ""));
    if (p.subtext || p.subtitle || p.delta) d.appendChild(el("span", "metric-sub", p.subtext || p.subtitle || p.delta));
    return d;
  }
  if (t === "ImageBlock") {
    const d = el("div", "stack");
    const src = String(p.src || "");
    if (src.startsWith("http://") || src.startsWith("https://") || src.startsWith("data:image/")) {
      const img = el("img", "img-block");
      img.src = src;
      img.alt = p.alt || "";
      d.appendChild(img);
    } else if (src) {
      d.appendChild(el("div", "inline-hdr-sub", (p.alt ? p.alt + " — " : "") + src));
    }
    return d;
  }
  if (t === "ImageGallery") {
    const d = el("div", "img-gallery");
    for (const item of p.images || p.items || []) {
      d.appendChild(renderNode(item?.typeName ? item : { typeName: "ImageBlock", props: item }, page, ctx));
    }
    return d;
  }
  if (t === "TextContent" || t === "MarkDownRenderer") {
    return renderMarkdown(p.text ?? p.textMarkdown ?? "");
  }
  if (t === "Callout" || t === "TextCallout") {
    const d = el("div", "callout " + (p.variant || "info"));
    if (p.title) d.appendChild(el("div", "callout-title", p.title));
    if (p.description) d.appendChild(el("div", "callout-body", p.description));
    return d;
  }
  if (t === "TagBlock") {
    const d = el("div", "tags");
    for (const tg of p.tags || []) {
      if (typeof tg === "string") d.appendChild(el("span", "tag", tg));
      else d.appendChild(el("span", "tag " + (tg?.props?.variant || ""), tg?.props?.text || ""));
    }
    return d;
  }
  if (t === "Tag") return el("span", "tag " + (p.variant || ""), p.text || "");
  if (t === "Separator") return el("hr");
  if (t === "CodeBlock") {
    const pre = el("pre");
    pre.appendChild(el("code", "", p.codeString ?? ""));
    return pre;
  }
  if (t === "Steps") {
    const d = el("div", "stack");
    const items = p.items || p.steps || [];
    items.forEach((s, i) => {
      const row = el("div", "step");
      row.appendChild(el("div", "step-num", i + 1));
      const body = el("div");
      body.appendChild(el("div", "callout-title", s?.props?.title || ""));
      if (s?.props?.details) body.appendChild(el("div", "callout-body", s.props.details));
      row.appendChild(body);
      d.appendChild(row);
    });
    return d;
  }
  if (t === "ListBlock") {
    const d = el("div", "stack");
    for (const it of p.items || []) {
      const card = el("div", "choice-item");
      const body = el("div");
      body.appendChild(el("div", "callout-title", it?.props?.title || ""));
      if (it?.props?.subtitle) body.appendChild(el("div", "callout-body", it.props.subtitle));
      card.appendChild(body);
      d.appendChild(card);
    }
    return d;
  }
  if (t === "Table") {
    const tbl = el("table");
    const cols = p.columns || [];
    const thead = el("thead");
    const htr = el("tr");
    for (const c of cols) htr.appendChild(el("th", "", c?.props?.label || ""));
    thead.appendChild(htr);
    tbl.appendChild(thead);
    const tbody = el("tbody");
    const rows = Math.max(0, ...cols.map((c) => (c?.props?.data || []).length));
    for (let r = 0; r < rows; r++) {
      const tr = el("tr");
      for (const c of cols) tr.appendChild(el("td", "", (c?.props?.data || [])[r] ?? ""));
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    return tbl;
  }
  if (t === "SingleStackedBarChart") {
    const wrap = el("div", "stack");
    const segs = Array.isArray(p.labels)
      ? p.labels.map((lbl, i) => ({ category: String(lbl), value: Number((p.values || [])[i]) || 0 }))
      : (p.segments || []);
    const total = segs.reduce((s, x) => s + Math.max(0, Number(x.value) || 0), 0) || 1;
    const bar = el("div");
    bar.style.cssText = "display:flex;height:12px;border-radius:999px;overflow:hidden;background:var(--raised)";
    const leg = el("div", "legend");
    segs.forEach((s, i) => {
      const c = PALETTE[i % PALETTE.length];
      const v = Math.max(0, Number(s.value) || 0);
      if (v > 0) {
        const seg = el("div");
        seg.style.cssText = "height:100%;background:" + c + ";width:" + (v / total * 100) + "%";
        bar.appendChild(seg);
      }
      const item = el("span");
      const dot = el("span", "legend-dot"); dot.style.background = c;
      item.appendChild(dot);
      item.appendChild(document.createTextNode(s.category + ": " + v));
      leg.appendChild(item);
    });
    wrap.appendChild(bar); wrap.appendChild(leg);
    return wrap;
  }
  if (t === "HorizontalBarChart" || t === "BarChart") {
    const labels = p.labels || [];
    const series = p.series || [];
    const vals = series.flatMap((s) => s?.props?.values || []).map(Number);
    const maxV = Math.max(1, ...vals);
    if (t === "HorizontalBarChart") {
      const wrap = el("div", "chart-bars");
      const firstVals = series[0]?.props?.values || [];
      labels.forEach((lbl, i) => {
        const v = Number(firstVals[i]) || 0;
        const row = el("div", "hbar-row");
        row.appendChild(el("span", "", lbl));
        const track = el("div", "hbar-track");
        const fill = el("div", "hbar-fill");
        fill.style.width = (v / maxV * 100) + "%";
        fill.style.background = PALETTE[i % PALETTE.length];
        track.appendChild(fill);
        row.appendChild(track);
        row.appendChild(el("span", "", v));
        wrap.appendChild(row);
      });
      return wrap;
    }
    const wrap = el("div", "vbars");
    const firstVals = series[0]?.props?.values || [];
    labels.forEach((lbl, i) => {
      const v = Number(firstVals[i]) || 0;
      const col = el("div", "vbar-col");
      const fill = el("div", "vbar-fill");
      fill.style.height = Math.max(4, v / maxV * 95) + "%";
      fill.style.background = PALETTE[i % PALETTE.length];
      col.appendChild(el("span", "row-meta", v));
      col.appendChild(fill);
      col.appendChild(el("span", "row-meta", lbl));
      wrap.appendChild(col);
    });
    return wrap;
  }
  if (t === "LineChart") {
    const labels = p.labels || [];
    const series = p.series || [];
    const vals = series.flatMap((s) => s?.props?.values || []).map(Number);
    const maxV = Math.max(1, ...vals), minV = Math.min(0, ...vals), span = (maxV - minV) || 1;
    const W = 520, H = 140, pad = 20;
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.style.width = "100%"; svg.style.maxWidth = W + "px"; svg.style.height = "150px";
    const leg = el("div", "legend");
    series.forEach((s, si) => {
      const c = PALETTE[si % PALETTE.length];
      const vs = s?.props?.values || [];
      const pts = vs.map((v, i) => {
        const x = pad + (vs.length > 1 ? (i / (vs.length - 1)) * (W - pad * 2) : (W - pad * 2) / 2);
        const y = H - pad - ((Number(v) - minV) / span) * (H - pad * 2);
        return x.toFixed(1) + "," + y.toFixed(1);
      }).join(" ");
      const poly = document.createElementNS(svgNS, "polyline");
      poly.setAttribute("fill", "none"); poly.setAttribute("stroke", c); poly.setAttribute("stroke-width", "2.2");
      poly.setAttribute("points", pts);
      svg.appendChild(poly);
      const item = el("span");
      const dot = el("span", "legend-dot"); dot.style.background = c;
      item.appendChild(dot); item.appendChild(document.createTextNode(s?.props?.category || ("Series " + (si + 1))));
      leg.appendChild(item);
    });
    const wrap = el("div"); wrap.appendChild(svg); wrap.appendChild(leg);
    return wrap;
  }
  if (t === "PieChart") {
    const slices = Array.isArray(p.labels)
      ? p.labels.map((lbl, i) => ({ category: String(lbl), value: Number((p.values || [])[i]) || 0 }))
      : (p.slices || []);
    const total = slices.reduce((s, x) => s + Math.max(0, Number(x.value) || 0), 0) || 1;
    let acc = 0;
    const stops = slices.map((s, i) => {
      const start = (acc / total) * 100;
      acc += Math.max(0, Number(s.value) || 0);
      const end = (acc / total) * 100;
      return PALETTE[i % PALETTE.length] + " " + start.toFixed(1) + "% " + end.toFixed(1) + "%";
    });
    const wrap = el("div", "stack row-dir");
    wrap.style.alignItems = "center";
    const pie = el("div");
    pie.style.cssText = "width:100px;height:100px;border-radius:50%;background:conic-gradient(" + (stops.length ? stops.join(",") : "var(--raised) 0% 100%") + ");flex:none";
    const leg = el("div", "stack");
    leg.style.gap = "4px";
    slices.forEach((s, i) => {
      const v = Math.max(0, Number(s.value) || 0);
      const row = el("div", "row-meta");
      const dot = el("span", "legend-dot"); dot.style.background = PALETTE[i % PALETTE.length];
      row.appendChild(dot);
      row.appendChild(document.createTextNode(s.category + " — " + v + " (" + ((v / total) * 100).toFixed(1) + "%)"));
      leg.appendChild(row);
    });
    wrap.appendChild(pie); wrap.appendChild(leg);
    return wrap;
  }
  if (t === "Tabs") {
    const items = p.items || [];
    const tid = page.pageId + "::tabs::" + (node.statementId || "t");
    const active = Math.min(tabState.get(tid) ?? 0, Math.max(0, items.length - 1));
    const wrap = el("div", "stack");
    const bar = el("div", "tabs-bar");
    items.forEach((it, i) => {
      const b = el("button", "tab-btn" + (i === active ? " active" : ""), it?.props?.trigger || ("Tab " + (i + 1)));
      b.onclick = () => { tabState.set(tid, i); render(); };
      bar.appendChild(b);
    });
    wrap.appendChild(bar);
    const cur = items[active];
    if (cur) for (const c of cur?.props?.content || []) wrap.appendChild(renderNode(c, page, ctx));
    return wrap;
  }
  if (t === "Accordion") {
    const wrap = el("div", "stack");
    for (const it of p.items || []) {
      const det = el("details");
      det.appendChild(el("summary", "", it?.props?.trigger || ""));
      const body = el("div", "stack"); body.style.marginTop = "8px";
      for (const c of it?.props?.content || []) body.appendChild(renderNode(c, page, ctx));
      det.appendChild(body);
      wrap.appendChild(det);
    }
    return wrap;
  }
  if (t === "Buttons") {
    const outer = el("div", "stack");
    outer.style.gap = "6px";
    const ctrlKey = node._ctrlKey || ctx.ctrlKey;
    const row = el("div", "btns" + (p.direction === "column" ? " col-dir" : ""));
    for (const b of p.buttons || []) row.appendChild(renderNode(b, page, { ...ctx, ctrlKey, insideButtons: true }));
    outer.appendChild(row);
    return outer;
  }
  if (t === "Button" || t === "IconButton") {
    const act = extractBtn(node);
    const ctrlKey = node._ctrlKey || ctx.ctrlKey;
    const isSel = !ctx.onFormSubmit && ctrlKey && staged.get(ctrlKey)?.message === act.message;
    const cls = "btn " + (isSel ? "selected" : p.type === "destructive" ? "destructive" : (p.variant || "primary"));
    const b = el("button", cls, act.label || p.icon || "Action");
    b.type = "button";
    b.onclick = () => {
      if (act.kind === "open_url") {
        const dashTarget = parseDashboardLink(act.url);
        if (dashTarget) {
          if (data.pages.some((p) => p.pageId === dashTarget)) { selectedId = dashTarget; render(); }
          return;
        }
        if (/^https?:\\/\\//i.test(act.url)) window.open(act.url, "_blank", "noopener");
        return;
      }
      if (ctx.onFormSubmit) { ctx.onFormSubmit(act); return; }
      if (ctrlKey) stageAnswer(page.pageId, ctrlKey, act.label || p.icon || "Action", act.message);
    };
    return b;
  }
  if (t === "Form") {
    const fkey = node._ctrlKey;
    const fmap = getFormMap(page.pageId, fkey);
    const wrap = el("div", "stack");
    const stageCurrentForm = (act, { rerender = true } = {}) => {
      if (!fkey) return;
      const meta = page.formMeta?.[fkey];
      const prev = staged.get(fkey);
      const btnLabel = act?.label ?? prev?.buttonLabel;
      const btnMsg = act?.message ?? prev?.buttonMessage;
      const { label, message } = buildFormPayload(meta, fmap, btnLabel, btnMsg);
      staged.set(fkey, { label, message, buttonLabel: btnLabel ?? null, buttonMessage: btnMsg ?? null });
      if (act) focusDetailsKey = fkey;
      if (rerender) render();
    };
    const submit = (act) => stageCurrentForm(act, { rerender: true });
    for (const c of p.fields || []) wrap.appendChild(renderNode(c, page, { formKey: fkey, fmap, stageCurrentForm }));
    if (p.buttons) wrap.appendChild(renderNode(p.buttons, page, { ctrlKey: fkey, onFormSubmit: submit }));
    return wrap;
  }
  if (t === "FormControl") {
    const wrap = el("div");
    if (p.label) wrap.appendChild(el("label", "field-lbl", p.label));
    if (p.input) wrap.appendChild(renderNode(p.input, page, ctx));
    if (p.hint) wrap.appendChild(el("div", "row-meta", p.hint));
    return wrap;
  }
  if (t === "OptionCards") {
    const fmap = ctx.fmap;
    const name = p.name || "choice";
    const multi = p.type === "multiple" || Boolean(p.multi);
    const cur = fmap?.get(name) ?? p.defaultValue ?? (multi ? [] : "");
    const grid = el("div", "opt-cards");
    for (const opt of (p.items || p.options || [])) {
      const op = opt?.props || {};
      const val = String(op.value ?? op.title ?? "");
      const sel = multi ? (Array.isArray(cur) && cur.includes(val)) : cur === val;
      const card = el("button", "opt-card" + (sel ? " selected" : ""));
      card.type = "button";
      card.disabled = Boolean(op.disabled);
      card.appendChild(el("div", "opt-card-title", op.title || val));
      const desc = op.subtitle || op.description;
      if (desc) card.appendChild(el("div", "opt-card-desc", desc));
      card.onclick = () => {
        if (!fmap || op.disabled) return;
        if (multi) {
          const arr = Array.isArray(cur) ? [...cur] : [];
          const idx = arr.indexOf(val);
          if (idx >= 0) arr.splice(idx, 1); else arr.push(val);
          fmap.set(name, arr);
        } else fmap.set(name, val);
        if (ctx.stageCurrentForm) ctx.stageCurrentForm(null, { rerender: true });
        else render();
      };
      grid.appendChild(card);
    }
    return grid;
  }
  if (t === "RadioGroup" || t === "CheckBoxGroup" || t === "SwitchGroup") {
    const fmap = ctx.fmap;
    const name = p.name || "group";
    const isRadio = t === "RadioGroup";
    const defaults = {};
    if (!isRadio) {
      for (const it of p.items || []) {
        const ip = it?.props || {};
        if (ip.name && ip.defaultChecked) defaults[ip.name] = true;
      }
    }
    const cur = fmap?.get(name) ?? (isRadio ? (p.value ?? p.defaultValue ?? "") : (p.value ?? defaults));
    const list = el("div", "choice-list");
    for (const it of p.items || []) {
      const ip = it?.props || {};
      const key = isRadio ? ip.value : (ip.name || ip.label);
      const lbl = el("label", "choice-item");
      const inp = el("input");
      inp.type = isRadio ? "radio" : "checkbox";
      inp.checked = isRadio ? cur === key : Boolean(cur?.[key]);
      inp.onchange = () => {
        if (!fmap) return;
        if (isRadio) fmap.set(name, key);
        else {
          const next = { ...(typeof cur === "object" ? cur : {}) };
          next[key] = inp.checked;
          fmap.set(name, next);
        }
        if (ctx.stageCurrentForm) ctx.stageCurrentForm(null, { rerender: true });
        else render();
      };
      lbl.appendChild(inp);
      const txt = el("div");
      txt.appendChild(el("div", "callout-title", ip.label || key));
      if (ip.description) txt.appendChild(el("div", "callout-body", ip.description));
      lbl.appendChild(txt);
      list.appendChild(lbl);
    }
    return list;
  }
  if (t === "Select") {
    const fmap = ctx.fmap;
    const name = p.name || "select";
    const sel = el("select");
    if (p.placeholder) { const o = el("option", "", p.placeholder); o.value = ""; sel.appendChild(o); }
    for (const it of p.items || []) {
      const ip = it?.props || {};
      const o = el("option", "", ip.label || ip.value);
      o.value = ip.value;
      sel.appendChild(o);
    }
    sel.value = fmap?.get(name) ?? p.value ?? p.defaultValue ?? "";
    sel.onchange = () => {
      fmap?.set(name, sel.value);
      ctx.stageCurrentForm?.(null, { rerender: true });
    };
    return sel;
  }
  if (t === "Input" || t === "TextArea") {
    const fmap = ctx.fmap;
    const name = p.name || "text";
    const inp = el(t === "TextArea" ? "textarea" : "input");
    if (t === "Input") inp.type = "text";
    else inp.rows = p.rows || 3;
    inp.placeholder = p.placeholder || "";
    inp.value = fmap?.get(name) ?? p.value ?? "";
    inp.oninput = () => {
      fmap?.set(name, inp.value);
      ctx.stageCurrentForm?.(null, { rerender: false });
    };
    inp.onchange = () => {
      fmap?.set(name, inp.value);
      ctx.stageCurrentForm?.(null, { rerender: true });
    };
    return inp;
  }
  const unk = el("span", "", "[" + t + "]");
  unk.style.cssText = "color:var(--dim);font-size:11px;font-family:ui-monospace,monospace";
  return unk;
}

function render() {
  const list = document.getElementById("side-list");
  list.innerHTML = "";
  const totalWaiting = data.pages.reduce((s, p) => s + (p.waitingCount || 0), 0);
  document.getElementById("total-waiting").textContent = totalWaiting + " waiting";

  if (!selectedId || !data.pages.some((p) => p.pageId === selectedId)) {
    selectedId = data.pages[0]?.pageId || null;
  }

  for (const p of data.pages) {
    const row = el("div", "row" + (p.pageId === selectedId ? " active" : ""));
    const top = el("div", "row-top");
    top.appendChild(el("span", "row-title", p.space_name + " · " + p.agent));
    if (p.waitingCount > 0) top.appendChild(el("span", "badge", p.waitingCount));
    row.appendChild(top);
    row.appendChild(el("div", "row-meta", p.pageId + " · updated " + ageStr(p.updated_at)));
    row.onclick = () => { selectedId = p.pageId; render(); };
    list.appendChild(row);
  }

  const root = document.getElementById("page-root");
  const hdr = document.getElementById("page-hdr");
  const dock = document.getElementById("composer-dock");
  const strip = document.getElementById("attached-strip");
  const ta = document.getElementById("composer-ta");
  const clearBtn = document.getElementById("btn-clear");
  const copyBtnEl = document.getElementById("btn-copy");
  root.innerHTML = "";

  const page = data.pages.find((p) => p.pageId === selectedId);
  if (!page) {
    hdr.textContent = "Watching " + (data.pagesDir || "~/.openui-dashboard/pages");
    dock.style.display = "none";
    const empty = el("div", "empty");
    empty.appendChild(el("div", "card-hdr-title", "No agent pages yet"));
    empty.appendChild(el("div", "", "Point any coding agent at the manual and have it write OpenUI Lang patches under " + data.pagesDir + "/<session>/patches/."));
    const prompt = "Read " + data.manualPath + " and keep a live OpenUI dashboard under " + data.pagesDir + "/<session>/patches/ with current state, pending decisions, and recommendations.";
    empty.appendChild(el("pre", "", prompt));
    const copyBtn = el("button", "btn primary", "Copy prompt for agent");
    copyBtn.style.alignSelf = "flex-start";
    copyBtn.onclick = async () => { await copyText(prompt); copyBtn.textContent = "Copied!"; setTimeout(() => copyBtn.textContent = "Copy prompt for agent", 1500); };
    empty.appendChild(copyBtn);
    root.appendChild(empty);
    return;
  }

  hdr.innerHTML = "";
  const hdrLeft = el("div", "page-hdr-left");
  const parentId = parentPageId(page.pageId);
  if (parentId && data.pages.some((p) => p.pageId === parentId)) {
    const backBtn = el("button", "btn secondary", "← Back");
    backBtn.type = "button";
    backBtn.style.cssText = "padding:2px 8px;font-size:11px";
    backBtn.onclick = () => { selectedId = parentId; render(); };
    hdrLeft.appendChild(backBtn);
  }
  hdrLeft.appendChild(el("span", "page-hdr-title", page.space_name + " · " + page.agent));
  hdrLeft.appendChild(el("span", "page-hdr-tid", page.pageId));
  hdr.appendChild(hdrLeft);
  hdr.appendChild(el("span", "page-hdr-right", "updated " + ageStr(page.updated_at)));
  if (page.errorText) root.appendChild(el("div", "err-box", page.errorText));
  if (page.root) root.appendChild(renderNode(page.root, page));

  dock.style.display = "flex";
  const staged = getStaged(page.pageId);
  const note = String(noteByPage.get(page.pageId) || "");
  if (ta.value !== note) ta.value = note;
  const hasContent = staged.size > 0 || note.trim().length > 0;
  strip.style.display = staged.size > 0 ? "flex" : "none";
  const rowsEl = document.getElementById("staged-rows");
  // Rows are rebuilt on every refresh; keep the cursor in the box being typed in.
  const active = document.activeElement;
  const typing = active && active.classList.contains("staged-details")
    ? { key: active.dataset.key, start: active.selectionStart, end: active.selectionEnd }
    : null;
  rowsEl.innerHTML = "";
  if (staged.size > 0) {
    document.getElementById("staged-badge").textContent = String(staged.size);
    document.getElementById("staged-count").textContent = staged.size === 1 ? "answer staged" : "answers staged";
    const details = getDetails(page.pageId);
    for (const [ctrlKey, item] of stagedInPageOrder(page.pageId)) {
      const row = el("div", "staged-row");
      row.appendChild(el("span", "staged-label", String(item.label || item.message || "").split("\\n")[0]));
      const input = el("input", "staged-details");
      input.placeholder = "Add details for this answer…";
      input.value = details.get(ctrlKey) || "";
      input.dataset.key = ctrlKey;
      input.oninput = () => details.set(ctrlKey, input.value);
      row.appendChild(input);
      const x = el("button", "staged-x", "×");
      x.type = "button";
      x.title = "Remove answer";
      x.onclick = () => { staged.delete(ctrlKey); render(); };
      row.appendChild(x);
      rowsEl.appendChild(row);
      if (focusDetailsKey === ctrlKey) input.focus();
      else if (!focusDetailsKey && typing?.key === ctrlKey) {
        input.focus();
        if (typing.start != null && typing.end != null) {
          input.setSelectionRange(typing.start, typing.end);
        }
      }
    }
  }
  focusDetailsKey = null;
  clearBtn.style.display = hasContent ? "inline-block" : "none";
  copyBtnEl.disabled = !hasContent;
  copyBtnEl.textContent = staged.size > 0 && note.trim() ? ("Copy " + staged.size + " + note") : staged.size > 0 ? ("Copy " + staged.size + (staged.size === 1 ? " answer" : " answers")) : "Copy";
}

document.getElementById("composer-ta").oninput = (e) => {
  if (!selectedId) return;
  noteByPage.set(selectedId, e.target.value);
  const staged = getStaged(selectedId);
  const hasContent = staged.size > 0 || e.target.value.trim().length > 0;
  document.getElementById("btn-clear").style.display = hasContent ? "inline-block" : "none";
  const copyBtnEl = document.getElementById("btn-copy");
  copyBtnEl.disabled = !hasContent;
  copyBtnEl.textContent = staged.size > 0 && e.target.value.trim() ? ("Copy " + staged.size + " + note") : staged.size > 0 ? ("Copy " + staged.size + (staged.size === 1 ? " answer" : " answers")) : "Copy";
};
document.getElementById("btn-clear-staged").onclick = () => {
  if (!selectedId) return;
  getStaged(selectedId).clear();
  render();
};
document.getElementById("btn-clear").onclick = () => {
  if (!selectedId) return;
  getStaged(selectedId).clear();
  getDetails(selectedId).clear();
  noteByPage.set(selectedId, "");
  render();
};
document.getElementById("btn-copy").onclick = async () => {
  if (!selectedId) return;
  const text = formatStaged(selectedId);
  if (!text) return;
  await copyText(text);
  const btn = document.getElementById("btn-copy");
  const prev = btn.textContent;
  btn.textContent = "Copied! Paste into agent";
  setTimeout(() => { btn.textContent = prev; }, 1800);
};

async function refresh() {
  const res = await fetch("/api/pages");
  data = await res.json();
  // Prune staged answers & details for controls that changed or were removed on refresh
  for (const p of data.pages || []) {
    const valid = new Set((p.controls || []).map((c) => c.key));
    const staged = stagedByPage.get(p.pageId);
    if (staged && staged.size > 0) {
      for (const k of [...staged.keys()]) {
        if (!valid.has(k)) staged.delete(k);
      }
    }
    const details = detailsByPage.get(p.pageId);
    if (details && details.size > 0) {
      for (const k of [...details.keys()]) {
        if (!valid.has(k)) details.delete(k);
      }
    }
  }
  render();
}

refresh();
const es = new EventSource("/events");
es.onmessage = () => refresh();
</script>
</body>
</html>`;

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(`openui-dashboard — standalone web dashboard fallback (no Herdr required)

Usage: openui-dashboard [--dir <pages-dir>] [--port <4173>] [--host <127.0.0.1>]
       openui-dashboard --prompt-path

Watches <pages-dir>/<session>/patches/*.oui, parses OpenUI Lang with the same
schema as the Herdr mod, and serves a live browser dashboard with "Copy answers".

--prompt-path prints the absolute path of the OpenUI Lang PROMPT.md agents read
before writing patches, then exits.`);
    process.exit(0);
  }
  if (opts.promptPath) {
    console.log(PROMPT_PATH);
    process.exit(0);
  }

  const pagesDir = opts.dir || defaultPagesDir();
  const store = new StandaloneStore(pagesDir);
  await store.sync();

  // Watch directory recursively (with lightweight poll fallback for Linux fs.watch edge cases)
  let watcher = null;
  try {
    watcher = fs.watch(pagesDir, { recursive: true }, () => {
      store.sync();
    });
  } catch {}
  const poll = setInterval(() => store.sync(), 1500);

  const coreSource = fs.readFileSync(path.join(MOD_DIR, "core.js"), "utf8");
  const actionsSource = fs.readFileSync(path.join(MOD_DIR, "openui-herdr-js", "actions.js"), "utf8");
  const isLoopbackHost = opts.host === "127.0.0.1" || opts.host === "localhost" || opts.host === "::1";
  const server = http.createServer((req, res) => {
    if (isLoopbackHost) {
      const hostHeader = String(req.headers.host || "").toLowerCase();
      const hostname = hostHeader.startsWith("[")
        ? hostHeader.slice(0, hostHeader.indexOf("]") + 1)
        : hostHeader.split(":")[0];
      if (hostname && hostname !== "127.0.0.1" && hostname !== "localhost" && hostname !== "[::1]") {
        res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Forbidden host");
        return;
      }
    }
    const url = new URL(req.url || "/", "http://localhost");
    if (url.pathname === "/core.js") {
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" });
      res.end(coreSource);
      return;
    }
    if (url.pathname === "/openui-herdr-js/actions.js") {
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" });
      res.end(actionsSource);
      return;
    }
    if (url.pathname === "/api/pages") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(store.snapshot()));
      return;
    }
    if (url.pathname === "/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      res.write(`data: ${JSON.stringify({ version: store.version })}\n\n`);
      store.clients.add(res);
      req.on("close", () => store.clients.delete(res));
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(INDEX_HTML);
  });

  server.listen(opts.port, opts.host, () => {
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : opts.port;
    const displayHost = opts.host.includes(":") && !opts.host.startsWith("[") ? `[${opts.host}]` : opts.host;
    console.log(`openui-dashboard standalone server listening on http://${displayHost}:${port}`);
    console.log(`Watching pages: ${pagesDir}`);
    console.log(`Agent prompt: ${PROMPT_PATH}`);
  });

  const shutdown = () => {
    clearInterval(poll);
    try { watcher?.close(); } catch {}
    for (const client of store.clients) {
      try { client.end(); } catch {}
    }
    store.clients.clear();
    server.closeAllConnections?.();
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
