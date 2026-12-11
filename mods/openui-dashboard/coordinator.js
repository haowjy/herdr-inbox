import {
  agents,
  appHome,
  checking,
  exec,
  focused,
  hc,
  machines,
  openOverlay,
  panes,
  readTextFile,
  run,
  setShared,
  shared,
  spaces,
  terminals,
  theme,
  watchFolder,
  window as herdrWindow,
} from "herdr";
import * as fs from "fs/promises";
import { createOpenUI } from "./lang-core.js";
import { createOpenUIHerdrLibrary } from "./openui-herdr-js/index.js";
import {
  analyzeControls,
  applyPatches,
  buildFormPayload,
  fnv1a,
  formatAnswers,
  formatDuration,
  isSafeName,
  parseAnswersJsonl,
  parsePageId,
} from "./core.js";

const LONG_IDLE_MS = 30 * 60 * 1000; // 30 minutes
const HIGHLIGHT_MS = 2500;
const MIN_REFRESH_MS = 5000;
const PAUSED_KEY = "openui-dashboard.pausedQueries";
const PAGE_PANES_KEY = "openui-dashboard.pagePanes";
const MAX_ENDED_PER_SPACE = 20;
const MERMAID_CONCURRENCY = 2;
const MERMAID_IDLE_MS = 30 * 60 * 1000;
const MERMAID_SWEEP_MS = 60 * 1000;
const IMAGE_LOAD_STALE_MS = 30 * 1000;
const IMAGE_RETRY_BASE_MS = 2000;
const IMAGE_RETRY_MAX_MS = 60 * 1000;
const IMAGE_RETRY_AUTO_MAX = 5;
const IMAGE_READ_SCRIPT =
  'n=$(wc -c < "$1") || exit 1; ' +
  'if [ "$n" -gt 6000000 ]; then echo "image too large: $n bytes" >&2; exit 3; fi; ' +
  'base64 < "$1"';
const IMAGE_FETCH_SCRIPT =
  'tmp=$(mktemp) || exit 1; trap \'rm -f "$tmp"\' EXIT; ' +
  'curl -fsSLg --proto =http,https --proto-redir =http,https --max-time 15 --max-filesize 6000000 -o "$tmp" -- "$1" || exit 2; ' +
  'n=$(wc -c < "$tmp") || exit 1; ' +
  'if [ "$n" -eq 0 ] || [ "$n" -gt 6000000 ]; then echo "image too large or empty: $n bytes" >&2; exit 3; fi; ' +
  'base64 < "$tmp"';
const GIT_READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];

// Unified local + remote file IO via Herdr's host APIs (`on: null` runs locally).
// Avoids Node-only `fs/promises` methods (`appendFile`, `rename`, `rm`) that
// Herdr's runtime does not expose, and makes writes atomic on both local and remote.
function makeIo(machine = null) {
  const opts = { on: machine ?? null, timeout: 8000 };
  const label = machine ?? "local";
  return {
    async readText(filePath) {
      try {
        return await readTextFile(filePath, machine ? { on: machine } : undefined);
      } catch {
        return null;
      }
    },
    async readdir(dirPath) {
      try {
        const res = await exec("ls", ["-1", "--", dirPath], opts);
        if (res.code === 0) {
          return res.stdout
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean);
        }
      } catch {}
      return null;
    },
    async writeText(filePath, text) {
      const script =
        'dir=$(dirname -- "$1") && mkdir -p -- "$dir" || exit 1; ' +
        'tmp="$dir/.tmp.$$.$(basename -- "$1")"; ' +
        'printf "%s" "$2" > "$tmp" && mv -f -- "$tmp" "$1" || { rm -f -- "$tmp"; exit 1; }';
      const res = await exec("sh", ["-c", script, "sh", filePath, String(text ?? "")], opts);
      if (res.code !== 0) {
        throw new Error(res.stderr?.trim() || `write failed (${label})`);
      }
    },
    async appendText(filePath, text) {
      const script = 'mkdir -p -- "$(dirname -- "$1")" && printf "%s" "$2" >> "$1"';
      const res = await exec("sh", ["-c", script, "sh", filePath, String(text ?? "")], opts);
      if (res.code !== 0) {
        throw new Error(res.stderr?.trim() || `append failed (${label})`);
      }
    },
    async unlink(filePath) {
      try {
        await exec("rm", ["-f", "--", filePath], opts);
      } catch {}
    },
    async rename(fromPath, toPath) {
      const res = await exec(
        "sh",
        ["-c", 'mkdir -p -- "$(dirname -- "$2")" && mv -- "$1" "$2"', "sh", fromPath, toPath],
        opts
      );
      if (res.code !== 0) {
        throw new Error(res.stderr?.trim() || `rename failed (${label})`);
      }
    },
    async rmDir(dirPath) {
      try {
        await exec("rm", ["-rf", "--", dirPath], opts);
      } catch {}
    },
  };
}

const LOCAL_IO = makeIo(null);

function cleanTitle(s) {
  return String(s ?? "")
    .replace(
      /^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u,
      ""
    )
    .trim();
}

function resolveLiveTerminals() {
  const allTerms = terminals() ?? [];
  const allPanes = panes() ?? [];
  const allSpaces = spaces() ?? [];
  const agentSince = new Map();
  const agentStatus = new Map();
  for (const a of agents() ?? []) {
    if (!a.address) continue;
    if (a.since != null) agentSince.set(a.address, a.since);
    if (a.status != null) agentStatus.set(a.address, a.status);
  }

  const tabToSpace = new Map();
  for (const s of allSpaces) {
    for (const t of s.tabs ?? []) {
      tabToSpace.set(t.id, {
        space: s.id,
        space_name: s.name,
        machine: s.machine ?? null,
        tab_name: t.name,
        tab_named: Boolean(t.named),
      });
    }
  }
  const termToPane = new Map();
  for (const p of allPanes) {
    if (p.terminal) {
      termToPane.set(p.terminal, p);
    }
  }
  const termByAddr = new Map();
  for (const t of allTerms) {
    if (t.address) {
      termByAddr.set(t.address, t);
    }
  }

  const out = new Map();
  for (const [addr, t] of termByAddr) {
    let cur = addr;
    let pane = null;
    const seen = new Set([addr]);
    while (cur) {
      if (termToPane.has(cur)) {
        pane = termToPane.get(cur);
        break;
      }
      const next = termByAddr.get(cur)?.parent ?? null;
      if (!next || seen.has(next)) break;
      seen.add(next);
      cur = next;
    }
    const sp = pane ? tabToSpace.get(pane.tab) ?? null : null;
    const ownPaneObj = termToPane.get(addr) ?? null;
    const ownPane = ownPaneObj?.pane ?? null;
    const isLiveAgent = t.state === "live" && t.status != null;
    const agentName =
      t.program?.name ||
      t.report?.app ||
      t.name ||
      t.agent ||
      addr;

    const liveTitle = cleanTitle(ownPaneObj?.title ?? t.title);
    const isPath = /^[~/]|^[A-Za-z]:\\/.test(
      String(ownPaneObj?.title ?? t.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, "")
    );
    const telling =
      liveTitle &&
      liveTitle !== addr &&
      liveTitle !== agentName &&
      !isPath &&
      !liveTitle.includes("@") &&
      liveTitle.toLowerCase() !== String(t.program?.key ?? "").toLowerCase();

    let detail = null;
    if (ownPaneObj?.name) {
      detail = ownPaneObj.name;
    } else if (sp?.tab_named && sp.tab_name && sp.tab_name !== agentName) {
      detail = sp.tab_name;
    } else if (telling) {
      detail = liveTitle;
    } else if (t.name && t.name !== agentName) {
      detail = t.name;
    } else if (sp?.tab_name && !/^\d+$/.test(sp.tab_name) && sp.tab_name !== agentName) {
      detail = sp.tab_name;
    }

    out.set(addr, {
      address: addr,
      machine: sp?.machine ?? parsePageId(addr).machine,
      state: t.state,
      status: agentStatus.get(addr) ?? t.status ?? null,
      since: agentSince.get(addr) ?? t.status_ms ?? t.since ?? null,
      isLiveAgent,
      agentName,
      detail,
      program: t.program ?? null,
      ownPane,
      space: sp?.space ?? null,
      space_name: sp?.space_name ?? null,
      cwd: t.cwd ?? ownPaneObj?.cwd ?? null,
    });
  }
  return out;
}

// Tools a page's Query can call, all run in the page's terminal cwd on its machine:
// - built-ins (git_status, git_diff_stat, agents), on when named in config.liveTools;
// - commands named in config.liveTools as { name, run: [argv...], timeout? };
// - "command", an inline { run: [argv...] } the agent writes on the page, unless
//   config.agentCommands is false.
// A command's stdout is its result: JSON when it parses, else { text, lines }.
const COMMAND_TIMEOUT_MS = 20000;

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

// Describe the shell commands defined by the page's current Query statements
// (using the runtime's committed query calls and evaluation context), and
// whether the page has any repeating query that page-wide pause controls.
function describePageCommands(queryStatements, view, config, evaluateFn) {
  const named = configuredCommands(config);
  const allowInline = Boolean(config && config.agentCommands !== false);
  const byArgv = new Map(); // JSON.stringify(run) -> { label, mode, refreshSec }
  let hasPolling = false;
  const evalCtx = view?.evaluationContext;
  const qm = view?.queryManager;

  for (const qs of queryStatements ?? []) {
    let refreshRaw = null;
    if (qs.refreshAST && evalCtx && typeof evaluateFn === "function") {
      try {
        refreshRaw = evaluateFn(qs.refreshAST, evalCtx);
      } catch {}
    }
    const refreshSec =
      typeof refreshRaw === "number" && Number.isFinite(refreshRaw) && refreshRaw > 0
        ? Math.max(MIN_REFRESH_MS / 1000, refreshRaw)
        : null;
    if (refreshSec != null) hasPolling = true;

    const call = qm?.getCall?.(qs.statementId) ?? null;
    const toolName = call?.toolName;
    if (typeof toolName !== "string") continue;

    let run = null;
    if (toolName === "command") {
      const candidate = call?.args?.run;
      if (
        allowInline &&
        Array.isArray(candidate) &&
        candidate.length > 0 &&
        candidate.every((a) => typeof a === "string")
      ) {
        run = candidate;
      }
    } else if (named.has(toolName)) {
      run = named.get(toolName).run;
    }
    if (!run) continue;

    const mode =
      refreshSec != null
        ? "repeat"
        : (qs.waitFor?.length ?? 0) > 0 || (qs.deps?.length ?? 0) > 0
        ? "reactive"
        : "once";
    const key = JSON.stringify(run);
    const prev = byArgv.get(key);
    if (!prev) {
      byArgv.set(key, { label: run.join(" "), mode, refreshSec });
    } else if (mode === "repeat" && (prev.mode !== "repeat" || refreshSec < prev.refreshSec)) {
      byArgv.set(key, { label: prev.label, mode: "repeat", refreshSec });
    } else if (mode === "reactive" && prev.mode === "once") {
      byArgv.set(key, { label: prev.label, mode: "reactive", refreshSec: null });
    }
  }
  return { commands: [...byArgv.values()], hasPolling };
}

function buildPageTools(getPage, config) {
  const entries = Array.isArray(config?.liveTools) ? config.liveTools : null;
  const allowed = entries ? new Set(entries.filter((e) => typeof e === "string")) : null;

  async function runCommand(run, timeoutSec) {
    if (!Array.isArray(run) || run.length === 0 || !run.every((a) => typeof a === "string")) {
      throw new Error('command needs run: ["program", "arg", ...]');
    }
    const p = getPage();
    if (!p?.cwd) throw new Error("No working directory for this terminal");
    const label = run.join(" ");
    const sec = Number(timeoutSec);
    const timeout = Number.isFinite(sec) && sec > 0 ? Math.min(120, Math.max(1, sec)) * 1000 : COMMAND_TIMEOUT_MS;
    const res = await exec(run[0], run.slice(1), { cwd: p.cwd, on: p.machine ?? null, timeout });
    if (res.code !== 0) throw new Error(res.stderr?.trim() || `${label} exited with ${res.code}`);
    const text = String(res.stdout ?? "");
    try {
      return JSON.parse(text);
    } catch {
      return { text: text.trimEnd(), lines: text.split("\n").filter((l) => l.length > 0) };
    }
  }

  const commands = Object.create(null);
  for (const [name, spec] of configuredCommands(config)) {
    commands[name] = () => runCommand(spec.run, spec.timeout);
  }

  const all = {
    async git_status() {
      const p = getPage();
      const cwd = p?.cwd;
      if (!cwd) throw new Error("No working directory for this terminal");
      const res = await exec("git", [...GIT_READ, "status", "--porcelain=v2", "--branch"], {
        cwd,
        on: p?.machine ?? null,
        timeout: 8000,
      });
      if (res.code !== 0) {
        throw new Error(res.stderr?.trim() || "Not a git repository");
      }
      let branch = "";
      let ahead = 0;
      let behind = 0;
      const files = [];
      for (const line of res.stdout.split("\n")) {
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
          const path = parts.slice(line.startsWith("2 ") ? 9 : 8).join(" ");
          files.push({ path, status: xy.replace(/\./g, "") || "M" });
        } else if (line.startsWith("? ")) {
          files.push({ path: line.slice(2), status: "?" });
        }
      }
      return { branch, ahead, behind, clean: files.length === 0, count: files.length, files };
    },

    async git_diff_stat() {
      const p = getPage();
      const cwd = p?.cwd;
      if (!cwd) throw new Error("No working directory for this terminal");
      const res = await exec("git", [...GIT_READ, "diff", "--numstat"], {
        cwd,
        on: p?.machine ?? null,
        timeout: 8000,
      });
      if (res.code !== 0) {
        throw new Error(res.stderr?.trim() || "git diff failed");
      }
      const files = [];
      let totalAdded = 0;
      let totalRemoved = 0;
      for (const line of res.stdout.split("\n")) {
        if (!line.trim()) continue;
        const [a, r, ...rest] = line.split("\t");
        const added = a === "-" ? 0 : Number(a) || 0;
        const removed = r === "-" ? 0 : Number(r) || 0;
        totalAdded += added;
        totalRemoved += removed;
        files.push({ file: rest.join("\t"), added, removed });
      }
      return { files, count: files.length, totalAdded, totalRemoved };
    },

    async agents() {
      const live = resolveLiveTerminals();
      const rows = [];
      for (const t of live.values()) {
        if (!t.isLiveAgent) continue;
        rows.push({
          address: t.address,
          name: t.agentName,
          space: t.space_name || "",
          status: t.status || "",
          age: t.since != null ? formatDuration(Date.now() - t.since) : "",
        });
      }
      return { rows, count: rows.length };
    },
  };
  const out = Object.create(null);
  for (const [name, fn] of Object.entries(all)) {
    if (!allowed || allowed.has(name)) out[name] = fn;
  }
  Object.assign(out, commands);
  // Off unless config.json loaded: a config that failed to load must not grant permission.
  if (config && config.agentCommands !== false) out.command = (args) => runCommand(args?.run, args?.timeout);
  return out;
}

class DashboardCoordinator {
  constructor() {
    this.subscribers = new Set();
    this.waiters = new Set();
    this.version = 0;
    this.ownerCx = null;
    this.watchHandle = null;
    this.pollTimer = null;
    this.syncInFlight = false;
    this.syncQueued = false;

    this.configLoaded = false;
    this.config = null;
    this.ui = createOpenUI();
    this.rebuildLibrary(null);

    // pageId -> PageState
    this.pages = new Map();
    // pageId -> { runtime, unsubscribe, source, close }
    this.runtimes = new Map();
    this.shownBy = new Map(); // open view -> the pageId it shows
    // terminal -> created_ms cache (evicted when terminal leaves liveTerms)
    this.createdMsCache = new Map();
    // machine -> resolved remote pages root ("~/.config/herdr-app/data/pages")
    this.remotePagesRoots = new Map();
    // remote pageId -> last synced file-checksum fingerprint
    this.remoteFingerprints = new Map();
    // paneId -> pageId for every open mode:"page" pane (splits & standalone tabs),
    // persisted via shared() so panes survive restarts and layout reloads.
    this.pagePanes = new Map();
    // paneId -> mounted OpenUIDashboard view instance currently owning that pane
    this.claimedPanes = new Map();
    this.loadPagePanes();
    this.hasSyncedRemotes = false;
    // "${pageId}:${machine|'local'}:${path}" -> { rel, stamp, loadingSince? }: the cached copy
    // (relative to appHome) and the page updated_at it was taken at
    this.imageCache = new Map();
    // relative appHome asset path -> { w, h }
    this.imageDims = new Map();
    // Clearing the last run's image copies, started by the first copy
    this.imageCacheCleared = null;
    // "${themeKey}\0${code}" -> loading, ready (with SVG and dimensions), or error.
    this.mermaidCache = new Map();
    this.mermaidCachePrepared = null;
    this.mermaidFilePrefix = Date.now().toString(36);
    this.mermaidFileSeq = 0;
    this.mermaidInFlight = 0;
    this.mermaidSweepAt = 0;
    // Whether the optional `viewer` mod is installed locally (for remote HTML / localhost tunneling)
    this.hasViewerMod = false;
  }

  rebuildLibrary(config) {
    this.config = config;
    const { library, componentSignatures } = createOpenUIHerdrLibrary(this.ui, config);
    this.library = library;
    this.componentSignatures = componentSignatures;
    this.schema = library.toJSONSchema();
    this.parser = this.ui.createParser(this.schema, "Stack");
  }

  async ensureConfig() {
    if (this.configLoaded) return;
    this.configLoaded = true;
    try {
      this.hasViewerMod = await fs.exists(`${appHome()}/mods/viewer/mod.json`);
    } catch {
      this.hasViewerMod = false;
    }
    const raw = await LOCAL_IO.readText(`${appHome()}/mods/openui-dashboard/config.json`);
    if (!raw) return;
    try {
      this.rebuildLibrary(JSON.parse(raw));
    } catch (e) {
      console.warn(`openui-dashboard: config.json not loaded, agent commands off: ${e?.message ?? e}`);
    }
  }

  pagesRoot() {
    return `${appHome()}/data/pages`;
  }

  subscribe(cx) {
    this.subscribers.add(cx);
    if (!checking() && !this.ownerCx) {
      this.startOwner(cx);
    }
  }

  unsubscribe(cx) {
    this.subscribers.delete(cx);
    if (this.ownerCx === cx) {
      this.stopOwner();
      const next = this.subscribers.values().next().value ?? null;
      if (next && !checking()) {
        this.startOwner(next);
      }
    }
  }

  waitForChange(lastVersion) {
    if (this.version !== lastVersion) {
      return Promise.resolve(this.version);
    }
    return new Promise((resolve) => {
      this.waiters.add(resolve);
    });
  }

  notifyAll() {
    this.version += 1;
    const v = this.version;
    for (const resolve of [...this.waiters]) {
      this.waiters.delete(resolve);
      try {
        resolve(v);
      } catch {}
    }
    for (const cx of this.subscribers) {
      try {
        cx.notify();
      } catch {}
    }
  }

  startOwner(cx) {
    this.ownerCx = cx;
    this.requestSync(cx);

    cx.spawn(async (taskCx) => {
      const root = this.pagesRoot();
      try {
        await fs.mkdir(root, { recursive: true });
      } catch {}
      while (this.ownerCx === cx) {
        try {
          const watch = watchFolder(root);
          this.watchHandle = watch;
          await watch;
          if (this.ownerCx !== cx) break;
          await this.syncOnce(taskCx);
        } catch {
          if (this.ownerCx !== cx) break;
          await taskCx.sleep(1000);
          await this.syncOnce(taskCx);
        }
      }
    });

    this.pollTimer = cx.timer.every(2000, () => {
      if (this.ownerCx === cx) {
        this.sweepMermaidCache(cx);
        this.requestSync(cx);
      }
    });
  }

  stopOwner() {
    this.ownerCx = null;
    if (this.watchHandle) {
      try {
        this.watchHandle.cancel();
      } catch {}
      this.watchHandle = null;
    }
    if (this.pollTimer) {
      try {
        this.pollTimer.cancel();
      } catch {}
      this.pollTimer = null;
    }
    for (const pageId of [...this.runtimes.keys()]) {
      this.disposeRuntime(pageId);
    }
  }

  // Which page each open view shows (view -> pageId). Live query runtimes mount
  // and run only while an open page view (tab, split pane, or floating window
  // selecting that page) is mounted and the page is not ended — never from the
  // sidebar alone. Herdr keeps background tabs mounted and does not expose
  // per-tab visibility to mods, so a mounted background tab still counts as
  // open; hiding the Herdr window pauses repeating intervals.
  showPage(view, pageId, { immediate = false } = {}) {
    const prev = this.shownBy.get(view) ?? null;
    if (prev === pageId) return;
    if (pageId) this.shownBy.set(view, pageId);
    else this.shownBy.delete(view);
    const reconcile = () => {
      if (prev && !this.isPageShown(prev)) {
        this.disposeRuntime(prev);
      }
      if (pageId && this.isPageShown(pageId)) {
        const p = this.pages.get(pageId);
        if (p) this.ensurePageRuntime(pageId, p.source, p.parsed, p.ended);
      }
    };
    if (immediate) reconcile();
    else queueMicrotask(reconcile);
  }

  isPageShown(pageId) {
    for (const id of this.shownBy.values()) if (id === pageId) return true;
    return false;
  }

  // Pages whose user paused their live queries, kept in herdr's shared store so a
  // pause survives closing the tab and restarting herdr. Opening the page still
  // runs each query once; only the repeats stop.
  isQueryPaused(pageId) {
    const ids = shared(PAUSED_KEY);
    return Array.isArray(ids) && ids.includes(pageId);
  }

  setQueryPaused(pageId, paused) {
    const ids = (Array.isArray(shared(PAUSED_KEY)) ? shared(PAUSED_KEY) : []).filter((id) => id !== pageId);
    setShared(PAUSED_KEY, paused ? [...ids, pageId] : ids);
  }

  disposeRuntime(pageId) {
    const rt = this.runtimes.get(pageId);
    if (!rt) return;
    this.runtimes.delete(pageId);
    try {
      rt.close();
    } catch {}
    // Keep evaluatedRoot for sidebar previews, but clear loading state since no
    // query can finish once the runtime is gone.
    const p = this.pages.get(pageId);
    if (p && p.isQueryLoading) {
      p.isQueryLoading = false;
      this.notifyAll();
    }
  }

  ensurePageRuntime(pageId, source, parsed, isEnded) {
    const hasQueries = (parsed?.queryStatements?.length ?? 0) > 0;
    // A pause belongs to this agent's run: a later agent in the same terminal starts unpaused.
    if (isEnded && this.isQueryPaused(pageId)) this.setQueryPaused(pageId, false);
    if (!hasQueries || isEnded || !this.ownerCx || !this.isPageShown(pageId)) {
      this.disposeRuntime(pageId);
      return;
    }
    const existing = this.runtimes.get(pageId);
    if (existing && existing.source === source) return;

    if (existing) {
      existing.source = source;
      existing.rerender(source);
      return;
    }

    const ownerCx = this.ownerCx;
    const rtUi = createOpenUI({
      setInterval: (cb, ms) => {
        const clamped = Math.max(MIN_REFRESH_MS, Number(ms) || MIN_REFRESH_MS);
        return ownerCx.timer.every(clamped, () => {
          // Pause live refresh while the window is hidden or the user paused this page
          if (herdrWindow()?.visible === false || this.isQueryPaused(pageId) || !this.isPageShown(pageId)) return;
          cb();
        });
      },
      clearInterval: (task) => {
        try {
          task?.cancel?.();
        } catch {}
      },
    });
    const { library } = createOpenUIHerdrLibrary(rtUi, this.config);
    const tools = buildPageTools(() => this.pages.get(pageId), this.config);
    const runtime = rtUi.createRendererRuntime({
      library,
      toolProvider: () => tools,
    });

    let closed = false;
    let queued = false;
    let curSource = source;
    let liveCommands = { commands: [], hasPolling: false };

    const applyTree = (out) => {
      const tree = out?.tree ?? out;
      const p = this.pages.get(pageId);
      if (!p || !tree) return;
      liveCommands = describePageCommands(p.parsed?.queryStatements, out?.view, this.config, rtUi.evaluate);
      if (tree.root) {
        p.evaluatedRoot = tree.root;
        p.analysis = analyzeControls(tree.root, p.source);
        p.liveControls = p.analysis.controls.filter((c) => !p.sentMap.has(c.key));
        p.waitingCount = p.ended ? 0 : p.liveControls.length;
      }
      p.isQueryLoading = Boolean(tree.isQueryLoading);
      p.queryErrors = Array.isArray(tree.queryErrors) ? tree.queryErrors : [];
      this.notifyAll();
    };

    const unsubscribe = runtime.subscribe(() => {
      if (queued || closed) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (closed) return;
        const tree = runtime.render(curSource, false);
        runtime.commit();
        applyTree(tree);
      });
    });

    const initial = runtime.render(curSource, false);
    runtime.mount();
    runtime.commit();
    applyTree(initial);

    this.runtimes.set(pageId, {
      source: curSource,
      get liveCommands() {
        return liveCommands;
      },
      rerender(nextSource) {
        curSource = nextSource;
        const tree = runtime.render(curSource, false);
        runtime.commit();
        applyTree(tree);
      },
      close() {
        closed = true;
        unsubscribe();
        runtime.unmount();
      },
    });
  }

  requestSync(cx) {
    if (this.syncInFlight) {
      this.syncQueued = true;
      return;
    }
    const runner = cx || this.ownerCx;
    if (!runner) return;
    runner.spawn(async (taskCx) => {
      await this.syncOnce(taskCx);
    });
  }

  async getCreatedMs(terminal) {
    if (this.createdMsCache.has(terminal)) {
      return this.createdMsCache.get(terminal);
    }
    try {
      const res = await hc(["get", terminal, "--json"]);
      if (res.code === 0) {
        const info = JSON.parse(res.stdout);
        const ms = typeof info.created_ms === "number" ? info.created_ms : null;
        this.createdMsCache.set(terminal, ms);
        return ms;
      }
    } catch {}
    return null;
  }

  // Single-RPC portable POSIX sh probe per remote machine: resolves pages root,
  // lists page folders, checksums their state files, and lists waiting patches.
  // Returns null if the machine is unreachable, or { root, dirs } on success.
  async probeRemotePages(machine) {
    const script =
      'root="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/data/pages"; ' +
      'printf "R\\t%s\\n" "$root"; ' +
      '[ -d "$root" ] || { printf "__NO_DIR__\\n"; exit 0; }; ' +
      'for d in "$root"/*; do ' +
      '[ -d "$d" ] || continue; ' +
      'printf "D\\t%s\\n" "${d##*/}"; ' +
      'for f in meta.json page.oui error.txt answers.jsonl; do ' +
      'if [ -f "$d/$f" ]; then c=$(cksum "$d/$f" 2>/dev/null); printf "F\\t%s\\t%s\\n" "$f" "$c"; fi; ' +
      'done; ' +
      'if [ -d "$d/patches" ]; then ' +
      'for p in "$d/patches"/*.oui; do if [ -f "$p" ]; then printf "P\\t%s\\n" "${p##*/}"; fi; done; ' +
      'fi; ' +
      'done';
    try {
      const res = await exec("sh", ["-c", script], { on: machine, timeout: 8000 });
      if (res.code !== 0) return null;
      let root = this.remotePagesRoots.get(machine) ?? null;
      const dirs = new Map();
      let cur = null;
      for (const line of res.stdout.split("\n")) {
        if (!line || line === "__NO_DIR__") continue;
        if (line.startsWith("R\t")) {
          const r = line.slice(2).trim();
          if (r) {
            root = r;
            this.remotePagesRoots.set(machine, r);
          }
        } else if (line.startsWith("D\t")) {
          const name = line.slice(2).trim();
          if (isSafeName(name)) {
            cur = { files: new Set(), fpParts: [], patches: [] };
            dirs.set(name, cur);
          } else {
            cur = null;
          }
        } else if (cur && line.startsWith("F\t")) {
          const rest = line.slice(2);
          const tab = rest.indexOf("\t");
          if (tab !== -1) {
            const fname = rest.slice(0, tab);
            const sig = rest.slice(tab + 1);
            cur.files.add(fname);
            cur.fpParts.push(`${fname}:${sig}`);
          }
        } else if (cur && line.startsWith("P\t")) {
          const pname = line.slice(2).trim();
          if (pname.endsWith(".oui") && isSafeName(pname)) {
            cur.patches.push(pname);
          }
        }
      }
      if (!root) return null;
      for (const info of dirs.values()) {
        info.patches.sort();
        info.fingerprint = info.fpParts.join("\n");
      }
      return { root, dirs };
    } catch {
      return null;
    }
  }

  async syncRemoteMachine(machine, liveTerms, cx) {
    const probe = await this.probeRemotePages(machine);
    if (!probe) return null; // unreachable; preserve existing in-memory pages
    const io = makeIo(machine);
    const present = new Set();

    for (const [dirName, info] of probe.dirs) {
      const pageId = `${machine}/${dirName}`;
      present.add(pageId);
      const existing = this.pages.get(pageId);
      const { subName, terminalAddr } = parsePageId(pageId);
      const live = liveTerms.get(terminalAddr) ?? null;

      // Fast path: unchanged remote files, no pending patches, and no meta.json
      // fields need updating -> refresh live terminal fields in memory (0 RPCs).
      if (
        existing &&
        info.patches.length === 0 &&
        this.remoteFingerprints.get(pageId) === info.fingerprint
      ) {
        const liveEnded = !live?.isLiveAgent;
        const endedChanged = liveEnded !== Boolean(existing.ended);
        const spaceChanged = Boolean(
          live?.space &&
            (existing.space !== live.space || existing.space_name !== live.space_name)
        );
        const expectedAgent = live?.agentName
          ? subName
            ? `${live.agentName} · ${subName}`
            : live.agentName
          : null;
        const agentChanged = Boolean(expectedAgent && existing.agent !== expectedAgent);
        const needsStarted = Boolean(live && existing.started == null);
        let reusedId = false;
        if (live && existing.started != null) {
          const liveStarted = await this.getCreatedMs(terminalAddr);
          reusedId = liveStarted != null && liveStarted !== existing.started;
        }
        if (!endedChanged && !spaceChanged && !agentChanged && !needsStarted && !reusedId) {
          existing.detail = live?.detail ?? existing.detail ?? null;
          existing.isLiveAgent = Boolean(live?.isLiveAgent);
          existing.status = live?.status ?? null;
          existing.since = live?.since ?? null;
          existing.program = live?.program ?? existing.program ?? null;
          existing.ownPane = live?.ownPane ?? null;
          existing.cwd = live?.cwd ?? existing.cwd ?? null;
          existing.waitingCount = existing.ended ? 0 : existing.liveControls.length;
          this.ensurePageRuntime(pageId, existing.source, existing.parsed, existing.ended);
          continue;
        }
      }

      try {
        const wroteDisk = await this.syncPageFolder(
          pageId,
          liveTerms,
          cx,
          machine,
          probe.root,
          io,
          info
        );
        if (!wroteDisk) {
          this.remoteFingerprints.set(pageId, info.fingerprint);
        } else {
          this.remoteFingerprints.delete(pageId);
        }
      } catch {
        // Transient remote error on one page should not abort other pages.
        this.remoteFingerprints.delete(pageId);
      }
    }

    return present;
  }

  async syncOnce(cx) {
    if (this.syncInFlight) {
      this.syncQueued = true;
      return;
    }
    this.syncInFlight = true;
    try {
      await this.ensureConfig();
      const root = this.pagesRoot();
      try {
        await fs.mkdir(root, { recursive: true });
      } catch {}

      const liveTerms = resolveLiveTerminals();
      // Evict cached created_ms for terminals no longer live so the ID reuse
      // guard detects a reused terminal ID during the same session.
      for (const tid of [...this.createdMsCache.keys()]) {
        if (!liveTerms.has(tid)) this.createdMsCache.delete(tid);
      }

      // Scan local machine first so local watchFolder updates are never blocked
      // by slow or timing-out remote machines.
      const localDirs = ((await LOCAL_IO.readdir(root)) ?? []).filter(isSafeName);
      const presentLocal = new Set(localDirs);

      for (const dirName of localDirs) {
        try {
          await this.syncPageFolder(dirName, liveTerms, cx, null, root, LOCAL_IO);
        } catch {}
      }

      // Remove deleted local folders right away
      for (const [id, page] of [...this.pages.entries()]) {
        if (page.machine == null && !presentLocal.has(id)) {
          this.disposeRuntime(id);
          this.pages.delete(id);
        }
      }

      // Collect available remote machines
      const remoteMachines = [];
      const seenRemotes = new Set();
      for (const m of machines() ?? []) {
        if (m.name && m.layout !== "unavailable" && !seenRemotes.has(m.name)) {
          seenRemotes.add(m.name);
          remoteMachines.push(m.name);
        }
      }
      for (const s of spaces() ?? []) {
        if (s.machine && !seenRemotes.has(s.machine)) {
          seenRemotes.add(s.machine);
          remoteMachines.push(s.machine);
        }
      }

      // Skip periodic remote probes while the window is hidden (after initial sync)
      const shouldPollRemotes =
        remoteMachines.length > 0 &&
        (!this.hasSyncedRemotes || herdrWindow()?.visible !== false);

      if (shouldPollRemotes) {
        // Notify local changes immediately before awaiting remote RPCs
        this.notifyAll();
        const results = await Promise.allSettled(
          remoteMachines.map(async (m) => [m, await this.syncRemoteMachine(m, liveTerms, cx)])
        );
        this.hasSyncedRemotes = true;
        const presentByMachine = new Map();
        for (const r of results) {
          if (r.status === "fulfilled" && r.value[1] != null) {
            presentByMachine.set(r.value[0], r.value[1]);
          }
        }
        // Remove deleted remote folders only for machines that probed cleanly
        for (const [id, page] of [...this.pages.entries()]) {
          const m = page.machine ?? parsePageId(id).machine;
          if (m == null) continue;
          const present = presentByMachine.get(m);
          if (present && !present.has(id)) {
            this.disposeRuntime(id);
            this.pages.delete(id);
            this.remoteFingerprints.delete(id);
          }
        }
      }

      await this.cleanupSpacesAndEnded();
      this.notifyAll();
    } finally {
      this.syncInFlight = false;
      if (this.syncQueued) {
        this.syncQueued = false;
        this.requestSync(cx);
      }
    }
  }

  async syncPageFolder(
    pageId,
    liveTerms,
    cx,
    machine = null,
    root = null,
    io = LOCAL_IO,
    probeInfo = null
  ) {
    const { dirName, baseTerminal, subName, terminalAddr } = parsePageId(pageId);
    const baseRoot = root ?? this.pagesRoot();
    const dir = `${baseRoot}/${dirName}`;
    const hasFile = (name) => !probeInfo || probeInfo.files.has(name);

    // Fetch existing files in parallel (single RTT for remote pages)
    const [metaRaw, initialSourceRaw, initialErrorRaw, answersRaw] = await Promise.all([
      hasFile("meta.json") ? io.readText(`${dir}/meta.json`) : Promise.resolve(null),
      hasFile("page.oui") ? io.readText(`${dir}/page.oui`) : Promise.resolve(null),
      hasFile("error.txt") ? io.readText(`${dir}/error.txt`) : Promise.resolve(null),
      hasFile("answers.jsonl") ? io.readText(`${dir}/answers.jsonl`) : Promise.resolve(null),
    ]);

    let meta = null;
    if (metaRaw) {
      try {
        meta = JSON.parse(metaRaw);
      } catch {}
    }

    // Is this folder a current terminal folder (or `<tid>--<subname>` sub-dashboard)?
    const live = liveTerms.get(terminalAddr) ?? null;

    // Terminal ID reuse guard: if a live terminal with this ID started at a
    // different created_ms than meta.started, rename the old folder aside.
    if (live && meta?.started != null) {
      const liveStarted = await this.getCreatedMs(terminalAddr);
      if (liveStarted != null && liveStarted !== meta.started) {
        const archivedDir = subName
          ? `${baseTerminal}-${meta.started}--${subName}`
          : `${baseTerminal}-${meta.started}`;
        meta.ended = true;
        meta.ended_at = meta.ended_at ?? Date.now();
        await io.writeText(`${dir}/meta.json`, JSON.stringify(meta, null, 2));
        await io.rename(dir, `${baseRoot}/${archivedDir}`);
        this.disposeRuntime(pageId);
        if (this.isQueryPaused(pageId)) this.setQueryPaused(pageId, false);
        this.pages.delete(pageId);
        this.remoteFingerprints.delete(pageId);
        return true;
      }
    }

    const qualifySpace = (sid) =>
      sid && machine && !String(sid).includes("/") ? `${machine}/${sid}` : sid ?? null;
    const unqualifySpace = (sid) =>
      sid && machine && String(sid).startsWith(`${machine}/`)
        ? String(sid).slice(machine.length + 1)
        : sid ?? null;

    // Initialize or update meta (keep meta.json unqualified on disk so a local
    // Herdr on that machine and a remote Herdr viewing it never clash).
    let metaDirty = false;
    if (!meta) {
      const started = live ? await this.getCreatedMs(terminalAddr) : null;
      meta = {
        terminal: baseTerminal,
        space: unqualifySpace(live?.space ?? null),
        space_name: live?.space_name ?? null,
        agent: subName ? `${live?.agentName ?? baseTerminal} · ${subName}` : (live?.agentName ?? dirName),
        started,
        ended: !live?.isLiveAgent,
        ended_at: live?.isLiveAgent ? null : Date.now(),
        updated_at: Date.now(),
      };
      metaDirty = true;
    } else {
      if (live) {
        if (meta.started == null) {
          const started = await this.getCreatedMs(terminalAddr);
          if (started != null) {
            meta.started = started;
            metaDirty = true;
          }
        }
        const diskSpace = unqualifySpace(live.space);
        if (diskSpace && (meta.space !== diskSpace || meta.space_name !== live.space_name)) {
          meta.space = diskSpace;
          meta.space_name = live.space_name;
          metaDirty = true;
        }
        const expectedAgent = live.agentName
          ? subName
            ? `${live.agentName} · ${subName}`
            : live.agentName
          : null;
        if (expectedAgent && meta.agent !== expectedAgent) {
          meta.agent = expectedAgent;
          metaDirty = true;
        }
        if (live.isLiveAgent && meta.ended) {
          // Revived agent in the same shell terminal!
          meta.ended = false;
          meta.ended_at = null;
          metaDirty = true;
        } else if (!live.isLiveAgent && !meta.ended) {
          meta.ended = true;
          meta.ended_at = Date.now();
          metaDirty = true;
        }
      } else if (!meta.ended) {
        meta.ended = true;
        meta.ended_at = Date.now();
        metaDirty = true;
      }
    }

    // Apply any waiting patches in filename order via shared core.js
    let currentSource = initialSourceRaw ?? "";
    let errorText = initialErrorRaw ?? null;
    const patchFiles = probeInfo
      ? probeInfo.patches
      : ((await io.readdir(`${dir}/patches`)) ?? [])
          .filter((f) => f.endsWith(".oui") && isSafeName(f))
          .sort();

    const patchRes =
      patchFiles.length > 0
        ? await applyPatches(dir, currentSource, errorText, patchFiles, io, {
            ui: this.ui,
            parser: this.parser,
            componentSignatures: this.componentSignatures,
            sleep: cx ? (ms) => cx.sleep(ms) : null,
          })
        : { source: currentSource, errorText, appliedAny: false, rejectedAny: false };
    currentSource = patchRes.source;
    errorText = patchRes.errorText;
    const appliedAny = patchRes.appliedAny;
    if (appliedAny) {
      meta.updated_at = Date.now();
      metaDirty = true;
    }

    if (metaDirty) {
      await io.writeText(`${dir}/meta.json`, JSON.stringify(meta, null, 2));
    }

    // Parse current page.oui
    const existingState = this.pages.get(pageId);
    const prevHashes = existingState?.analysis?.stmtHashes ?? new Map();
    let parsed = existingState?.parsed ?? null;
    let analysis = existingState?.analysis ?? { controls: [], nodeToControlKey: new WeakMap(), stmtHashes: new Map() };

    if (currentSource && (appliedAny || !existingState || existingState.source !== currentSource)) {
      parsed = this.parser.parse(currentSource);
      analysis = analyzeControls(parsed.root, currentSource);
    }

    // Track newly added or modified statements for changed-part highlight
    const nowMs = Date.now();
    const changedStatements = new Map();
    if (existingState?.changedStatements) {
      for (const [sid, exp] of existingState.changedStatements) {
        if (exp > nowMs) changedStatements.set(sid, exp);
      }
    }
    if (appliedAny && existingState?.source) {
      let highlightedAny = false;
      for (const [sid, h] of analysis.stmtHashes) {
        if (sid === "root") continue;
        if (prevHashes.get(sid) !== h) {
          changedStatements.set(sid, nowMs + HIGHLIGHT_MS);
          highlightedAny = true;
        }
      }
      if (highlightedAny && this.ownerCx) {
        this.ownerCx.timer.after(HIGHLIGHT_MS + 100, () => this.notifyAll());
      }
    }

    // Parse sent answers from answers.jsonl
    const sentMap = parseAnswersJsonl(answersRaw);

    // Preserve staged answers & form state for controls whose key still exists
    // (including previously-sent controls the user clicked again to re-send).
    const validKeys = new Set(analysis.controls.map((c) => c.key));
    const staged = new Map();
    if (existingState?.staged) {
      for (const [k, v] of existingState.staged) {
        if (validKeys.has(k)) {
          staged.set(k, v);
        }
      }
    }
    const sameSource = Boolean(existingState && existingState.source === currentSource);
    const formValues = new Map();
    if (existingState?.formValues) {
      for (const [k, v] of existingState.formValues) {
        if (sameSource || validKeys.has(k)) {
          formValues.set(k, v);
        } else if (k.startsWith("stmt:")) {
          // Preserve standalone text drafts while their statement and field name remain.
          const allowedFields = analysis.standaloneTextFields?.get(k);
          if (allowedFields && v instanceof Map) {
            const kept = new Map();
            for (const [fn, val] of v) {
              if (allowedFields.has(fn) && typeof val === "string") kept.set(fn, val);
            }
            if (kept.size > 0) formValues.set(k, kept);
          }
        }
      }
      // For a changed Form, preserve text drafts only when (statement, formName) matches
      // uniquely across the patch; staged answers still require the exact unchanged control key.
      if (!sameSource && existingState.analysis?.formMeta && analysis.formMeta) {
        const indexForms = (a) => {
          const byOwner = new Map(); // "stmt\0formName" -> control | null (ambiguous)
          for (const c of a.controls ?? []) {
            if (c.kind !== "form") continue;
            const name = a.formMeta?.get(c.key)?.formName ?? "";
            if (!name) continue;
            const owner = `${c.statement}\0${name}`;
            byOwner.set(owner, byOwner.has(owner) ? null : c);
          }
          return byOwner;
        };
        const prevForms = indexForms(existingState.analysis);
        const nextForms = indexForms(analysis);
        for (const [owner, nextCtrl] of nextForms) {
          if (!nextCtrl || formValues.has(nextCtrl.key)) continue;
          const prevCtrl = prevForms.get(owner);
          if (!prevCtrl) continue;
          const prevFields = existingState.formValues.get(prevCtrl.key);
          const nextTextFields = analysis.formMeta.get(nextCtrl.key)?.textFields;
          if (!prevFields || !nextTextFields) continue;
          const kept = new Map();
          for (const [fn, val] of prevFields) {
            if (nextTextFields.has(fn) && typeof val === "string") kept.set(fn, val);
          }
          if (kept.size > 0) formValues.set(nextCtrl.key, kept);
        }
      }
    }
    const composerNote = existingState?.composerNote ?? "";
    // Per-answer details, keyed by control. Kept through unstage/re-pick so a
    // slip doesn't lose typing; cleared on Send (for sent answers) and Clear.
    const details = new Map();
    for (const [k, v] of existingState?.details ?? []) {
      if (validKeys.has(k)) details.set(k, v);
    }
    const composerResetSeq = existingState?.composerResetSeq ?? 0;

    const liveControls = analysis.controls.filter((c) => !sentMap.has(c.key));
    const isEnded = Boolean(meta.ended);
    const waitingCount = isEnded ? 0 : liveControls.length;

    this.pages.set(pageId, {
      pageId,
      machine: machine ?? null,
      pageDir: dir,
      terminal: terminalAddr,
      space: qualifySpace(meta.space),
      space_name: meta.space_name || "Unassigned",
      agent: meta.agent || meta.terminal,
      detail: live?.detail ?? existingState?.detail ?? null,
      started: meta.started ?? null,
      ended: isEnded,
      ended_at: meta.ended_at ?? null,
      updated_at: meta.updated_at ?? 0,
      isLiveAgent: Boolean(live?.isLiveAgent),
      status: live?.status ?? null,
      since: live?.since ?? null,
      program: live?.program ?? existingState?.program ?? null,
      ownPane: live?.ownPane ?? null,
      cwd: live?.cwd ?? existingState?.cwd ?? null,
      source: currentSource,
      parsed,
      evaluatedRoot:
        existingState && existingState.source === currentSource
          ? existingState.evaluatedRoot ?? null
          : null,
      isQueryLoading: isEnded ? false : (existingState?.isQueryLoading ?? false),
      queryErrors: existingState?.queryErrors ?? [],
      analysis,
      sentMap,
      staged,
      formValues,
      composerNote,
      composerResetSeq,
      details,
      uiState: existingState?.uiState ?? new Map(),
      changedStatements,
      liveControls,
      waitingCount,
      errorText,
      lastSendError: existingState?.lastSendError ?? null,
    });

    this.ensurePageRuntime(pageId, currentSource, parsed, isEnded);
    return metaDirty || appliedAny || patchRes.rejectedAny;
  }

  async appendAnswers(pageId, entries) {
    const page = this.pages.get(pageId);
    if (!page?.pageDir) return;
    const io = makeIo(page.machine);
    const lines = entries.map((e) => JSON.stringify(e)).join("\n") + "\n";
    await io.appendText(`${page.pageDir}/answers.jsonl`, lines);
    this.remoteFingerprints.delete(pageId);
  }

  async cleanupSpacesAndEnded() {
    // Snapshot machines() and spaces() synchronously together so a remote
    // disconnect during earlier awaits never looks like deleted spaces.
    const readyMachines = new Set();
    for (const m of machines() ?? []) {
      if (m.layout === "ready") readyMachines.add(m.name ?? null);
    }
    if (readyMachines.size === 0) return;

    const validSpaceIds = new Set(
      (spaces() ?? []).filter((s) => readyMachines.has(s.machine ?? null)).map((s) => s.id)
    );
    // Remove pages belonging to deleted spaces (only on ready machines)
    for (const page of [...this.pages.values()]) {
      if (!readyMachines.has(page.machine)) continue;
      if (page.space && !validSpaceIds.has(page.space)) {
        await this.dismissPage(page.pageId);
      }
    }
    // Cap ended pages to MAX_ENDED_PER_SPACE per (machine, space) on ready machines
    const endedBySpace = new Map();
    for (const page of this.pages.values()) {
      if (!page.ended) continue;
      if (!readyMachines.has(page.machine)) continue;
      const key = `${page.machine ?? ""}:${page.space || "_none"}`;
      if (!endedBySpace.has(key)) endedBySpace.set(key, []);
      endedBySpace.get(key).push(page);
    }
    for (const list of endedBySpace.values()) {
      if (list.length <= MAX_ENDED_PER_SPACE) continue;
      list.sort((a, b) => (b.ended_at ?? b.updated_at) - (a.ended_at ?? a.updated_at));
      for (const old of list.slice(MAX_ENDED_PER_SPACE)) {
        await this.dismissPage(old.pageId);
      }
    }
  }

  async dismissPage(pageId) {
    const page = this.pages.get(pageId);
    if (!page?.pageDir) return;
    const io = makeIo(page.machine);
    this.disposeRuntime(pageId);
    this.pages.delete(pageId);
    this.remoteFingerprints.delete(pageId);
    await io.rmDir(page.pageDir);
    this.notifyAll();
  }

  getIdleMs(page) {
    if (!page || page.ended) return null;
    if (page.status !== "idle" && page.status !== "done") return null;
    if (page.since == null) return null;
    return Math.max(0, Date.now() - page.since);
  }

  isLongIdle(page) {
    const ms = this.getIdleMs(page);
    return ms != null && ms >= LONG_IDLE_MS;
  }

  // Single delivery function: pastes formatted answers into the agent's terminal
  // without pressing Enter, and jumps the user to the agent so they can review
  // or add a note before submitting.
  async deliver(page, text, cx) {
    if (!page || page.ended || !page.isLiveAgent) {
      return { ok: false, error: "Agent is no longer running." };
    }
    if (page.status === "blocked") {
      return { ok: false, error: "Agent is on a dialog." };
    }
    if (!cx || typeof cx.write_to_clipboard !== "function") {
      return { ok: false, error: "No active window context to paste answers." };
    }
    // Runs synchronously before any await while `cx` is live.
    cx.write_to_clipboard(text);
    run("agent.focus", { terminal: page.terminal });
    const landed = await new Promise((resolve) => {
      cx.spawn(async (taskCx) => {
        await taskCx.sleep(140);
        const curFocus = focused();
        const focusedAddr = curFocus?.terminal ?? curFocus?.agent ?? null;
        const ok = focusedAddr === page.terminal;
        if (ok) run("terminal.paste");
        resolve(ok);
      });
    });
    if (!landed) {
      return {
        ok: false,
        error: "Target terminal did not take focus — answers were copied to your clipboard; paste manually.",
      };
    }
    return { ok: true };
  }

  getUiState(page, key, fallback) {
    if (page?.uiState?.has(key)) return page.uiState.get(key);
    return fallback;
  }

  setUiState(pageId, key, value) {
    const page = this.pages.get(pageId);
    if (!page) return;
    if (page.uiState.has(key) && Object.is(page.uiState.get(key), value)) return;
    page.uiState.set(key, value);
    this.notifyAll();
  }

  getFormField(page, formKey, fieldName, defaultValue) {
    const map = page?.formValues?.get(formKey);
    if (map && map.has(fieldName)) return map.get(fieldName);
    return defaultValue;
  }

  setFormField(pageId, formKey, fieldName, value) {
    const page = this.pages.get(pageId);
    if (!page) return;
    if (!page.formValues.has(formKey)) {
      page.formValues.set(formKey, new Map());
    }
    page.formValues.get(formKey).set(fieldName, value);
    const control = page.analysis?.controls?.find((c) => c.key === formKey);
    if (control?.kind === "form") {
      this.stageForm(pageId, formKey);
    } else if (control?.kind === "choice") {
      this.stageChoice(page, control, value);
    } else {
      this.notifyAll();
    }
  }

  // A question's pick overwrites its staged entry: "name: value" for the agent,
  // labeled with the question so the composer says which one it answers.
  stageChoice(page, control, value) {
    const meta = page.analysis.choiceMeta?.get(control.key);
    const optionLabel = meta?.options.get(String(value)) ?? String(value);
    page.staged.set(control.key, {
      control,
      label: control.question || optionLabel,
      pick: control.question ? optionLabel : "",
      message: `${meta?.name || meta?.question || "answer"}: ${value}`,
    });
    page.lastSendError = null;
    this.notifyAll();
  }

  // Forms always overwrite their staged entry (never toggle off): field edits
  // keep the current button header, and clicking a form button sets that header.
  stageForm(pageId, formKey, buttonLabel, buttonMessage) {
    const page = this.pages.get(pageId);
    if (!page) return;
    const control = page.analysis.controls.find((c) => c.key === formKey);
    if (!control) return;
    const prev = page.staged.get(formKey);
    const meta = page.analysis?.formMeta?.get(formKey);
    const { label, message } = buildFormPayload(
      meta,
      page.formValues.get(formKey),
      buttonLabel ?? prev?.buttonLabel,
      buttonMessage ?? prev?.buttonMessage
    );
    page.staged.set(formKey, {
      control,
      label,
      message,
      buttonLabel: buttonLabel ?? prev?.buttonLabel ?? null,
      buttonMessage: buttonMessage ?? prev?.buttonMessage ?? null,
    });
    page.lastSendError = null;
    this.notifyAll();
  }

  formatStagedAnswers(pageId) {
    const page = this.pages.get(pageId);
    if (!page) return "";
    return formatAnswers(this.stagedWithDetails(page), page.composerNote, page.pageDir);
  }

  // Staged answers in the order their questions appear on the page.
  stagedInPageOrder(page) {
    const order = new Map(page.analysis.controls.map((c, i) => [c.key, i]));
    return [...page.staged.entries()].sort(
      ([a], [b]) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity)
    );
  }

  stagedWithDetails(page) {
    return this.stagedInPageOrder(page).map(([key, item]) => ({
      ...item,
      details: page.details.get(key) ?? "",
    }));
  }

  setAnswerDetails(pageId, controlKey, text) {
    const page = this.pages.get(pageId);
    if (!page) return;
    const next = String(text ?? "");
    const cur = page.details.get(controlKey) ?? "";
    if (next === cur) return;
    if (next) page.details.set(controlKey, next);
    else page.details.delete(controlKey);
    this.notifyAll();
  }

  setComposerNote(pageId, text) {
    const page = this.pages.get(pageId);
    if (!page) return;
    page.composerNote = String(text ?? "");
    this.notifyAll();
  }

  unstage(pageId, controlKey) {
    const page = this.pages.get(pageId);
    if (!page || !page.staged.has(controlKey)) return;
    page.staged.delete(controlKey);
    // A question shows only what's staged, so removing its answer clears the pick.
    if (page.analysis.choiceMeta?.has(controlKey)) {
      page.formValues.delete(controlKey);
    }
    this.notifyAll();
  }

  clearComposerAndStaged(pageId) {
    const page = this.pages.get(pageId);
    if (!page) return;
    for (const key of page.staged.keys()) {
      if (page.analysis.choiceMeta?.has(key)) page.formValues.delete(key);
    }
    page.staged.clear();
    page.details.clear();
    page.composerNote = "";
    page.composerResetSeq = (page.composerResetSeq ?? 0) + 1;
    page.lastSendError = null;
    this.notifyAll();
  }

  // Buttons toggle on repeat click of the same option.
  handleControlAnswer(pageId, controlKey, label, message) {
    const page = this.pages.get(pageId);
    if (!page) return;
    const control = page.analysis.controls.find((c) => c.key === controlKey);
    if (!control) return;

    const existing = page.staged.get(controlKey);
    if (existing && existing.message === message) {
      page.staged.delete(controlKey);
    } else {
      // Labeled by the question it answers when the page shows one, with the
      // picked option beside it in the composer's answers dock.
      const question = control.question ?? "";
      page.staged.set(controlKey, {
        control,
        label: question || label,
        pick: question ? label : "",
        message,
      });
    }
    page.lastSendError = null;
    this.notifyAll();
  }

  async sendStagedAnswers(pageId, cx) {
    const page = this.pages.get(pageId);
    if (!page || page.sending) return;
    const items = this.stagedWithDetails(page);
    const note = String(page.composerNote ?? "").trim();
    const pageDir = page.pageDir ?? `${this.pagesRoot()}/${page.pageId}`;
    const combinedText = formatAnswers(items, note, pageDir);
    if (!combinedText) return;

    page.sending = true;
    try {
      const res = await this.deliver(page, combinedText, cx);
      const cur = this.pages.get(pageId) ?? page;
      if (!res.ok) {
        cur.lastSendError = res.error;
        return;
      }

      const now = Date.now();
      let appendErr = null;
      if (items.length > 0) {
        const entries = items.map(({ control, message }) => ({
          statement: control.statement,
          place: control.place,
          hash: control.hash,
          message,
          at: now,
        }));
        try {
          await this.appendAnswers(pageId, entries);
        } catch (err) {
          appendErr = `Answers pasted, but failed to record history: ${String(err?.message ?? err)}`;
        }
        const latest = this.pages.get(pageId) ?? cur;
        for (const e of entries) {
          const key = `${e.statement}#${e.place}@${e.hash}`;
          latest.sentMap.set(key, e);
          latest.staged.delete(key);
          latest.details.delete(key);
        }
        latest.liveControls = latest.analysis.controls.filter((c) => !latest.sentMap.has(c.key));
        latest.waitingCount = latest.ended ? 0 : latest.liveControls.length;
      }
      const latest = this.pages.get(pageId) ?? cur;
      latest.composerNote = "";
      latest.composerResetSeq = (latest.composerResetSeq ?? 0) + 1;
      latest.lastSendError = appendErr;
    } finally {
      const latest = this.pages.get(pageId) ?? page;
      latest.sending = false;
      this.notifyAll();
    }
  }

  // Resolve a `props.page` value to this window's coordinator pageId.
  // Herdr stores mod props verbatim in each machine's core doc (never
  // machine-qualifying them), so panes/tabs store an unqualified dirName and
  // resolve against the active space's machine here. Popout overlays are
  // window-local and always pass the full pageId.
  resolvePageId(rawPageId, { popout = false } = {}) {
    if (!rawPageId) return null;
    const raw = String(rawPageId);
    if (popout) return raw;
    const { machine, dirName } = parsePageId(raw);
    if (!machine) {
      const allSpaces = spaces() ?? [];
      const activeSpaceId = focused()?.space ?? allSpaces.find((s) => s.active)?.id ?? null;
      const activeMachine = allSpaces.find((s) => s.id === activeSpaceId)?.machine ?? null;
      return activeMachine ? `${activeMachine}/${dirName}` : dirName;
    }
    if (this.pages.has(raw)) return raw;
    // Backwards-compat: if a remote Herdr wrote a machine-qualified pageId
    // into our local core doc and we're viewing it locally, strip our own prefix.
    const isKnownRemote =
      (machines() ?? []).some((m) => m.name === machine) ||
      (spaces() ?? []).some((s) => s.machine === machine);
    return isKnownRemote ? raw : dirName;
  }

  loadPagePanes() {
    const saved = shared(PAGE_PANES_KEY);
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return;
    for (const [paneId, pageId] of Object.entries(saved)) {
      if (typeof paneId === "string" && paneId && typeof pageId === "string" && pageId) {
        this.pagePanes.set(paneId, pageId);
      }
    }
  }

  persistPagePanes() {
    if (checking()) return;
    const next = {};
    for (const [paneId, pageId] of this.pagePanes.entries()) {
      next[paneId] = pageId;
    }
    const prev = shared(PAGE_PANES_KEY);
    const prevObj = prev && typeof prev === "object" && !Array.isArray(prev) ? prev : null;
    const nextKeys = Object.keys(next);
    if (
      prevObj &&
      Object.keys(prevObj).length === nextKeys.length &&
      nextKeys.every((k) => prevObj[k] === next[k])
    ) {
      return;
    }
    setShared(PAGE_PANES_KEY, next);
  }

  prunePagePanes(allPanes = panes() ?? []) {
    const readyMachines = new Set(
      (machines() ?? []).filter((m) => m.layout === "ready").map((m) => m.name ?? null)
    );
    if (readyMachines.size === 0) return;
    const liveIds = new Set(
      allPanes.filter((p) => p.mod === "openui-dashboard").map((p) => p.pane)
    );
    let changed = false;
    for (const paneId of [...this.pagePanes.keys()]) {
      const slash = paneId.indexOf("/");
      const machine = slash === -1 ? null : paneId.slice(0, slash);
      if (!readyMachines.has(machine)) continue;
      if (!liveIds.has(paneId)) {
        this.pagePanes.delete(paneId);
        this.claimedPanes.delete(paneId);
        changed = true;
      }
    }
    if (changed) this.persistPagePanes();
  }

  registerPagePane(paneId, pageId, view = null) {
    if (!paneId || !pageId) return;
    if (view) this.claimedPanes.set(paneId, view);
    if (this.pagePanes.get(paneId) !== pageId) {
      this.pagePanes.set(paneId, pageId);
      this.persistPagePanes();
    }
  }

  unregisterPagePane(paneId) {
    if (!paneId) return;
    this.claimedPanes.delete(paneId);
    if (this.pagePanes.delete(paneId)) {
      this.persistPagePanes();
    }
  }

  releasePagePane(view, paneId) {
    if (!paneId || this.claimedPanes.get(paneId) !== view) return;
    this.claimedPanes.delete(paneId);
    const stillExists = (panes() ?? []).some(
      (p) => p.pane === paneId && p.mod === "openui-dashboard"
    );
    if (!stillExists && this.pagePanes.delete(paneId)) {
      this.persistPagePanes();
    }
  }

  // Adopt a newly mounted mode:"page" view's pane id (Herdr does not pass
  // props().pane to mod panes or expose mod props on panes(), so we match
  // against the pane list snapshot taken in init() before publish_model).
  // If another live pane already shows this page, focus that one and close
  // this duplicate (handles herdr-file-viewer's inbox button splitting again).
  adoptPagePane(view, pageId, { panesBeforeMount = null, isSplit = false } = {}) {
    if (!pageId) return null;
    const allPanes = panes() ?? [];
    this.prunePagePanes(allPanes);
    const modPanes = allPanes.filter((p) => p.mod === "openui-dashboard");

    const isUnclaimed = (p) => !this.claimedPanes.has(p.pane) && !this.pagePanes.has(p.pane);
    const added = panesBeforeMount
      ? modPanes.filter((p) => !panesBeforeMount.has(p.pane) && isUnclaimed(p))
      : [];

    // If no new pane was added since init(), this view is mounting for an
    // existing pane in the active tab (e.g. after restart or switching to an
    // unmounted tab). Only claim a persisted pane in the active tab so a new
    // pane created in a background tab never steals another tab's persisted id.
    if (added.length === 0) {
      const focTab = focused()?.tab ?? null;
      const persisted = focTab
        ? modPanes.find(
            (p) =>
              p.tab === focTab &&
              this.pagePanes.get(p.pane) === pageId &&
              !this.claimedPanes.has(p.pane)
          )
        : null;
      if (persisted) {
        this.claimedPanes.set(persisted.pane, view);
        return { paneId: persisted.pane, duplicate: false };
      }
    }

    const pool = added.length > 0 ? added : modPanes.filter(isUnclaimed);
    if (pool.length === 0) return null;

    let candidate = null;
    if (pool.length === 1) {
      candidate = pool[0];
    } else {
      const focPane = focused()?.pane ?? null;
      candidate = pool.find((p) => p.pane === focPane) ?? null;
      const page = this.pages.get(pageId);
      if (!candidate && isSplit && page?.ownPane) {
        const agentPane = allPanes.find((p) => p.pane === page.ownPane);
        if (agentPane) {
          candidate = pool.find((p) => p.tab === agentPane.tab) ?? null;
        }
      }
      if (!candidate && !isSplit) {
        const tabPanes = new Map();
        for (const p of allPanes) {
          tabPanes.set(p.tab, (tabPanes.get(p.tab) ?? 0) + 1);
        }
        candidate = pool.find((p) => tabPanes.get(p.tab) === 1) ?? null;
      }
    }
    if (!candidate) return null;

    const page = this.pages.get(pageId) ?? { pageId };
    const existing = this.findOpenPagePane(page, { excludePane: candidate.pane });
    if (existing) {
      if (existing.tab) run("tab.select", { id: existing.tab });
      if (existing.pane) run("pane.focus", { pane: existing.pane });
      run("pane.close", { pane: candidate.pane });
      return { paneId: candidate.pane, duplicate: true };
    }

    this.registerPagePane(candidate.pane, pageId, view);
    return { paneId: candidate.pane, duplicate: false };
  }

  findTrackedPagePanes(pageId, { excludePane = null } = {}) {
    if (!pageId) return [];
    const allPanes = panes() ?? [];
    this.prunePagePanes(allPanes);
    return allPanes.filter(
      (p) =>
        p.mod === "openui-dashboard" &&
        p.pane !== excludePane &&
        this.pagePanes.get(p.pane) === pageId
    );
  }

  findSplitPane(page, { excludePane = null } = {}) {
    if (!page) return null;
    const allPanes = panes() ?? [];
    const agentPane = page.ownPane ? allPanes.find((p) => p.pane === page.ownPane) : null;
    const tracked = this.findTrackedPagePanes(page.pageId, { excludePane });
    if (tracked.length > 0) {
      if (agentPane) {
        const besideAgent = tracked.find((p) => p.tab === agentPane.tab);
        if (besideAgent) return { pane: besideAgent.pane, tab: besideAgent.tab };
      }
      const sharedTab = tracked.find((p) =>
        allPanes.some((x) => x.tab === p.tab && x.pane !== p.pane)
      );
      if (sharedTab) return { pane: sharedTab.pane, tab: sharedTab.tab };
    }
    if (!agentPane) return null;
    // Fallback for an untracked split pane (e.g. opened before persistence):
    // only for primary pages when this agent is the sole terminal in its tab
    // and the pane isn't tracked for a different page.
    const { subName } = parsePageId(page.pageId);
    if (subName) return null;
    const tabTerminals = allPanes.filter((p) => p.tab === agentPane.tab && p.terminal);
    if (tabTerminals.length > 1) return null;
    const splitPane = allPanes.find(
      (p) =>
        p.tab === agentPane.tab &&
        p.mod === "openui-dashboard" &&
        p.pane !== excludePane &&
        (!this.pagePanes.has(p.pane) || this.pagePanes.get(p.pane) === page.pageId)
    );
    return splitPane ? { pane: splitPane.pane, tab: splitPane.tab } : null;
  }

  findStandaloneTab(page, { excludePane = null } = {}) {
    if (!page) return null;
    const allPanes = panes() ?? [];
    const tracked = this.findTrackedPagePanes(page.pageId, { excludePane });
    const trackedTab = tracked.find(
      (p) => !allPanes.some((x) => x.tab === p.tab && x.pane !== p.pane)
    );
    if (trackedTab) return { pane: trackedTab.pane, tab: trackedTab.tab };
    if (!page.agent) return null;
    const { dirName } = parsePageId(page.pageId);
    const localTabName = `Page: ${page.agent} (${dirName})`;
    const qualifiedTabName = `Page: ${page.agent} (${page.pageId})`;
    const modTabIds = new Set(
      allPanes
        .filter(
          (p) =>
            p.mod === "openui-dashboard" &&
            p.pane !== excludePane &&
            (!this.pagePanes.has(p.pane) || this.pagePanes.get(p.pane) === page.pageId)
        )
        .map((p) => p.tab)
    );
    for (const s of spaces() ?? []) {
      const sameMachine = (s.machine ?? null) === (page.machine ?? null);
      const existing = s.tabs?.find(
        (t) =>
          modTabIds.has(t.id) &&
          (t.name === qualifiedTabName || (sameMachine && t.name === localTabName))
      );
      if (existing) {
        const p = allPanes.find(
          (x) =>
            x.tab === existing.id &&
            x.mod === "openui-dashboard" &&
            x.pane !== excludePane
        );
        return { pane: p?.pane ?? null, tab: existing.id };
      }
    }
    return null;
  }

  // Find an already-open openui-dashboard pane for this page (split beside agent,
  // split in another tab, or standalone tab), however it was opened.
  findOpenPagePane(page, opts = {}) {
    return this.findSplitPane(page, opts) ?? this.findStandaloneTab(page, opts);
  }

  // Swap from standalone tab -> attached split beside agent.
  attachBesideAgent(pageId, cx, sourcePaneId = null) {
    const page = this.pages.get(pageId);
    if (!page?.ownPane) return;
    const allPanes = panes() ?? [];
    const standalone =
      (sourcePaneId
        ? (() => {
            const p = allPanes.find((x) => x.pane === sourcePaneId);
            return p ? { pane: p.pane, tab: p.tab } : null;
          })()
        : null) ?? this.findStandaloneTab(page);
    if (standalone?.pane) this.unregisterPagePane(standalone.pane);
    this.splitBesideAgent(pageId, cx);
    if (standalone?.tab) {
      run("pane.close", { pane: standalone.pane });
    }
  }

  // Swap from attached split -> standalone tab.
  moveToTab(pageId, sourcePaneId = null) {
    const page = this.pages.get(pageId);
    if (!page) return;
    const splitPaneId = sourcePaneId ?? this.findSplitPane(page)?.pane ?? null;
    if (splitPaneId) this.unregisterPagePane(splitPaneId);
    this.openPageTab(pageId);
    if (splitPaneId) {
      run("pane.close", { pane: splitPaneId });
    }
  }

  // Pop out a page into the single floating Dashboards window (optionally closing
  // the split pane or standalone tab it came from so there's no duplicate).
  popOutPage(pageId, closeSource = true, sourcePaneId = null) {
    const page = this.pages.get(pageId);
    if (!page) return;
    const split = closeSource ? this.findSplitPane(page) : null;
    const standalone = closeSource ? this.findStandaloneTab(page) : null;
    openOverlay({
      mod: "openui-dashboard",
      kind: "window",
      key: "openui-dashboard",
      keep: true,
      props: { mode: "window", page: pageId },
    });
    if (closeSource) {
      const closedPanes = new Set();
      if (split?.pane) {
        closedPanes.add(split.pane);
        this.unregisterPagePane(split.pane);
        run("pane.close", { pane: split.pane });
      }
      if (standalone?.tab) {
        if (standalone.pane) {
          closedPanes.add(standalone.pane);
          this.unregisterPagePane(standalone.pane);
        }
        run("tab.close", { id: standalone.tab });
      }
      if (sourcePaneId && !closedPanes.has(sourcePaneId)) {
        this.unregisterPagePane(sourcePaneId);
        run("pane.close", { pane: sourcePaneId });
      }
    }
  }

  // Default sidebar click: focus already-open split/tab first; otherwise split
  // beside the live agent (or open a tab if the agent has no live pane).
  openPageDefault(pageId, cx) {
    const page = this.pages.get(pageId);
    if (!page) return;
    const existing = this.findOpenPagePane(page);
    if (existing) {
      if (existing.tab) run("tab.select", { id: existing.tab });
      if (existing.pane) run("pane.focus", { pane: existing.pane });
      return;
    }
    if (!page.ended && page.ownPane) {
      this.splitBesideAgent(pageId, cx);
      return;
    }
    this.openPageTab(pageId);
  }

  // Open a page as a tab in its space (or focus it if already open as a tab).
  openPageTab(pageId) {
    const page = this.pages.get(pageId);
    if (!page) return;
    const allSpaces = spaces() ?? [];
    const targetSpace = page.space || allSpaces.find((s) => s.active)?.id || null;
    if (!targetSpace) return;

    const existing = this.findStandaloneTab(page);
    if (existing?.tab) {
      run("tab.select", { id: existing.tab });
      return;
    }
    const sp = allSpaces.find((s) => s.id === targetSpace);
    const sameMachine = (sp?.machine ?? null) === (page.machine ?? null);
    const { dirName } = parsePageId(pageId);
    const tabName = sameMachine
      ? `Page: ${page.agent} (${dirName})`
      : `Page: ${page.agent} (${page.pageId})`;
    run("tab.new", {
      space: targetSpace,
      name: tabName,
      mod: "openui-dashboard",
      props: { mode: "page", page: sameMachine ? dirName : pageId },
    });
  }

  focusAgent(pageId) {
    const page = this.pages.get(pageId);
    if (!page || page.ended || !page.isLiveAgent) return;
    run("agent.focus", { terminal: page.terminal });
  }

  // Split this page beside its agent's terminal pane and focus it (or focus existing split).
  splitBesideAgent(pageId, _cx) {
    const page = this.pages.get(pageId);
    if (!page?.ownPane) return;
    const existingSplit = this.findSplitPane(page);
    if (existingSplit) {
      run("tab.select", { id: existingSplit.tab });
      run("pane.focus", { pane: existingSplit.pane });
      return;
    }
    const allPanes = panes() ?? [];
    const agentPane = allPanes.find((p) => p.pane === page.ownPane);
    if (agentPane) {
      run("tab.select", { id: agentPane.tab });
    }
    const { dirName } = parsePageId(pageId);
    run("pane.split", {
      pane: page.ownPane,
      direction: "right",
      mod: "openui-dashboard",
      props: { mode: "page", page: dirName, split: true },
    });
  }

  // Return pages grouped by space, ordered: waiting (stopped before working) first.
  getGroupedPages(filterSpaceId = null) {
    const spaceOrder = new Map();
    const spaceNames = new Map();
    for (const s of spaces() ?? []) {
      spaceOrder.set(s.id, s.index);
      spaceNames.set(s.id, s.machine ? `${s.name} · ${s.machine}` : s.name);
    }

    const groups = new Map();
    for (const page of this.pages.values()) {
      if (!page.source && !page.errorText) continue;
      if (filterSpaceId && page.space !== filterSpaceId) continue;
      const sid = page.space || "_unassigned";
      const fallbackName = page.space_name
        ? page.machine
          ? `${page.space_name} · ${page.machine}`
          : page.space_name
        : "Other";
      const sname = (page.space && spaceNames.get(page.space)) || fallbackName;
      if (!groups.has(sid)) {
        groups.set(sid, {
          spaceId: page.space,
          spaceName: sname,
          order: page.space && spaceOrder.has(page.space) ? spaceOrder.get(page.space) : 9999,
          active: [],
          ended: [],
        });
      }
      const g = groups.get(sid);
      if (page.ended) {
        g.ended.push(page);
      } else {
        g.active.push(page);
      }
    }

    const statusRank = (p) => {
      if (p.waitingCount > 0) {
        if (p.status === "blocked") return 0;
        if (p.status === "done") return 1;
        if (p.status === "idle") return 2;
        return 3; // working while waiting
      }
      return 4;
    };

    for (const g of groups.values()) {
      g.active.sort((a, b) => {
        const ra = statusRank(a);
        const rb = statusRank(b);
        if (ra !== rb) return ra - rb;
        return (b.updated_at ?? 0) - (a.updated_at ?? 0);
      });
      g.ended.sort((a, b) => (b.ended_at ?? b.updated_at) - (a.ended_at ?? a.updated_at));
    }

    return [...groups.values()].sort((a, b) => a.order - b.order);
  }

  // Resolve an image src to a path GPUI's `image()` can load: remote http(s)
  // URLs are fetched via `curl` on the page's machine (GPUI here has no
  // HttpClient), and every file path (absolute, file://, or relative to the
  // page's folder, on the page's machine) is copied into
  // `${appHome()}/data/image-cache/` through `exec`, since the mod's fs can't
  // read outside $HOME and can't reach other machines. File copies are redone
  // when their page changes, under a new name, because GPUI caches by path.
  resolveImageSrc(page, rawSrc, liveCx = null) {
    if (typeof rawSrc !== "string") return null;
    const trimmed = rawSrc.trim();
    if (!trimmed) return null;
    const machine = page?.machine ?? null;
    const stamp = page?.updated_at ?? 0;

    if (/^https?:\/\//i.test(trimmed)) {
      // Shared per (machine, URL): this entry owns its fetch state, failure count,
      // and retry deadline; pages only read it and never reset its backoff.
      const key = `url:${machine ?? "local"}:${trimmed}`;
      const entry = this.imageCache.get(key);
      if (entry?.rel) return entry.rel;
      const now = Date.now();
      const loading = Boolean(entry?.loadingSince && now - entry.loadingSince < IMAGE_LOAD_STALE_MS);
      const inBackoff = entry?.retryAt != null && now < entry.retryAt;
      if (!loading && !inBackoff) {
        const runner = liveCx || this.ownerCx;
        if (runner && !checking()) this.cacheImage(runner, key, trimmed, machine, 0, { isRemote: true });
      }
      return null;
    }

    let path = trimmed;
    if (path.startsWith("file://")) {
      try {
        path = decodeURIComponent(path.slice("file://".length));
      } catch {
        path = path.slice("file://".length);
      }
    }
    // A relative path is the page's own: agents put screenshots beside the
    // page (`shots/x.png`), on whichever machine the page lives.
    if (!path.startsWith("/")) {
      if (!page?.pageDir || path.includes("..") || path.includes(":")) return null;
      path = `${page.pageDir.replace(/\/+$/, "")}/${path.replace(/^\.\//, "")}`;
    }

    // Per page: the copy is retaken at its own page's updated_at, so two pages showing
    // one file would otherwise retake it on every render.
    const key = `${page?.pageId ?? ""}:${machine ?? "local"}:${path}`;
    const entry = this.imageCache.get(key);
    const now = Date.now();
    const loading = entry?.loadingSince && now - entry.loadingSince < IMAGE_LOAD_STALE_MS;
    const retryDue = !entry?.rel && entry?.retryAt != null && now >= entry.retryAt;
    const stampChanged = entry?.stamp !== stamp && entry?.failedStamp !== stamp;
    if (!loading && (stampChanged || retryDue)) {
      const runner = liveCx || this.ownerCx;
      if (runner && !checking()) this.cacheImage(runner, key, path, machine, stamp);
    }
    return entry?.rel ?? null;
  }

  cacheImage(runner, key, source, machine, stamp, opts = {}) {
    const isRemote = Boolean(opts.isRemote);
    const prev = this.imageCache.get(key);
    const gen = (prev?.gen ?? 0) + 1;
    this.imageCache.set(key, { ...prev, loadingSince: Date.now(), gen });

    const cleanPath = source.split(/[?#]/)[0];
    const fallbackExt = cleanPath.match(/\.([A-Za-z0-9]{1,5})$/)?.[1].toLowerCase() ?? "png";
    const safeMachine = machine ? machine.replace(/[^A-Za-z0-9_-]/g, "_") : "local";

    runner.spawn(async (taskCx) => {
      let writtenRel = null;
      let writtenDest = null;
      let writtenDims = null;
      try {
        // stdout is capped at 8 MiB; refuse files whose base64 wouldn't fit.
        const script = isRemote ? IMAGE_FETCH_SCRIPT : IMAGE_READ_SCRIPT;
        const res = await exec("sh", ["-c", script, "sh", source], {
          on: machine,
          timeout: 20000,
        });
        if (res.code === 0 && res.stdout) {
          const bin = atob(res.stdout.replace(/\s+/g, ""));
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const ext = detectImageExt(bytes, fallbackExt);
          const rel = isRemote
            ? `data/image-cache/${safeMachine}-${fnv1a(key)}-g${gen}.${ext}`
            : `data/image-cache/${safeMachine}-${fnv1a(key)}-${stamp.toString(36)}-g${gen}.${ext}`;
          const dest = `${appHome()}/${rel}`;
          // Copies are named per run (imageCache starts empty): clear the last run's first.
          this.imageCacheCleared ??= LOCAL_IO.rmDir(`${appHome()}/data/image-cache`);
          await this.imageCacheCleared;
          await fs.mkdir(`${appHome()}/data/image-cache`, { recursive: true });
          await fs.writeFile(dest, bytes);
          writtenRel = rel;
          writtenDest = dest;
          writtenDims = parseImageDimensions(bytes);
        }
      } catch {}

      // If a newer attempt superseded this generation, discard our own file and leave cache untouched.
      if (this.imageCache.get(key)?.gen !== gen) {
        if (writtenDest) await LOCAL_IO.unlink(writtenDest).catch(() => {});
        return;
      }

      let next;
      if (writtenRel) {
        if (writtenDims) this.imageDims.set(writtenRel, writtenDims);
        if (prev?.rel && prev.rel !== writtenRel) {
          this.imageDims.delete(prev.rel);
          await LOCAL_IO.unlink(`${appHome()}/${prev.rel}`).catch(() => {});
        }
        next = isRemote ? { rel: writtenRel, gen } : { rel: writtenRel, stamp, gen };
      } else {
        const failures = (prev?.failures ?? 0) + 1;
        const delay = Math.min(IMAGE_RETRY_MAX_MS, IMAGE_RETRY_BASE_MS * Math.pow(2, failures - 1));
        next = isRemote
          ? { rel: null, failures, retryAt: Date.now() + delay, gen }
          : {
              rel: prev?.rel ?? null,
              stamp: prev?.rel ? prev.stamp : null,
              failedStamp: stamp,
              failures,
              retryAt: Date.now() + delay,
              gen,
            };
      }
      this.imageCache.set(key, next);
      this.notifyAll();
      if (isRemote && !next.rel && next.failures <= IMAGE_RETRY_AUTO_MAX && typeof taskCx?.sleep === "function") {
        const scheduledRetryAt = next.retryAt;
        const retryDelay = Math.max(0, scheduledRetryAt - Date.now());
        await taskCx.sleep(retryDelay);
        const cur = this.imageCache.get(key);
        if (cur && cur.gen === gen && !cur.rel && cur.retryAt === scheduledRetryAt && !cur.loadingSince) {
          this.notifyAll();
        }
      }
    });
  }

  mermaidThemeSpec() {
    const t = theme();
    const colors = {
      bg: t.surface || t.background || "#17191d",
      fg: t.foreground || "#eeeeef",
      accent: t.accent || undefined,
      muted: t.muted || undefined,
      border: t.border || undefined,
      surface: t.raised && t.raised !== (t.surface || t.background) ? t.raised : undefined,
    };
    return {
      colors,
      themeKey: JSON.stringify([
        colors.bg,
        colors.fg,
        colors.accent ?? "",
        colors.muted ?? "",
        colors.border ?? "",
        colors.surface ?? "",
      ]),
    };
  }

  resolveMermaid(rawCode, liveCx = null) {
    const code = String(rawCode ?? "").trim();
    if (!code) return { status: "error", error: "Empty Mermaid diagram" };
    const spec = this.mermaidThemeSpec();
    const mapKey = `${spec.themeKey}\0${code}`;
    const entry = this.mermaidCache.get(mapKey);
    if (entry) {
      if (entry.status !== "loading") entry.lastUsed = Date.now();
      return entry;
    }

    const runner = liveCx || this.ownerCx;
    // On completion we redraw, so diagrams that are still needed try again
    // for a slot. Don't queue obsolete edits or diagrams in a closed view.
    if (runner && !checking() && this.mermaidInFlight < MERMAID_CONCURRENCY) {
      this.renderMermaid(runner, mapKey, code, spec);
    }
    return { status: "loading" };
  }

  sweepMermaidCache(cx) {
    const now = Date.now();
    if (!this.mermaidCache.size || now < this.mermaidSweepAt) return;
    this.mermaidSweepAt = now + MERMAID_SWEEP_MS;
    const staleFiles = [];
    for (const [key, entry] of this.mermaidCache) {
      if (entry.status === "loading" || now - entry.lastUsed < MERMAID_IDLE_MS) continue;
      this.mermaidCache.delete(key);
      if (entry.status === "ready") {
        this.imageDims.delete(entry.src);
        staleFiles.push(`${appHome()}/${entry.src}`);
      }
    }
    if (staleFiles.length) {
      cx.spawn(async () => {
        for (const path of staleFiles) await fs.unlink(path).catch(() => {});
      }, { owner: null });
    }
  }

  renderMermaid(runner, mapKey, code, spec) {
    ++this.mermaidInFlight;
    this.mermaidCache.set(mapKey, { status: "loading" });

    // The map compares exact inputs. A distinct file per attempt also keeps
    // hash collisions and evictions from reusing a path in GPUI's image cache.
    const runId = `${this.mermaidFilePrefix}-${++this.mermaidFileSeq}`;
    runner.spawn(async () => {
      const cacheDir = `${appHome()}/data/mermaid-cache`;
      const rel = `data/mermaid-cache/m-${fnv1a(code)}-${fnv1a(spec.themeKey)}-${runId}.svg`;
      const dest = `${appHome()}/${rel}`;
      const scriptPath = `${appHome()}/mods/openui-dashboard/mermaid-render.cjs`;
      const tempInput = `${dest}.mmd`;
      let next;

      try {
        this.mermaidCachePrepared ??= LOCAL_IO.rmDir(cacheDir);
        await this.mermaidCachePrepared;
        await fs.mkdir(cacheDir, { recursive: true });
        // A file keeps diagram text out of argv and avoids OS argument byte limits.
        await fs.writeFile(tempInput, code);

        // Always run on herdr's own machine (never `on: page.machine`).
        const res = await exec("node", [scriptPath, tempInput, dest, JSON.stringify(spec.colors)], {
          timeout: 20000,
        });
        if (res.code !== 0) {
          const message = (res.stderr || res.stdout || "").trim().split(/\r?\n/)[0];
          throw new Error(message || `Node.js exited with code ${res.code}`);
        }
        const { w, h } = JSON.parse(res.stdout);
        next = { status: "ready", src: rel, w, h };
      } catch (err) {
        const message = String(err?.message || err).trim().split(/\r?\n/)[0];
        const missingNode = /cannot run node:.*(?:no such file or directory|os error 2\b)/i.test(message);
        next = {
          status: "error",
          error: missingNode ? "Node.js is required to render Mermaid diagrams" : message,
        };
        await fs.unlink(dest).catch(() => {});
      } finally {
        await fs.unlink(tempInput).catch(() => {});
      }

      next.lastUsed = Date.now();
      if (next.status === "ready") this.imageDims.set(rel, next);
      this.mermaidCache.set(mapKey, next);
      --this.mermaidInFlight;
      this.notifyAll();
    }, { owner: null }); // The cache is shared; closing the requesting view must not cancel its job.
  }

  // Open an @OpenUrl target: delegate local/remote HTML files, file paths, and
  // localhost URLs to the optional `viewer` mod (which serves & SSH-tunnels
  // remote pages automatically), and open external http(s) URLs in the browser.
  openUrl(page, rawTarget) {
    if (typeof rawTarget !== "string") return;
    let target = rawTarget.trim();
    if (!target) return;
    if (target.startsWith("file://")) {
      try {
        target = decodeURIComponent(target.slice("file://".length));
      } catch {
        target = target.slice("file://".length);
      }
    }
    const isHttp = /^https?:\/\//i.test(target);
    const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(\/|$)/i.test(target);
    const isFilePath = target.startsWith("/");

    if (this.hasViewerMod && (isFilePath || isLocalhost)) {
      openOverlay({
        kind: "popup",
        at: "pointer",
        width: 230,
        height: 38,
        mod: "viewer",
        props: { open: { path: target, on: page?.machine ?? null } },
      });
      return;
    }
    if (isHttp || (isFilePath && !page?.machine)) {
      exec("xdg-open", [target]).catch(() => {
        exec("open", [target]).catch(() => {});
      });
    }
  }

  getImageDimensions(relPath) {
    const dims = relPath ? this.imageDims.get(relPath) : null;
    if (dims?.lastUsed != null) dims.lastUsed = Date.now(); // The lightbox still uses this Mermaid image.
    return dims ?? null;
  }
}

function detectImageExt(bytes, fallback = "png") {
  if (!bytes || bytes.length < 4) return fallback;
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "gif";
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  ) {
    return "webp";
  }
  return fallback;
}

function parseImageDimensions(bytes) {
  if (!bytes || bytes.length < 24) return null;
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // PNG
  if (b[0] === 137 && b[1] === 80 && b[2] === 78 && b[3] === 71) {
    return { w: d.getUint32(16), h: d.getUint32(20) };
  }
  // GIF
  if (b[0] === 71 && b[1] === 73 && b[2] === 70) {
    return { w: d.getUint16(6, true), h: d.getUint16(8, true) };
  }
  // WebP: RIFF....WEBP, then a VP8X, VP8L or VP8 chunk
  const tag = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  if (b.length >= 30 && tag(0) === "RIFF" && tag(8) === "WEBP") {
    const chunk = tag(12);
    const u24 = (o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
    if (chunk === "VP8X") return { w: 1 + u24(24), h: 1 + u24(27) };
    if (chunk === "VP8L") {
      return {
        w: 1 + (((b[22] & 0x3f) << 8) | b[21]),
        h: 1 + (((b[24] & 0xf) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6)),
      };
    }
    if (chunk === "VP8 ") {
      return { w: d.getUint16(26, true) & 0x3fff, h: d.getUint16(28, true) & 0x3fff };
    }
  }
  // JPEG
  if (b[0] === 255 && b[1] === 216) {
    let i = 2;
    while (i + 3 < b.length) {
      if (b[i++] !== 255) break;
      while (b[i] === 255) i++;
      const m = b[i++];
      if (m === 0xd9 || m === 0xda) break;
      if (m === 1 || (m >= 0xd0 && m <= 0xd7)) continue;
      if (i + 2 > b.length) break;
      const len = d.getUint16(i);
      if (len < 2 || i + len > b.length) break;
      if (len >= 7 && m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { w: d.getUint16(i + 5), h: d.getUint16(i + 3) };
      }
      i += len;
    }
  }
  return null;
}

export const coordinator = new DashboardCoordinator();
