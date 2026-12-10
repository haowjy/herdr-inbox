import {
  agents,
  appHome,
  checking,
  closeOverlay,
  exec,
  hc,
  machines,
  openOverlay,
  panes,
  readTextFile,
  run,
  spaces,
  terminals,
  watchFolder,
  window as herdrWindow,
} from "herdr";
import { InputState, TextareaState } from "gpui-base";
import * as fs from "fs/promises";
import { createOpenUI } from "./lang-core.js";
import { COMPONENT_SIGNATURES, createInboxLibrary } from "./library.js";

export const LONG_IDLE_MS = 30 * 60 * 1000; // 30 minutes
const HIGHLIGHT_MS = 2500;
const MIN_REFRESH_MS = 5000;
const MAX_ENDED_PER_SPACE = 20;
const GIT_READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];

function isSafeName(name) {
  return (
    typeof name === "string" &&
    name.length > 0 &&
    !name.includes("/") &&
    !name.includes("\\") &&
    !name.includes("..") &&
    !name.startsWith(".") &&
    !name.startsWith("_")
  );
}

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function formatDuration(ms) {
  if (ms == null || ms < 0) return "";
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  return `${d}d`;
}

// Extract top-level `name = ...` statement source slices from merged page.oui
// so we can hash each statement's source for control versioning.
function splitStatementSources(source) {
  const map = new Map();
  if (!source) return map;
  const lines = source.split("\n");
  let curName = null;
  let curLines = [];
  const flush = () => {
    if (curName) {
      map.set(curName, curLines.join("\n").trim());
    }
  };
  for (const line of lines) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (m) {
      flush();
      curName = m[1];
      curLines = [line];
    } else if (curName) {
      curLines.push(line);
    }
  }
  flush();
  return map;
}

export function extractButtonAction(node) {
  const label = String(node?.props?.label ?? "Click");
  const action = node?.props?.action;
  if (!action || typeof action !== "object") {
    return { kind: "to_assistant", label, message: label };
  }
  const name = action.name ?? action.type ?? "";
  if (name === "OpenUrl" || name === "open_url") {
    const url = String(
      action.mappedProps?.url?.v ??
        action.params?.url ??
        action.args?.[0]?.v ??
        ""
    );
    return { kind: "open_url", label, url };
  }
  const message = String(
    action.mappedProps?.message?.v ??
      action.params?.message ??
      action.args?.[0]?.v ??
      label
  );
  return { kind: "to_assistant", label, message };
}

function isOpenUrlButton(node) {
  if (!node || node.typeName !== "Button") return false;
  return extractButtonAction(node).kind === "open_url";
}

// Walk the parsed AST to assign deterministic control keys to every interactive
// control (Buttons group, standalone Button, Form).
export function analyzeControls(root, sourceText) {
  const stmtSources = splitStatementSources(sourceText);
  const stmtHashes = new Map();
  for (const [name, src] of stmtSources) {
    stmtHashes.set(name, fnv1a(src));
  }

  const controls = [];
  const nodeToControlKey = new WeakMap();
  const textFields = []; // { formKey, fieldName, kind, placeholder, value, rows }
  const formMeta = new Map(); // formKey -> { label, message, defaults: Map }
  const perStmtCount = new Map();

  function nextKey(stmtId) {
    const stmt = stmtId || "root";
    const place = perStmtCount.get(stmt) ?? 0;
    perStmtCount.set(stmt, place + 1);
    const hash = stmtHashes.get(stmt) ?? fnv1a(sourceText || "");
    return {
      key: `${stmt}#${place}@${hash}`,
      statement: stmt,
      place,
      hash,
    };
  }

  function collectFormFields(node, formKey, defaults) {
    if (!node || typeof node !== "object") return;
    const p = node.props ?? {};
    if (node.typeName === "Input" || node.typeName === "TextArea") {
      const fieldName = String(p.name ?? "");
      if (fieldName) {
        textFields.push({
          formKey,
          fieldName,
          kind: node.typeName === "TextArea" ? "textarea" : "input",
          placeholder: p.placeholder ?? "",
          value: p.value ?? "",
          rows: p.rows ?? 3,
        });
        if (p.value != null && String(p.value).trim()) {
          defaults.set(fieldName, String(p.value));
        }
      }
      return;
    }
    if (node.typeName === "OptionCards" || node.typeName === "RadioGroup" || node.typeName === "Select") {
      const fieldName = String(p.name ?? "");
      const defVal = p.defaultValue ?? p.value;
      if (fieldName && defVal != null && defVal !== "") {
        defaults.set(fieldName, defVal);
      }
      return;
    }
    if (node.typeName === "CheckBoxGroup" || node.typeName === "SwitchGroup") {
      const fieldName = String(p.name ?? "");
      if (fieldName && Array.isArray(p.items)) {
        const obj = {};
        let any = false;
        for (const it of p.items) {
          const ip = it?.props ?? {};
          const k = String(ip.name ?? ip.label ?? "");
          if (k && ip.defaultChecked) {
            obj[k] = true;
            any = true;
          }
        }
        if (any) defaults.set(fieldName, obj);
      }
      return;
    }
    for (const val of Object.values(p)) {
      if (Array.isArray(val)) {
        for (const item of val) collectFormFields(item, formKey, defaults);
      } else if (val && typeof val === "object" && val.type === "element") {
        collectFormFields(val, formKey, defaults);
      }
    }
  }

  function walk(node, enclosingStmt, insideButtons) {
    if (!node || typeof node !== "object") return;
    const stmt = node.statementId || enclosingStmt;

    if (node.typeName === "Buttons") {
      const btns = Array.isArray(node.props?.buttons) ? node.props.buttons : [];
      const interactive = btns.filter((b) => b && !isOpenUrlButton(b));
      if (interactive.length > 0) {
        const info = nextKey(stmt);
        const ctrl = { ...info, kind: "buttons" };
        controls.push(ctrl);
        nodeToControlKey.set(node, ctrl.key);
        for (const b of interactive) {
          nodeToControlKey.set(b, ctrl.key);
        }
      }
      return;
    }

    if (node.typeName === "Button" && !insideButtons) {
      if (!isOpenUrlButton(node)) {
        const info = nextKey(stmt);
        const ctrl = { ...info, kind: "button" };
        controls.push(ctrl);
        nodeToControlKey.set(node, ctrl.key);
      }
      return;
    }

    if (node.typeName === "Form") {
      const info = nextKey(stmt);
      const ctrl = { ...info, kind: "form" };
      controls.push(ctrl);
      nodeToControlKey.set(node, ctrl.key);
      const defaults = new Map();
      collectFormFields(node, ctrl.key, defaults);
      const firstBtn = Array.isArray(node.props?.buttons?.props?.buttons)
        ? node.props.buttons.props.buttons[0]
        : null;
      const btnAct = firstBtn ? extractButtonAction(firstBtn) : null;
      const formName = String(node.props?.name ?? stmt);
      formMeta.set(ctrl.key, {
        label: btnAct?.message || btnAct?.label || formName,
        message: btnAct?.message || btnAct?.label || formName,
        defaults,
      });
      return;
    }

    const props = node.props;
    if (!props || typeof props !== "object") return;
    for (const val of Object.values(props)) {
      if (Array.isArray(val)) {
        for (const item of val) walk(item, stmt, insideButtons);
      } else if (val && typeof val === "object" && val.type === "element") {
        walk(val, stmt, insideButtons);
      }
    }
  }

  if (root) walk(root, "root", false);
  return { controls, nodeToControlKey, stmtHashes, textFields, formMeta };
}

// Safe file operations that work both inside $HOME and when HERDR_APP_HOME is
// outside $HOME (e.g. /var/tmp sandboxes).
async function safeReadText(filePath) {
  try {
    return await readTextFile(filePath);
  } catch {
    return null;
  }
}

async function safeReaddir(dirPath) {
  try {
    return await fs.readdir(dirPath);
  } catch {
    try {
      const res = await exec("ls", ["-1", dirPath]);
      if (res.code === 0) {
        return res.stdout
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean);
      }
    } catch {}
    return [];
  }
}

async function safeWriteText(filePath, text) {
  const lastSlash = filePath.lastIndexOf("/");
  if (lastSlash > 0) {
    await fs.mkdir(filePath.slice(0, lastSlash), { recursive: true });
  }
  await fs.writeFile(filePath, text);
}

async function safeUnlink(filePath) {
  try {
    await fs.unlink(filePath);
  } catch {
    try {
      await exec("rm", ["-f", filePath]);
    } catch {}
  }
}

async function safeRename(fromPath, toPath) {
  const lastSlash = toPath.lastIndexOf("/");
  if (lastSlash > 0) {
    await fs.mkdir(toPath.slice(0, lastSlash), { recursive: true });
  }
  try {
    await fs.rename(fromPath, toPath);
  } catch {
    await exec("mv", [fromPath, toPath]);
  }
}

function buildErrorReport(patchName, parsed) {
  const lines = [`Patch "${patchName}" was rejected. Your previous page is unchanged.`, ""];
  const errs = parsed?.meta?.errors ?? [];
  const unresolved = parsed?.meta?.unresolved ?? [];
  if (!parsed?.root) {
    lines.push("- Missing `root` statement (every page must define `root = Stack([...])`).");
  }
  for (const e of errs) {
    const loc = e.line != null ? ` (line ${e.line})` : "";
    lines.push(`- ${e.code ?? "error"}${loc}: ${e.message ?? String(e)}`);
    if (e.component && COMPONENT_SIGNATURES[e.component]) {
      lines.push(`  Signature: ${COMPONENT_SIGNATURES[e.component]}`);
    }
  }
  if (unresolved.length > 0) {
    lines.push(`- Unresolved references: ${unresolved.join(", ")}`);
    lines.push("  Declare referenced names in the patch (parent before child), or remove them from their parent.");
  }
  return lines.join("\n") + "\n";
}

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
  for (const a of agents() ?? []) {
    if (a.address && a.since != null) agentSince.set(a.address, a.since);
  }

  const tabToSpace = new Map();
  for (const s of allSpaces) {
    if (s.machine != null) continue; // local machine only
    for (const t of s.tabs ?? []) {
      tabToSpace.set(t.id, {
        space: s.id,
        space_name: s.name,
        tab_name: t.name,
        tab_named: Boolean(t.named),
      });
    }
  }
  const termToPane = new Map();
  for (const p of allPanes) {
    if (p.terminal && !String(p.terminal).includes("/")) {
      termToPane.set(p.terminal, p);
    }
  }
  const termByAddr = new Map();
  for (const t of allTerms) {
    if (t.address && !String(t.address).includes("/")) {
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

    // Match Herdr's Agents list label resolution (tab name / pane name / cleaned title)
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
      state: t.state,
      status: t.status ?? null,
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

// Fixed, read-only tool map confined to one page's terminal cwd.
function buildPageTools(getPage) {
  return Object.assign(Object.create(null), {
    async git_status() {
      const p = getPage();
      const cwd = p?.cwd;
      if (!cwd) throw new Error("No working directory for this terminal");
      const res = await exec("git", [...GIT_READ, "status", "--porcelain=v2", "--branch"], {
        cwd,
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
  });
}

class InboxCoordinator {
  constructor() {
    this.subscribers = new Set();
    this.waiters = new Set();
    this.version = 0;
    this.ownerCx = null;
    this.watchHandle = null;
    this.pollTimer = null;
    this.syncInFlight = false;
    this.syncQueued = false;

    this.ui = createOpenUI();
    const { library } = createInboxLibrary(this.ui);
    this.library = library;
    this.schema = library.toJSONSchema();
    this.parser = this.ui.createParser(this.schema, "Stack");

    // pageId -> PageState
    this.pages = new Map();
    // pageId -> { runtime, unsubscribe, source, close }
    this.runtimes = new Map();
    // terminal -> created_ms cache
    this.createdMsCache = new Map();
    // pageId -> tabId cache
    this.pageTabs = new Map();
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

  disposeRuntime(pageId) {
    const rt = this.runtimes.get(pageId);
    if (!rt) return;
    this.runtimes.delete(pageId);
    try {
      rt.close();
    } catch {}
  }

  ensurePageRuntime(pageId, source, parsed, isEnded) {
    const hasQueries = (parsed?.queryStatements?.length ?? 0) > 0;
    if (!hasQueries || isEnded || !this.ownerCx) {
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
          // Pause live refresh while the window is hidden
          if (herdrWindow()?.visible === false) return;
          cb();
        });
      },
      clearInterval: (task) => {
        try {
          task?.cancel?.();
        } catch {}
      },
    });
    const { library } = createInboxLibrary(rtUi);
    const tools = buildPageTools(() => this.pages.get(pageId));
    const runtime = rtUi.createRendererRuntime({
      library,
      toolProvider: () => tools,
    });

    let closed = false;
    let queued = false;
    let curSource = source;

    const applyTree = (out) => {
      const tree = out?.tree ?? out;
      const p = this.pages.get(pageId);
      if (!p || !tree) return;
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

  async syncOnce(cx) {
    if (this.syncInFlight) {
      this.syncQueued = true;
      return;
    }
    this.syncInFlight = true;
    try {
      const root = this.pagesRoot();
      try {
        await fs.mkdir(root, { recursive: true });
      } catch {}

      const liveTerms = resolveLiveTerminals();
      const dirs = (await safeReaddir(root)).filter(isSafeName);
      const presentIds = new Set(dirs);

      // Remove deleted folders from memory
      for (const id of [...this.pages.keys()]) {
        if (!presentIds.has(id)) {
          this.disposeRuntime(id);
          this.pages.delete(id);
        }
      }

      for (const pageId of dirs) {
        await this.syncPageFolder(pageId, liveTerms, cx);
      }

      // Space cleanup only after local machine layout is ready
      const localMachine = (machines() ?? []).find((m) => m.name === null);
      if (localMachine?.layout === "ready") {
        await this.cleanupSpacesAndEnded();
      }

      this.notifyAll();
    } finally {
      this.syncInFlight = false;
      if (this.syncQueued) {
        this.syncQueued = false;
        this.requestSync(cx);
      }
    }
  }

  async syncPageFolder(pageId, liveTerms, cx) {
    const dir = `${this.pagesRoot()}/${pageId}`;
    let meta = null;
    const metaRaw = await safeReadText(`${dir}/meta.json`);
    if (metaRaw) {
      try {
        meta = JSON.parse(metaRaw);
      } catch {}
    }

    // Is this folder a current terminal folder (not already renamed aside as <tid>-<started>)?
    const live = liveTerms.get(pageId) ?? null;

    // Terminal ID reuse guard: if a live terminal with this ID started at a
    // different created_ms than meta.started, rename the old folder aside.
    if (live && meta?.started != null) {
      const liveStarted = await this.getCreatedMs(pageId);
      if (liveStarted != null && liveStarted !== meta.started) {
        const archivedId = `${pageId}-${meta.started}`;
        meta.ended = true;
        meta.ended_at = meta.ended_at ?? Date.now();
        await safeWriteText(`${dir}/meta.json`, JSON.stringify(meta, null, 2));
        await safeRename(dir, `${this.pagesRoot()}/${archivedId}`);
        this.pages.delete(pageId);
        return;
      }
    }

    // Initialize or update meta
    let metaDirty = false;
    if (!meta) {
      const started = live ? await this.getCreatedMs(pageId) : null;
      meta = {
        terminal: pageId,
        space: live?.space ?? null,
        space_name: live?.space_name ?? null,
        agent: live?.agentName ?? pageId,
        started,
        ended: !live?.isLiveAgent,
        ended_at: live?.isLiveAgent ? null : Date.now(),
        updated_at: Date.now(),
      };
      metaDirty = true;
    } else {
      if (live) {
        if (meta.started == null) {
          const started = await this.getCreatedMs(pageId);
          if (started != null) {
            meta.started = started;
            metaDirty = true;
          }
        }
        if (live.space && (meta.space !== live.space || meta.space_name !== live.space_name)) {
          meta.space = live.space;
          meta.space_name = live.space_name;
          metaDirty = true;
        }
        if (live.agentName && meta.agent !== live.agentName) {
          meta.agent = live.agentName;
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

    // Load current page.oui
    let currentSource = (await safeReadText(`${dir}/page.oui`)) ?? "";
    let errorText = (await safeReadText(`${dir}/error.txt`)) ?? null;

    // Apply any waiting patches in filename order (even on ended pages, so a
    // final patch landing just after exit still applies).
    const patchDir = `${dir}/patches`;
    const patchFiles = (await safeReaddir(patchDir))
      .filter((f) => f.endsWith(".oui") && isSafeName(f))
      .sort();

    let appliedAny = false;
    for (const fname of patchFiles) {
      const ppath = `${patchDir}/${fname}`;
      let patchText = await safeReadText(ppath);
      if (patchText == null || !patchText.trim()) continue;

      let result = this.tryMergeAndParse(currentSource, patchText);
      if (!result.ok && cx) {
        // Half-written file guard: wait briefly and re-read once before rejecting
        await cx.sleep(150);
        const retryText = await safeReadText(ppath);
        if (retryText != null && retryText !== patchText) {
          patchText = retryText;
          result = this.tryMergeAndParse(currentSource, patchText);
        }
      }

      if (result.ok) {
        currentSource = result.merged;
        await safeWriteText(`${dir}/page.oui`, currentSource);
        await safeUnlink(`${dir}/error.txt`);
        await safeUnlink(ppath);
        errorText = null;
        appliedAny = true;
        meta.updated_at = Date.now();
        metaDirty = true;
      } else {
        errorText = buildErrorReport(fname, result.parsed);
        await safeWriteText(`${dir}/error.txt`, errorText);
        await safeRename(ppath, `${dir}/rejected/${fname}`);
      }
    }

    if (metaDirty) {
      await safeWriteText(`${dir}/meta.json`, JSON.stringify(meta, null, 2));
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

    // Load sent answers from answers.jsonl
    const sentMap = await this.readSentAnswers(`${dir}/answers.jsonl`);

    // Preserve staged answers & form state only for controls whose key still exists and isn't sent
    const validKeys = new Set(analysis.controls.map((c) => c.key));
    const staged = new Map();
    if (existingState?.staged) {
      for (const [k, v] of existingState.staged) {
        if (validKeys.has(k) && !sentMap.has(k)) {
          staged.set(k, v);
        }
      }
    }
    const formValues = new Map();
    if (existingState?.formValues) {
      for (const [k, v] of existingState.formValues) {
        if (validKeys.has(k)) formValues.set(k, v);
      }
    }
    const fieldStates = new Map();
    if (existingState?.fieldStates) {
      for (const [k, v] of existingState.fieldStates) {
        const formKey = k.split("::")[0];
        if (validKeys.has(formKey)) fieldStates.set(k, v);
      }
    }
    // Pre-create InputState / TextareaState here (outside render!) so GPUI
    // never throws "cannot run during render", and preserve state across redraws.
    for (const tf of analysis.textFields ?? []) {
      const stateKey = `${tf.formKey}::${tf.fieldName}`;
      if (!fieldStates.has(stateKey)) {
        const initial =
          formValues.get(tf.formKey)?.get(tf.fieldName) ?? tf.value ?? "";
        const state =
          tf.kind === "textarea"
            ? TextareaState.new({
                placeholder: String(tf.placeholder ?? ""),
                value: String(initial),
                rows: tf.rows ?? 3,
              })
            : InputState.new({
                placeholder: String(tf.placeholder ?? ""),
                value: String(initial),
              });
        state.on("change", () => {
          const curPage = this.pages.get(pageId);
          if (!curPage) return;
          if (!curPage.formValues.has(tf.formKey)) {
            curPage.formValues.set(tf.formKey, new Map());
          }
          curPage.formValues.get(tf.formKey).set(tf.fieldName, state.value());
          this.autoStageForm(pageId, tf.formKey);
        });
        fieldStates.set(stateKey, state);
      }
    }

    // Pre-create the always-visible bottom composer TextareaState (outside render!)
    let composerState = existingState?.composerState ?? null;
    let composerNote = existingState?.composerNote ?? "";
    if (!composerState) {
      composerState = TextareaState.new({
        placeholder: "Add context, follow-up questions, or a note for this agent…",
        value: composerNote,
        rows: 2,
      });
      composerState.set_auto_grow(2, 5);
      composerState.set_soft_wrap(true);
      composerState.on("change", () => {
        const curPage = this.pages.get(pageId);
        if (!curPage) return;
        curPage.composerNote = composerState.value();
        this.notifyAll();
      });
    }

    const liveControls = analysis.controls.filter((c) => !sentMap.has(c.key));
    const isEnded = Boolean(meta.ended);
    const waitingCount = isEnded ? 0 : liveControls.length;

    this.pages.set(pageId, {
      pageId,
      terminal: meta.terminal,
      space: meta.space,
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
      isQueryLoading: existingState?.isQueryLoading ?? false,
      queryErrors: existingState?.queryErrors ?? [],
      analysis,
      sentMap,
      staged,
      formValues,
      fieldStates,
      composerState,
      composerNote,
      composerExpanded: existingState?.composerExpanded ?? false,
      uiState: existingState?.uiState ?? new Map(),
      changedStatements,
      liveControls,
      waitingCount,
      errorText,
      lastSendError: existingState?.lastSendError ?? null,
    });

    this.ensurePageRuntime(pageId, currentSource, parsed, isEnded);
  }

  tryMergeAndParse(currentSource, patchText) {
    try {
      const merged = currentSource
        ? this.ui.mergeStatements(currentSource, patchText)
        : patchText;
      const parsed = this.parser.parse(merged);
      const errs = parsed?.meta?.errors ?? [];
      const unresolved = parsed?.meta?.unresolved ?? [];
      if (parsed?.root && errs.length === 0 && unresolved.length === 0) {
        return { ok: true, merged, parsed };
      }
      return { ok: false, merged, parsed };
    } catch (e) {
      return {
        ok: false,
        parsed: { root: null, meta: { errors: [{ code: "exception", message: String(e) }], unresolved: [] } },
      };
    }
  }

  async readSentAnswers(filePath) {
    const map = new Map();
    const raw = await safeReadText(filePath);
    if (!raw) return map;
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const entry = JSON.parse(trimmed);
        const key = `${entry.statement}#${entry.place}@${entry.hash}`;
        map.set(key, entry);
      } catch {}
    }
    return map;
  }

  async appendAnswers(pageId, entries) {
    const filePath = `${this.pagesRoot()}/${pageId}/answers.jsonl`;
    const existing = (await safeReadText(filePath)) ?? "";
    const lines = entries.map((e) => JSON.stringify(e)).join("\n") + "\n";
    await safeWriteText(filePath, existing + lines);
  }

  async cleanupSpacesAndEnded() {
    const validSpaceIds = new Set(
      (spaces() ?? []).filter((s) => s.machine == null).map((s) => s.id)
    );
    // Remove pages belonging to deleted spaces
    for (const page of [...this.pages.values()]) {
      if (page.space && !validSpaceIds.has(page.space)) {
        await this.dismissPage(page.pageId);
      }
    }
    // Cap ended pages to MAX_ENDED_PER_SPACE per space
    const endedBySpace = new Map();
    for (const page of this.pages.values()) {
      if (!page.ended) continue;
      const key = page.space || "_none";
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
    if (!isSafeName(pageId)) return;
    const dir = `${this.pagesRoot()}/${pageId}`;
    this.disposeRuntime(pageId);
    this.pages.delete(pageId);
    try {
      await fs.rm(dir, { recursive: true, force: true });
    } catch {
      try {
        await exec("rm", ["-rf", dir]);
      } catch {}
    }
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
    let payload = text;
    const idleMs = this.getIdleMs(page);
    if (idleMs != null && idleMs >= LONG_IDLE_MS) {
      payload = `(Note: this session was idle for ${formatDuration(idleMs)} before these answers arrived.)\n${text}`;
    }

    if (cx && typeof cx.write_to_clipboard === "function") {
      // Runs synchronously before any await while `cx` is live.
      cx.write_to_clipboard(payload);
      run("agent.focus", { terminal: page.terminal });
      const waiter = cx;
      await new Promise((resolve) => {
        waiter.spawn(async (taskCx) => {
          await taskCx.sleep(140);
          run("terminal.paste");
          resolve();
        });
      });
      return { ok: true };
    }

    // Fallback if no view cx is available.
    const res = await hc(["send", page.terminal, payload]);
    if (res.code !== 0) {
      return { ok: false, error: res.stderr?.trim() || `hc send exited ${res.code}` };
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
    this.autoStageForm(pageId, formKey);
    this.notifyAll();
  }

  buildFormPayload(page, formKey, buttonLabel, buttonMessage) {
    const meta = page.analysis?.formMeta?.get(formKey);
    const merged = new Map(meta?.defaults ?? []);
    const touched = page.formValues.get(formKey);
    if (touched) {
      for (const [k, v] of touched) merged.set(k, v);
    }
    const header = buttonMessage || buttonLabel || meta?.message || meta?.label || "Form";
    const lines = [header];
    for (const [name, val] of merged) {
      if (val == null) continue;
      if (Array.isArray(val)) {
        if (val.length > 0) lines.push(`${name}: ${val.join(", ")}`);
      } else if (typeof val === "object") {
        const checked = Object.entries(val)
          .filter(([, v]) => Boolean(v))
          .map(([k]) => k);
        if (checked.length > 0) lines.push(`${name}: ${checked.join(", ")}`);
      } else {
        const s = String(val).trim();
        if (s.length > 0) lines.push(`${name}: ${s}`);
      }
    }
    return { label: buttonLabel || meta?.label || header, message: lines.join("\n") };
  }

  autoStageForm(pageId, formKey) {
    const page = this.pages.get(pageId);
    if (!page || page.sentMap.has(formKey)) return;
    const control = page.analysis.controls.find((c) => c.key === formKey);
    if (!control) return;
    const { label, message } = this.buildFormPayload(page, formKey);
    page.staged.set(formKey, { control, label, message });
    page.lastSendError = null;
  }

  getFieldState(page, formKey, fieldName) {
    return page?.fieldStates?.get(`${formKey}::${fieldName}`) ?? null;
  }

  async submitForm(pageId, formKey, buttonLabel, buttonMessage, cx) {
    const page = this.pages.get(pageId);
    if (!page) return;
    const { label, message } = this.buildFormPayload(page, formKey, buttonLabel, buttonMessage);
    await this.handleControlAnswer(pageId, formKey, label, message, cx);
  }

  formatAnswers(items, note = "") {
    const cleanNote = String(note ?? "").trim();
    const hasItems = Array.isArray(items) && items.length > 0;
    if (!hasItems && !cleanNote) return "";
    const parts = ["[herdr-inbox dashboard]"];
    if (hasItems) {
      const body =
        items.length === 1
          ? items[0].message
          : items.map((it, idx) => `${idx + 1}. ${it.message}`).join("\n");
      parts.push(body);
    }
    if (cleanNote) {
      if (hasItems) {
        parts.push("", `Additional context / questions:\n${cleanNote}`);
      } else {
        parts.push(cleanNote);
      }
    }
    return parts.join("\n");
  }

  formatStagedAnswers(pageId) {
    const page = this.pages.get(pageId);
    if (!page) return "";
    return this.formatAnswers([...page.staged.values()], page.composerNote);
  }

  toggleComposerExpanded(pageId) {
    const page = this.pages.get(pageId);
    if (!page || !page.composerState) return;
    page.composerExpanded = !page.composerExpanded;
    if (page.composerExpanded) {
      page.composerState.set_rows(10);
    } else {
      page.composerState.set_auto_grow(2, 5);
    }
    this.notifyAll();
  }

  clearComposerAndStaged(pageId) {
    const page = this.pages.get(pageId);
    if (!page) return;
    page.staged.clear();
    page.composerNote = "";
    try {
      page.composerState?.set_value("");
    } catch {}
    page.lastSendError = null;
    this.notifyAll();
  }

  async handleControlAnswer(pageId, controlKey, label, message) {
    const page = this.pages.get(pageId);
    if (!page) return;
    if (page.sentMap.has(controlKey)) return;

    const control = page.analysis.controls.find((c) => c.key === controlKey);
    if (!control) return;

    // Always stage clicks so the user can combine answers with notes/questions
    // in the bottom composer before clicking Send (or Copy).
    const existing = page.staged.get(controlKey);
    if (existing && existing.message === message) {
      page.staged.delete(controlKey);
    } else {
      page.staged.set(controlKey, { control, label, message });
    }
    page.lastSendError = null;
    this.notifyAll();
  }

  async sendStagedAnswers(pageId, cx) {
    const page = this.pages.get(pageId);
    if (!page) return;
    const items = [...page.staged.values()];
    const note = String(page.composerNote ?? "").trim();
    if (items.length === 0 && !note) return;
    await this.sendBatch(pageId, items, cx, note);
  }

  async sendBatch(pageId, items, cx, note = "") {
    const page = this.pages.get(pageId);
    if (!page) return;
    const combinedText = this.formatAnswers(items, note);
    if (!combinedText) return;

    const res = await this.deliver(page, combinedText, cx);
    const cur = this.pages.get(pageId) ?? page;
    if (!res.ok) {
      cur.lastSendError = res.error;
      this.notifyAll();
      return;
    }

    const now = Date.now();
    if (items.length > 0) {
      const entries = items.map(({ control, message }) => ({
        statement: control.statement,
        place: control.place,
        hash: control.hash,
        message,
        at: now,
      }));
      await this.appendAnswers(pageId, entries);
      const latest = this.pages.get(pageId) ?? cur;
      for (const e of entries) {
        const key = `${e.statement}#${e.place}@${e.hash}`;
        latest.sentMap.set(key, e);
        latest.staged.delete(key);
      }
      latest.liveControls = latest.analysis.controls.filter((c) => !latest.sentMap.has(c.key));
      latest.waitingCount = latest.ended ? 0 : latest.liveControls.length;
    }
    const latest = this.pages.get(pageId) ?? cur;
    latest.composerNote = "";
    try {
      latest.composerState?.set_value("");
    } catch {}
    if (latest.composerExpanded) {
      latest.composerExpanded = false;
      try {
        latest.composerState?.set_auto_grow(2, 5);
      } catch {}
    }
    latest.lastSendError = null;
    this.notifyAll();
  }

  findSplitPane(page) {
    if (!page?.ownPane) return null;
    const allPanes = panes() ?? [];
    const agentPane = allPanes.find((p) => p.pane === page.ownPane);
    if (!agentPane) return null;
    const splitPane = allPanes.find(
      (p) => p.tab === agentPane.tab && p.mod === "herdr-inbox"
    );
    return splitPane ? { pane: splitPane.pane, tab: splitPane.tab } : null;
  }

  findStandaloneTab(page) {
    if (!page) return null;
    const allPanes = panes() ?? [];
    const tabName = `Page: ${page.agent} (${page.terminal})`;
    const modTabIds = new Set(
      allPanes.filter((p) => p.mod === "herdr-inbox").map((p) => p.tab)
    );
    for (const s of spaces() ?? []) {
      if (s.machine != null) continue;
      const existing = s.tabs?.find((t) => t.name === tabName && modTabIds.has(t.id));
      if (existing) {
        const p = allPanes.find((x) => x.tab === existing.id && x.mod === "herdr-inbox");
        return { pane: p?.pane ?? null, tab: existing.id };
      }
    }
    return null;
  }

  // Find an already-open herdr-inbox pane for this page (split beside agent or standalone tab).
  findOpenPagePane(page) {
    return this.findSplitPane(page) ?? this.findStandaloneTab(page);
  }

  // Swap from standalone tab or popout -> attached split beside agent.
  attachBesideAgent(pageId, cx, overlayId = null) {
    const page = this.pages.get(pageId);
    if (!page?.ownPane) return;
    const standalone = this.findStandaloneTab(page);
    if (overlayId) closeOverlay(overlayId);
    this.splitBesideAgent(pageId, cx);
    if (standalone?.tab) {
      run("tab.close", { id: standalone.tab });
    }
  }

  // Swap from attached split or popout -> standalone tab.
  moveToTab(pageId, overlayId = null) {
    const page = this.pages.get(pageId);
    if (!page) return;
    const split = this.findSplitPane(page);
    if (overlayId) closeOverlay(overlayId);
    this.openPageTab(pageId);
    if (split?.pane) {
      run("pane.close", { pane: split.pane });
    }
  }

  // Pop out a page into a draggable floating Herdr window (optionally closing
  // the split pane or standalone tab it came from so there's no duplicate).
  popOutPage(pageId, closeSource = true) {
    const page = this.pages.get(pageId);
    if (!page) return;
    if (closeSource) {
      const split = this.findSplitPane(page);
      const standalone = this.findStandaloneTab(page);
      if (split?.pane) run("pane.close", { pane: split.pane });
      if (standalone?.tab) run("tab.close", { id: standalone.tab });
    }
    openOverlay({
      mod: "herdr-inbox",
      kind: "window",
      key: `herdr-inbox-popout-${pageId}`,
      width: 680,
      height: 620,
      props: { mode: "page", page: pageId, popout: true },
    });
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
    const tabName = `Page: ${page.agent} (${page.terminal})`;
    const targetSpace = page.space || (spaces() ?? []).find((s) => s.active)?.id || null;
    if (!targetSpace) return;

    const sp = (spaces() ?? []).find((s) => s.id === targetSpace);
    const modTabIds = new Set(
      (panes() ?? []).filter((p) => p.mod === "herdr-inbox").map((p) => p.tab)
    );
    const existing = sp?.tabs?.find((t) => t.name === tabName && modTabIds.has(t.id)) ?? null;
    if (existing) {
      run("tab.select", { id: existing.id });
      return;
    }
    run("tab.new", {
      space: targetSpace,
      name: tabName,
      mod: "herdr-inbox",
      props: { mode: "page", page: pageId },
    });
  }

  focusAgent(pageId) {
    const page = this.pages.get(pageId);
    if (!page || page.ended || !page.isLiveAgent) return;
    run("agent.focus", { terminal: page.terminal });
  }

  // Split this page beside its agent's terminal pane and focus it (or focus existing split).
  splitBesideAgent(pageId, cx) {
    const page = this.pages.get(pageId);
    if (!page?.ownPane) return;
    const allPanes = panes() ?? [];
    const agentPane = allPanes.find((p) => p.pane === page.ownPane);
    if (agentPane) {
      const existingSplit = allPanes.find(
        (p) => p.tab === agentPane.tab && p.mod === "herdr-inbox"
      );
      if (existingSplit) {
        run("tab.select", { id: agentPane.tab });
        run("pane.focus", { pane: existingSplit.pane });
        return;
      }
      run("tab.select", { id: agentPane.tab });
    }
    const before = new Set(allPanes.map((p) => p.pane));
    run("pane.split", {
      pane: page.ownPane,
      direction: "right",
      mod: "herdr-inbox",
      props: { mode: "page", page: pageId, split: true },
    });
    if (cx) {
      cx.spawn(async (taskCx) => {
        await taskCx.sleep(200);
        const created = (panes() ?? []).find(
          (p) => !before.has(p.pane) && p.mod === "herdr-inbox"
        );
        if (created) {
          run("pane.focus", { pane: created.pane });
        }
      });
    }
  }

  isSplitBesideAgent(page) {
    if (!page?.ownPane) return false;
    const all = panes() ?? [];
    const agentPane = all.find((p) => p.pane === page.ownPane);
    if (!agentPane) return false;
    return all.some((p) => p.tab === agentPane.tab && p.mod === "herdr-inbox");
  }

  // Return pages grouped by space, ordered: waiting (stopped before working) first.
  getGroupedPages(filterSpaceId = null) {
    const spaceOrder = new Map();
    const spaceNames = new Map();
    for (const s of spaces() ?? []) {
      if (s.machine != null) continue;
      spaceOrder.set(s.id, s.index);
      spaceNames.set(s.id, s.name);
    }

    const groups = new Map();
    for (const page of this.pages.values()) {
      if (!page.source && !page.errorText) continue;
      if (filterSpaceId && page.space !== filterSpaceId) continue;
      const sid = page.space || "_unassigned";
      const sname = (page.space && spaceNames.get(page.space)) || page.space_name || "Other";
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
}

export const coordinator = new InboxCoordinator();
