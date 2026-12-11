#!/usr/bin/env node
// Standalone web fallback for openui-dashboard (no Herdr required).
// Watches a pages directory, merges/validates .oui OpenUI Lang patches with the
// exact same @openuidev/lang-core + library.js schema as the Herdr mod, bundles
// the React client (@openuidev/react-lang + @openuidev/react-ui) in memory via
// esbuild, serves a live browser dashboard over SSE, and lets you copy
// formatted answers back to any coding agent terminal.

import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import { createOpenUI } from "../mods/openui-dashboard/lang-core.js";
import { createOpenUIHerdrLibrary } from "../packages/openui-herdr-js/library.js";
import {
  analyzeControls,
  applyPatches,
  formatDuration,
  isSafeName,
  parseAnswersJsonl,
} from "../mods/openui-dashboard/core.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const MOD_DIR = path.join(REPO_ROOT, "mods", "openui-dashboard");
const PROMPT_PATH = path.join(MOD_DIR, "openui", "PROMPT.md");
const require = createRequire(import.meta.url);

const COMMAND_TIMEOUT_MS = 20000;
const GIT_READ = [
  "--no-optional-locks",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "diff.autoRefreshIndex=false",
];

const MIME_TYPES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".bmp": "image/bmp",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".pdf": "application/pdf",
};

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

// The browser can select a statement, but never supply its tool, cwd or argv.
function literalQueryCall(query, ui) {
  function isLiteral(node) {
    switch (node?.k) {
      case "Str": case "Num": case "Bool": case "Null": return true;
      case "Arr": return node.els.every(isLiteral);
      case "Obj": return node.entries.every(([, value]) => isLiteral(value));
      default: return false;
    }
  }
  if (!query.complete || query.toolAST?.k !== "Str") return null;
  if (query.argsAST && (query.argsAST.k !== "Obj" || !isLiteral(query.argsAST))) return null;
  return {
    toolName: query.toolAST.v,
    args: query.argsAST ? ui.evaluate(query.argsAST, {}) : {},
  };
}

async function readPageFile(pagesDir, pageId, relativePath) {
  const root = await fsp.realpath(pagesDir);
  const page = await fsp.realpath(path.join(root, pageId));
  if (page !== path.join(root, pageId)) return null;
  const target = path.resolve(page, relativePath);
  if (!target.startsWith(page + path.sep)) return null;
  const resolved = await fsp.realpath(target);
  if (!resolved.startsWith(page + path.sep) || !(await fsp.stat(resolved)).isFile()) return null;
  return fsp.readFile(resolved);
}

function configuredCommands(config) {
  const entries = Array.isArray(config?.liveTools) ? config.liveTools : [];
  const map = new Map();
  for (const e of entries) {
    if (
      e &&
      typeof e === "object" &&
      typeof e.name === "string" &&
      e.name !== "command" &&
      Array.isArray(e.run) &&
      e.run.length > 0 &&
      e.run.every((a) => typeof a === "string")
    ) {
      map.set(e.name, { run: e.run, timeout: e.timeout });
    }
  }
  return map;
}

function runExecFile(program, args, { cwd, timeout = COMMAND_TIMEOUT_MS }) {
  return new Promise((resolve, reject) => {
    execFile(
      program,
      args,
      { cwd, timeout, shell: false, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) {
          const msg = String(stderr || err.message || `${program} failed`).trim();
          reject(new Error(msg));
          return;
        }
        resolve({ stdout: String(stdout ?? ""), stderr: String(stderr ?? "") });
      },
    );
  });
}

async function executeQueryTool(store, cwd, { toolName, args }) {
  const config = store.config;
  const entries = Array.isArray(config?.liveTools) ? config.liveTools : null;
  const allowedBuiltins = entries ? new Set(entries.filter((e) => typeof e === "string")) : null;

  async function runCmd(run, timeoutSec) {
    if (!Array.isArray(run) || run.length === 0 || !run.every((a) => typeof a === "string")) {
      throw new Error('command needs run: ["program", "arg", ...]');
    }
    const sec = Number(timeoutSec);
    const timeout =
      Number.isFinite(sec) && sec > 0
        ? Math.min(120, Math.max(1, sec)) * 1000
        : COMMAND_TIMEOUT_MS;
    const { stdout } = await runExecFile(run[0], run.slice(1), { cwd, timeout });
    try {
      return JSON.parse(stdout);
    } catch {
      return { text: stdout.trimEnd(), lines: stdout.split("\n").filter((l) => l.length > 0) };
    }
  }

  // As in Herdr, a configured command takes precedence over a built-in.
  const spec = store.commands.get(toolName);
  if (spec) return runCmd(spec.run, spec.timeout);

  if (toolName === "git_status" && (!allowedBuiltins || allowedBuiltins.has("git_status"))) {
    const { stdout } = await runExecFile("git", [...GIT_READ, "status", "--porcelain=v2", "--branch"], {
      cwd,
      timeout: 8000,
    });
    let branch = "";
    let ahead = 0;
    let behind = 0;
    const files = [];
    for (const line of stdout.split("\n")) {
      if (!line) continue;
      if (line.startsWith("# branch.head ")) {
        branch = line.slice("# branch.head ".length).trim();
      } else if (line.startsWith("# branch.ab ")) {
        const m = line.match(/\+(\d+)\s+-(\d+)/);
        if (m) {
          ahead = Number(m[1]);
          behind = Number(m[2]);
        }
      } else if (line.startsWith("1 ") || line.startsWith("2 ")) {
        const parts = line.split(" ");
        const xy = parts[1] ?? "";
        const filePath = parts.slice(line.startsWith("2 ") ? 9 : 8).join(" ");
        files.push({ path: filePath, status: xy.replace(/\./g, "") || "M" });
      } else if (line.startsWith("? ")) {
        files.push({ path: line.slice(2), status: "?" });
      }
    }
    return { branch, ahead, behind, clean: files.length === 0, count: files.length, files };
  }

  if (toolName === "git_diff_stat" && (!allowedBuiltins || allowedBuiltins.has("git_diff_stat"))) {
    const { stdout } = await runExecFile("git", [...GIT_READ, "diff", "--numstat"], {
      cwd,
      timeout: 8000,
    });
    const files = [];
    let totalAdded = 0;
    let totalRemoved = 0;
    for (const line of stdout.split("\n")) {
      if (!line.trim()) continue;
      const [a, r, ...rest] = line.split("\t");
      const added = a === "-" ? 0 : Number(a) || 0;
      const removed = r === "-" ? 0 : Number(r) || 0;
      totalAdded += added;
      totalRemoved += removed;
      files.push({ file: rest.join("\t"), added, removed });
    }
    return { files, count: files.length, totalAdded, totalRemoved };
  }

  if (toolName === "agents" && (!allowedBuiltins || allowedBuiltins.has("agents"))) {
    const rows = [...store.pages.values()]
      .filter((p) => !p.ended)
      .map((p) => ({
        address: p.pageId,
        name: p.agent,
        space: p.space_name || "Standalone",
        status: p.waitingCount > 0 ? "waiting" : "live",
        age: p.updated_at ? formatDuration(Math.max(0, Date.now() - p.updated_at)) : "",
      }));
    return { rows, count: rows.length };
  }

  if (toolName === "command" && config && config.agentCommands !== false) {
    return runCmd(args?.run, args?.timeout);
  }

  throw new Error(`Tool "${toolName}" is not allowed or not configured`);
}

async function buildClientAssets() {
  const t0 = Date.now();
  const [jsResult, cssText] = await Promise.all([
    esbuild({
      entryPoints: [path.join(__dirname, "browser-app.jsx")],
      bundle: true,
      write: false,
      format: "esm",
      minify: true,
      define: { "process.env.NODE_ENV": '"production"' },
      target: "es2020",
      loader: { ".jsx": "jsx" },
      jsx: "automatic",
    }),
    Promise.all([
      fsp.readFile(require.resolve("@openuidev/react-ui/defaults.css"), "utf8"),
      fsp.readFile(require.resolve("@openuidev/react-ui/styles/index.css"), "utf8"),
    ]).then((parts) => parts.join("\n")),
  ]);

  const jsBuf = Buffer.from(jsResult.outputFiles[0].contents);
  const cssBuf = Buffer.from(cssText, "utf8");
  const buildMs = Date.now() - t0;
  return { jsBuf, cssBuf, buildMs };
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
    this.config = config;
    this.commands = configuredCommands(config);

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
    const queries = [];
    if (currentSource) {
      parsed = this.parser.parse(currentSource);
      controls = analyzeControls(parsed.root, currentSource).controls;
      for (const query of parsed.queryStatements ?? []) {
        const call = literalQueryCall(query, this.ui);
        if (call) queries.push({ statementId: query.statementId, ...call });
      }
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
      hasRoot: Boolean(parsed?.root),
      controls,
      queries,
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
      .filter((p) => p.hasRoot || p.errorText)
      .sort((a, b) => {
        if ((b.waitingCount > 0) !== (a.waitingCount > 0)) {
          return b.waitingCount > 0 ? 1 : -1;
        }
        return (b.updated_at || 0) - (a.updated_at || 0);
      })
      .map(({ hasRoot, answersRaw, metaRaw, ...rest }) => rest);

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
<title>openui-dashboard</title>
<link rel="stylesheet" href="/openui-styles.css" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body, #root {
    margin: 0;
    height: 100%;
    background: var(--openui-background, #ffffff);
    color: var(--openui-text-neutral-primary, #18181b);
    font-family: var(--openui-font-body, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif);
    font-size: 13px;
    line-height: 1.5;
  }
  .od-app {
    display: grid;
    grid-template-columns: 264px 1fr;
    height: 100vh;
    background: var(--openui-background, #ffffff);
    color: var(--openui-text-neutral-primary, #18181b);
  }
  .od-sidebar {
    background: var(--openui-background, #f6f6f7);
    border-right: 1px solid color-mix(in srgb, var(--openui-text-neutral-primary, #18181b) 10%, transparent);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .od-side-hdr {
    height: 38px;
    padding: 0 12px;
    border-bottom: 1px solid color-mix(in srgb, var(--openui-text-neutral-primary, #18181b) 10%, transparent);
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
    font-weight: 600;
    flex: none;
  }
  .od-badge {
    font-size: 11px;
    padding: 1px 6px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--openui-interactive-accent-default, #2563eb) 16%, transparent);
    color: var(--openui-interactive-accent-default, #2563eb);
    font-weight: 600;
  }
  .od-side-list {
    flex: 1;
    overflow-y: auto;
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .od-side-row {
    width: 100%;
    text-align: left;
    padding: 7px 9px;
    border-radius: 6px;
    cursor: pointer;
    background: var(--openui-foreground, #ffffff);
    border: 1px solid color-mix(in srgb, var(--openui-text-neutral-primary, #18181b) 8%, transparent);
    color: inherit;
    font: inherit;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .od-side-row:hover {
    background: color-mix(in srgb, var(--openui-text-neutral-primary, #18181b) 4%, var(--openui-foreground, #ffffff));
  }
  .od-side-row.active {
    background: color-mix(in srgb, var(--openui-interactive-accent-default, #2563eb) 10%, var(--openui-foreground, #ffffff));
    border-color: color-mix(in srgb, var(--openui-interactive-accent-default, #2563eb) 40%, transparent);
  }
  .od-row-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .od-row-title {
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .od-row-meta {
    font-size: 11px;
    color: var(--openui-text-neutral-secondary, #646974);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .od-main {
    display: flex;
    flex-direction: column;
    min-width: 0;
    height: 100vh;
    background: var(--openui-background, #ffffff);
  }
  .od-page-hdr {
    min-height: 38px;
    padding: 6px 16px;
    border-bottom: 1px solid color-mix(in srgb, var(--openui-text-neutral-primary, #18181b) 10%, transparent);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    color: var(--openui-text-neutral-secondary, #646974);
    flex: none;
  }
  .od-page-hdr-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    overflow: hidden;
  }
  .od-page-hdr-title {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--openui-text-neutral-primary, #18181b);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .od-page-hdr-tid {
    font-size: 11px;
    color: var(--openui-text-neutral-secondary, #646974);
    flex: none;
  }
  .od-page-hdr-right {
    font-size: 11px;
    color: var(--openui-text-neutral-secondary, #646974);
    flex: none;
  }
  .od-page-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 20px 24px 28px;
  }
  .od-page-inner {
    max-width: 860px;
    margin: 0 auto;
    min-width: 0;
  }
  .od-err-box {
    padding: 10px 12px;
    border-radius: 8px;
    border: 1px solid var(--openui-border-danger-emphasis, #dc2626);
    background: color-mix(in srgb, var(--openui-border-danger-emphasis, #dc2626) 10%, transparent);
    color: var(--openui-text-danger-primary, #b91c1c);
    font-family: var(--openui-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
    font-size: 11.5px;
    white-space: pre-wrap;
    margin-bottom: 14px;
  }
  .od-empty {
    max-width: 560px;
    margin: 48px auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
    color: var(--openui-text-neutral-secondary, #646974);
  }
  .od-empty-title {
    font-size: 15px;
    font-weight: 600;
    color: var(--openui-text-neutral-primary, #18181b);
  }
  .od-empty-pre {
    margin: 0;
    padding: 10px 12px;
    border-radius: 8px;
    background: var(--openui-sunk, #f1f2f4);
    border: 1px solid var(--openui-border-default, #e3e5e9);
    overflow-x: auto;
    font: 12px/1.45 var(--openui-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
    white-space: pre-wrap;
  }

  /* Answers dock + floating composer (matches herdr mod layout) */
  .od-composer-dock {
    flex: none;
    padding: 4px 16px 12px;
    background: var(--openui-background, #ffffff);
    display: flex;
    flex-direction: column;
  }
  .od-answers-dock {
    margin-bottom: -12px;
    padding-bottom: 12px;
    border-radius: 12px 12px 0 0;
    background: color-mix(in srgb, var(--openui-text-neutral-primary, #18181b) 4%, var(--openui-foreground, #ffffff));
    border: 1px solid color-mix(in srgb, var(--openui-text-neutral-primary, #18181b) 12%, transparent);
    display: flex;
    flex-direction: column;
  }
  .od-dock-head {
    width: 100%;
    height: 30px;
    padding: 0 10px;
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    text-align: left;
  }
  .od-dock-chevron {
    font-size: 11px;
    color: var(--openui-text-neutral-secondary, #646974);
    width: 12px;
    text-align: center;
    flex: none;
  }
  .od-dock-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--openui-interactive-accent-default, #2563eb);
    flex: none;
  }
  .od-dock-count {
    font-size: 11.5px;
    color: var(--openui-text-neutral-primary, #18181b);
    flex: none;
  }
  .od-dock-target {
    margin-left: auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11.5px;
    color: var(--openui-text-neutral-secondary, #646974);
  }
  .od-dock-list {
    padding: 0 4px 4px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .od-dock-row {
    height: 28px;
    flex: none;
    padding: 0 10px;
    border-radius: 6px;
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    font-size: 11.5px;
  }
  .od-dock-row:hover {
    background: color-mix(in srgb, var(--openui-text-neutral-primary, #18181b) 6%, transparent);
  }
  .od-dock-row.active {
    background: color-mix(in srgb, var(--openui-interactive-accent-default, #2563eb) 14%, transparent);
  }
  .od-dock-row-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--openui-text-neutral-secondary, #646974);
  }
  .od-dock-row.active .od-dock-row-title {
    color: var(--openui-text-neutral-primary, #18181b);
    font-weight: 500;
  }
  .od-dock-row-val {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--openui-text-neutral-secondary, #646974);
  }
  .od-dock-row-dot {
    width: 5px;
    height: 5px;
    border-radius: 999px;
    background: var(--openui-interactive-accent-default, #2563eb);
    flex: none;
  }
  .od-dock-row-x {
    width: 18px;
    height: 18px;
    flex: none;
    border: none;
    border-radius: 999px;
    background: transparent;
    color: var(--openui-text-neutral-secondary, #646974);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    line-height: 1;
    padding: 0;
  }
  .od-dock-row-x:hover {
    background: color-mix(in srgb, var(--openui-text-neutral-primary, #18181b) 10%, transparent);
    color: var(--openui-text-neutral-primary, #18181b);
  }
  .od-composer-card {
    position: relative;
    z-index: 1;
    background: var(--openui-foreground, #ffffff);
    border: 1px solid color-mix(in srgb, var(--openui-text-neutral-primary, #18181b) 12%, transparent);
    border-radius: 12px;
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    box-shadow: var(--openui-shadow-s, 0 2px 8px rgba(0, 0, 0, 0.06));
  }
  .od-composer-card:focus-within {
    border-color: var(--openui-interactive-accent-default, #2563eb);
  }
  .od-composer-ta {
    width: 100%;
    border: none;
    background: transparent;
    resize: none;
    outline: none;
    padding: 2px 4px;
    font: 13px/1.45 var(--openui-font-body, ui-sans-serif, system-ui, sans-serif);
    color: var(--openui-text-neutral-primary, #18181b);
  }
  .od-composer-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .od-composer-hint {
    font-size: 11px;
    color: var(--openui-text-neutral-secondary, #646974);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }
  .od-composer-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
  }
  .od-btn {
    height: 28px;
    padding: 0 11px;
    border-radius: 6px;
    border: 1px solid var(--openui-border-default, #e3e5e9);
    background: var(--openui-sunk, #f1f2f4);
    color: var(--openui-text-neutral-primary, #18181b);
    font: 500 12px/1 var(--openui-font-body, ui-sans-serif, system-ui, sans-serif);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .od-btn:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .od-btn-ghost {
    background: transparent;
    border-color: transparent;
    color: var(--openui-text-neutral-secondary, #646974);
  }
  .od-btn-ghost:hover:not(:disabled) {
    background: var(--openui-elevated-hover, rgba(128, 128, 128, 0.12));
    color: var(--openui-text-neutral-primary, #18181b);
  }
  .od-btn-primary {
    align-self: flex-start;
    background: var(--openui-interactive-accent-default, #2563eb);
    border-color: var(--openui-interactive-accent-default, #2563eb);
    color: #ffffff;
  }
  .od-btn-accent {
    background: var(--openui-interactive-accent-default, #2563eb);
    border-color: var(--openui-interactive-accent-default, #2563eb);
    color: #ffffff;
    font-weight: 600;
  }
  .od-btn-accent:hover:not(:disabled) {
    opacity: 0.9;
  }
  .od-back-btn {
    height: 24px;
    padding: 0 8px;
    font-size: 11px;
  }
  /* Visual indicator for staged OpenUI buttons */
  .od-btn-staged {
    outline: 2px solid var(--openui-interactive-accent-default, #2563eb) !important;
    outline-offset: 2px !important;
  }
  .od-mermaid {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
    min-width: 0;
  }
  .od-mermaid-title {
    font-size: 12px;
    font-weight: 500;
    color: var(--openui-text-neutral-secondary, #646974);
  }
  .od-mermaid-svg {
    width: 100%;
    padding: 12px;
    border-radius: 10px;
    background: var(--openui-foreground, #ffffff);
    border: 1px solid color-mix(in srgb, var(--openui-text-neutral-primary, #18181b) 12%, transparent);
    overflow-x: auto;
    display: flex;
    justify-content: center;
  }
  .od-mermaid-svg img {
    display: block;
    max-width: 100%;
    height: auto;
  }
  .od-mermaid-err-wrap {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
    min-width: 0;
  }
  .od-mermaid-err {
    padding: 6px 10px;
    border-radius: 6px;
    font-size: 12px;
    color: var(--openui-text-danger-primary, #dc2626);
    background: color-mix(in srgb, var(--openui-text-danger-primary, #dc2626) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--openui-text-danger-primary, #dc2626) 28%, transparent);
  }
  .od-mermaid-code {
    margin: 0;
    padding: 10px 12px;
    border-radius: 8px;
    background: var(--openui-sunk, #f1f2f4);
    border: 1px solid color-mix(in srgb, var(--openui-text-neutral-primary, #18181b) 10%, transparent);
    font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
    color: var(--openui-text-neutral-primary, #18181b);
    overflow-x: auto;
    white-space: pre;
  }
</style>
</head>
<body>
<div id="root"></div>
<script type="module" src="/app.js"></script>
</body>
</html>`;

async function readJsonBody(req, maxBytes = 65536) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes("--pages")) {
    // Same page index the Herdr skill runs as `node $MOD_DIR/pages.mjs`.
    const script = path.join(MOD_DIR, "pages.mjs");
    const rest = [];
    let hasDir = false;
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i];
      if (a === "--pages") continue;
      if (a === "-d" || a === "--dir") {
        hasDir = true;
        rest.push("--dir");
        if (i + 1 < argv.length) rest.push(argv[++i]);
      } else {
        rest.push(a);
      }
    }
    // The browser backend lists every standalone page, even when run inside a Herdr terminal.
    if (!hasDir) rest.push("--dir", defaultPagesDir());
    if (!rest.includes("--all")) rest.push("--all");
    process.argv = [process.argv[0], script, ...rest];
    await import(script);
    return;
  }
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(`openui-dashboard — standalone web dashboard fallback (no Herdr required)

Usage: openui-dashboard [--dir <pages-dir>] [--port <4173>] [--host <127.0.0.1>]
       openui-dashboard --prompt-path
       openui-dashboard --pages [--all] [--json]

Watches <pages-dir>/<session>/patches/*.oui, parses OpenUI Lang with the same
schema as the Herdr mod, and serves a live browser dashboard rendered with
@openuidev/react-lang + @openuidev/react-ui.

--prompt-path prints the absolute path of the OpenUI Lang PROMPT.md agents read
before writing patches, then exits. --pages lists the pages agents keep (title,
waiting answers, sub-dashboards, dashboard:// links), then exits.`);
    process.exit(0);
  }
  if (opts.promptPath) {
    console.log(PROMPT_PATH);
    process.exit(0);
  }

  const pagesDir = opts.dir || defaultPagesDir();
  const store = new StandaloneStore(pagesDir);

  // Kick off in-memory React client bundle build immediately alongside initial sync.
  const assetsPromise = buildClientAssets().then((assets) => {
    console.log(
      `Browser bundle ready in ${assets.buildMs}ms (app.js ${(assets.jsBuf.length / 1024 / 1024).toFixed(2)} MB, openui-styles.css ${(assets.cssBuf.length / 1024).toFixed(0)} KB)`,
    );
    return assets;
  });

  await store.sync();

  // Watch directory recursively (with lightweight poll fallback for Linux fs.watch edge cases)
  let watcher = null;
  try {
    watcher = fs.watch(pagesDir, { recursive: true }, () => {
      store.sync();
    });
  } catch {}
  const poll = setInterval(() => store.sync(), 1500);

  const isLoopbackHost =
    opts.host === "127.0.0.1" || opts.host === "localhost" || opts.host === "::1";

  const server = http.createServer(async (req, res) => {
    try {
      if (isLoopbackHost) {
        const hostHeader = String(req.headers.host || "").toLowerCase();
        const hostname = hostHeader.startsWith("[")
          ? hostHeader.slice(0, hostHeader.indexOf("]") + 1)
          : hostHeader.split(":")[0];
        if (
          hostname &&
          hostname !== "127.0.0.1" &&
          hostname !== "localhost" &&
          hostname !== "[::1]"
        ) {
          res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Forbidden host");
          return;
        }
      }

      const url = new URL(req.url || "/", "http://localhost");

      if (url.pathname === "/app.js") {
        const { jsBuf } = await assetsPromise;
        res.writeHead(200, {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-cache",
        });
        res.end(jsBuf);
        return;
      }

      if (url.pathname === "/openui-styles.css") {
        const { cssBuf } = await assetsPromise;
        res.writeHead(200, {
          "Content-Type": "text/css; charset=utf-8",
          "Cache-Control": "no-cache",
        });
        res.end(cssBuf);
        return;
      }

      if (url.pathname === "/api/pages") {
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify(store.snapshot()));
        return;
      }

      if (url.pathname === "/api/query") {
        const reply = (status, body) => {
          res.writeHead(status, {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
          });
          res.end(JSON.stringify(body));
        };
        if (req.method !== "POST") return reply(405, { error: "Use POST" });
        const port = server.address().port;
        const hosts = isLoopbackHost ? ["localhost", "127.0.0.1", "::1"] : [opts.host];
        const sameOrigin = hosts.some((host) => {
          const name = host.includes(":") ? `[${host}]` : host;
          const own = new URL(`http://${name}:${port}`);
          return req.headers.host?.toLowerCase() === own.host && req.headers.origin === own.origin;
        });
        if (!sameOrigin) return reply(403, { error: "Queries require the dashboard's own origin" });
        if (req.headers["content-type"]?.split(";")[0] !== "application/json") {
          return reply(415, { error: "Expected application/json" });
        }
        try {
          const body = await readJsonBody(req);
          const { pageId, statementId } = body ?? {};
          if (!isSafeName(pageId) || !isSafeName(statementId) || Object.keys(body).length !== 2) {
            return reply(400, { error: "Expected pageId and statementId" });
          }
          if (!store.pages.has(pageId)) return reply(404, { error: "Unknown page" });
          const [source, metadata] = await Promise.all([
            readPageFile(pagesDir, pageId, "page.oui"),
            readPageFile(pagesDir, pageId, "meta.json"),
          ]);
          if (!source || !metadata) return reply(404, { error: "Unknown page" });
          const meta = JSON.parse(metadata.toString());
          if (meta.ended) return reply(403, { error: "Page has ended" });
          const parsed = store.parser.parse(source.toString());
          const query = parsed.queryStatements?.find((q) => q.statementId === statementId);
          const call = query && literalQueryCall(query, store.ui);
          if (!parsed.root || parsed.meta.errors.length || parsed.meta.unresolved.length || !call) {
            return reply(404, { error: "No literal Query with that statement name" });
          }
          if (meta.cwd != null && (typeof meta.cwd !== "string" || !path.isAbsolute(meta.cwd))) {
            return reply(400, { error: "Expected an absolute cwd in page metadata" });
          }
          const result = await executeQueryTool(store, meta.cwd ?? process.cwd(), call);
          return reply(200, { result });
        } catch (err) {
          return reply(400, { error: String(err?.message ?? err) });
        }
      }

      if (url.pathname.startsWith("/files/")) {
        const rest = url.pathname.slice("/files/".length);
        const slash = rest.indexOf("/");
        if (slash <= 0) {
          res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Bad file path");
          return;
        }
        let pageId = "";
        let relPath = "";
        try {
          pageId = decodeURIComponent(rest.slice(0, slash));
          relPath = rest
            .slice(slash + 1)
            .split("/")
            .map((seg) => decodeURIComponent(seg))
            .join("/");
        } catch {
          res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Malformed URI");
          return;
        }
        if (!isSafeName(pageId) || !relPath) {
          res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Forbidden");
          return;
        }
        try {
          const data = await readPageFile(pagesDir, pageId, relPath);
          if (!data) {
            res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Not found");
            return;
          }
          const ext = path.extname(relPath).toLowerCase();
          res.writeHead(200, {
            "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
            "Content-Security-Policy": "sandbox",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-cache",
          });
          res.end(data);
        } catch {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Not found");
        }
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
    } catch (err) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(String(err?.message ?? err));
    }
  });

  server.listen(opts.port, opts.host, () => {
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : opts.port;
    const displayHost =
      opts.host.includes(":") && !opts.host.startsWith("[") ? `[${opts.host}]` : opts.host;
    console.log(`openui-dashboard standalone server listening on http://${displayHost}:${port}`);
    if (!isLoopbackHost) {
      console.warn("Warning: non-loopback bind exposes dashboard pages to the network. This server has no authentication.");
    }
    console.log(`Watching pages: ${pagesDir}`);
    console.log(`Agent prompt: ${PROMPT_PATH}`);
  });

  const shutdown = () => {
    clearInterval(poll);
    try {
      watcher?.close();
    } catch {}
    for (const client of store.clients) {
      try {
        client.end();
      } catch {}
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
