import { extractButtonAction } from "./openui-herdr-js/actions.js";

export { extractButtonAction };

// Pure-JS shared store core for openui-dashboard (zero Herdr or Node imports).
// Used by the Herdr mod (coordinator.js), the standalone server
// (bin/openui-dashboard-serve.mjs), and the standalone browser UI (/core.js).

export function isSafeName(name) {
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

export function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function formatDuration(ms, { subMinute = "s" } = {}) {
  if (ms == null || ms < 0) return "";
  const s = Math.floor(ms / 1000);
  if (s < 60) return subMinute === "<1m" ? "<1m" : `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

// Extract top-level `name = ...` statement source slices from merged page.oui
// so we can hash each statement's source for control versioning.
export function splitStatementSources(source) {
  const map = new Map();
  if (!source) return map;
  let curName = null;
  let curLines = [];
  const flush = () => {
    if (curName) map.set(curName, curLines.join("\n").trim());
  };
  for (const line of source.split("\n")) {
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

export function isOpenUrlAction(node) {
  return extractButtonAction(node).kind === "open_url";
}

export function isOpenUrlButton(node) {
  return (
    (node?.typeName === "Button" || node?.typeName === "IconButton") &&
    isOpenUrlAction(node)
  );
}

export function parseDashboardLink(rawUrl) {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith("dashboard://")) return null;
  const target = trimmed.slice("dashboard://".length).replace(/^\/+|\/+$/g, "");
  return target || null;
}

export function parsePageId(pageId) {
  const s = String(pageId ?? "");
  const slash = s.indexOf("/");
  const machine = slash === -1 ? null : s.slice(0, slash);
  const dirName = slash === -1 ? s : s.slice(slash + 1);
  // Sub-dashboards live at `<tid>--<subname>` and inherit their parent
  // terminal's liveness, space, and Send target.
  const sep = dirName.indexOf("--");
  const hasSub = sep > 0 && sep + 2 < dirName.length;
  const baseTerminal = hasSub ? dirName.slice(0, sep) : dirName;
  const subName = hasSub ? dirName.slice(sep + 2) : null;
  const terminalAddr = machine ? `${machine}/${baseTerminal}` : baseTerminal;
  return { machine, dirName, baseTerminal, subName, terminalAddr };
}

export function parentPageId(pageId) {
  const { subName, terminalAddr } = parsePageId(pageId);
  return subName ? terminalAddr : null;
}

const ACTION_BLOCK_TYPES = new Set([
  "ListItem",
  "OverviewCardBlock",
  "SnippetCardBlock",
  "ContextCardBlock",
  "CompositeCardBlock",
  "VisualCardBlock",
]);

function transitiveStmtHash(rootStmt, stmtSources, fallback) {
  const startSrc = stmtSources.get(rootStmt);
  if (!startSrc) return fallback;
  const seen = new Set();
  const parts = [];
  const queue = [rootStmt];
  while (queue.length > 0) {
    const name = queue.shift();
    if (seen.has(name)) continue;
    seen.add(name);
    const src = stmtSources.get(name);
    if (!src) continue;
    // Skip Query statements so live query definitions don't destabilize control keys.
    if (/^\s*[A-Za-z_][A-Za-z0-9_]*\s*=\s*Query\s*\(/.test(src)) continue;
    parts.push(src);
    // Strip quoted string literals before scanning for referenced statement names
    // so prose words inside strings never pull unrelated statements into the hash.
    const rhs = src.slice(src.indexOf("=") + 1).replace(/"(?:\\.|[^"\\])*"/g, '""');
    const refs = rhs.match(/\b[A-Za-z_][A-Za-z0-9_]*\b/g) ?? [];
    for (const ref of refs) {
      if (!seen.has(ref) && stmtSources.has(ref)) queue.push(ref);
    }
  }
  return fnv1a(parts.join("\n"));
}

const FORM_FIELD_TYPES = new Set([
  "Input", "TextArea", "Select", "Chips", "OptionCards", "CheckBoxGroup",
  "SwitchGroup", "Slider", "DatePicker",
]);

// Whether a Form holds a field besides its RadioGroup questions.
function hasFormField(node) {
  if (!node || typeof node !== "object") return false;
  if (FORM_FIELD_TYPES.has(node.typeName)) return true;
  for (const val of Object.values(node.props ?? {})) {
    if (Array.isArray(val) ? val.some(hasFormField) : val?.type === "element" && hasFormField(val)) return true;
  }
  return false;
}

// Walk the parsed AST to assign deterministic control keys (`stmt#place@hash`)
// and collect Form metadata + default field values.
export function analyzeControls(root, sourceText, { annotate = false } = {}) {
  const stmtSources = splitStatementSources(sourceText);
  const stmtHashes = new Map();
  for (const [name, src] of stmtSources) stmtHashes.set(name, fnv1a(src));
  const controlHashes = new Map();

  const controls = [];
  const nodeToControlKey = new WeakMap();
  const formMeta = new Map(); // formKey -> { label, message, formName, defaults: Map, textFields: Set }
  // A RadioGroup is one question wherever it sits (alone, in a Form, in an
  // Accordion): its own control, chip and details. questionKey -> { name,
  // question, options: Map(value -> label) }.
  const choiceMeta = new Map();
  const standaloneTextFields = new Map(); // "stmt:<id>" -> Set<fieldName>
  const perStmtCount = new Map();

  function nextKey(stmtId) {
    const stmt = stmtId || "root";
    const place = perStmtCount.get(stmt) ?? 0;
    perStmtCount.set(stmt, place + 1);
    let hash = controlHashes.get(stmt);
    if (!hash) {
      const baseHash = stmtHashes.get(stmt) ?? fnv1a(sourceText || "");
      hash = transitiveStmtHash(stmt, stmtSources, baseHash);
      controlHashes.set(stmt, hash);
    }
    return { key: `${stmt}#${place}@${hash}`, statement: stmt, place, hash };
  }

  function collectDefaults(node, defaults) {
    if (!node || typeof node !== "object") return;
    const p = node.props ?? {};
    if (node.typeName === "RadioGroup") return; // its own question, not a form field
    if (node.typeName === "Input" || node.typeName === "TextArea") {
      const fieldName = String(p.name ?? "");
      if (fieldName && p.value != null && String(p.value).trim()) {
        defaults.set(fieldName, String(p.value));
      }
      return;
    }
    if (
      node.typeName === "OptionCards" ||
      node.typeName === "Chips" ||
      node.typeName === "Select"
    ) {
      const fieldName = String(p.name ?? "");
      const defVal = p.defaultValue ?? p.value;
      if (fieldName && defVal != null && defVal !== "") {
        defaults.set(fieldName, defVal);
      }
      return;
    }
    if (node.typeName === "Slider") {
      const fieldName = String(p.name ?? "");
      const defVal = p.value ?? p.defaultValue;
      if (fieldName && defVal != null) {
        if (Array.isArray(defVal) && defVal.length > 0) {
          defaults.set(fieldName, defVal);
        } else if (typeof defVal === "number" && Number.isFinite(defVal)) {
          defaults.set(fieldName, defVal);
        }
      }
      return;
    }
    if (node.typeName === "DatePicker") {
      const fieldName = String(p.name ?? "");
      if (fieldName && p.value != null) {
        if (typeof p.value === "string" && p.value.trim()) {
          defaults.set(fieldName, p.value.trim());
        } else if (typeof p.value === "object") {
          const formatted = [p.value.from, p.value.to].filter(Boolean).join(" to ");
          if (formatted) defaults.set(fieldName, formatted);
        }
      }
      return;
    }
    if (node.typeName === "CheckBoxGroup" || node.typeName === "SwitchGroup") {
      const fieldName = String(p.name ?? "");
      if (fieldName) {
        const obj = {};
        let any = false;
        const explicitVal = p.value && typeof p.value === "object" && !Array.isArray(p.value) ? p.value : null;
        if (explicitVal) {
          for (const [k, v] of Object.entries(explicitVal)) {
            if (v) {
              obj[k] = true;
              any = true;
            }
          }
        }
        if (Array.isArray(p.items)) {
          for (const it of p.items) {
            const ip = it?.props ?? {};
            const k = String(ip.name ?? ip.label ?? "");
            if (!k) continue;
            if (explicitVal && k in explicitVal) continue;
            if (ip.defaultChecked) {
              obj[k] = true;
              any = true;
            }
          }
        }
        if (any) defaults.set(fieldName, obj);
      }
      return;
    }
    for (const val of Object.values(p)) {
      if (Array.isArray(val)) {
        for (const item of val) collectDefaults(item, defaults);
      } else if (val && typeof val === "object" && val.type === "element") {
        collectDefaults(val, defaults);
      }
    }
  }

  function collectTextFields(node, out) {
    if (!node || typeof node !== "object") return;
    const p = node.props ?? {};
    if (node.typeName === "Input" || node.typeName === "TextArea") {
      const fieldName = String(p.name ?? "");
      if (fieldName) out.add(fieldName);
      return;
    }
    for (const val of Object.values(p)) {
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item?.typeName !== "Form") collectTextFields(item, out);
        }
      } else if (val && typeof val === "object" && val.type === "element" && val.typeName !== "Form") {
        collectTextFields(val, out);
      }
    }
  }

  function walk(node, enclosingStmt, insideButtons, question = "", insideForm = false) {
    if (!node || typeof node !== "object") return;
    const stmt = node.statementId || enclosingStmt;

    if (!insideForm && (node.typeName === "Input" || node.typeName === "TextArea")) {
      const fieldName = String(node.props?.name ?? "");
      if (fieldName && stmt) {
        const scope = `stmt:${stmt}`;
        if (!standaloneTextFields.has(scope)) standaloneTextFields.set(scope, new Set());
        standaloneTextFields.get(scope).add(fieldName);
      }
      return;
    }

    if (node.typeName === "RadioGroup") {
      const ctrl = { ...nextKey(stmt), kind: "choice", question: question || String(node.props?.name ?? "") };
      controls.push(ctrl);
      nodeToControlKey.set(node, ctrl.key);
      if (annotate) node._ctrlKey = ctrl.key;
      const options = new Map();
      for (const it of Array.isArray(node.props?.items) ? node.props.items : []) {
        const ip = it?.props ?? {};
        if (ip.value != null) options.set(String(ip.value), String(ip.label ?? ip.value));
      }
      const name = String(node.props?.name ?? "");
      choiceMeta.set(ctrl.key, { name, question: question || name, options });
      return;
    }

    // Buttons in a Card answer the card's heading.
    if (node.typeName === "Card") {
      const kids = Array.isArray(node.props?.children) ? node.props.children : [];
      const header = kids.find((k) => k?.typeName === "CardHeader");
      const title = String(header?.props?.title ?? "").trim();
      for (const k of kids) walk(k, stmt, insideButtons, title || question, insideForm);
      return;
    }

    if (node.typeName === "FormControl") {
      walk(node.props?.input, stmt, insideButtons, String(node.props?.label ?? ""), insideForm);
      return;
    }

    if (node.typeName === "Buttons") {
      const btns = Array.isArray(node.props?.buttons) ? node.props.buttons : [];
      const interactive = btns.filter((b) => b && !isOpenUrlButton(b));
      if (interactive.length > 0) {
        const ctrl = { ...nextKey(stmt), kind: "buttons", question };
        controls.push(ctrl);
        nodeToControlKey.set(node, ctrl.key);
        if (annotate) node._ctrlKey = ctrl.key;
        for (const b of interactive) {
          nodeToControlKey.set(b, ctrl.key);
          if (annotate) b._ctrlKey = ctrl.key;
        }
      }
      return;
    }

    if ((node.typeName === "Button" || node.typeName === "IconButton") && !insideButtons) {
      if (!isOpenUrlButton(node)) {
        const ctrl = { ...nextKey(stmt), kind: "button", question };
        controls.push(ctrl);
        nodeToControlKey.set(node, ctrl.key);
        if (annotate) node._ctrlKey = ctrl.key;
      }
      return;
    }

    if (node.typeName === "EditableTable") {
      const ctrl = { ...nextKey(stmt), kind: "editable_table" };
      controls.push(ctrl);
      nodeToControlKey.set(node, ctrl.key);
      if (annotate) node._ctrlKey = ctrl.key;
      return;
    }

    if (node.typeName === "Form") {
      // The form's questions are controls of their own; the form itself is one
      // only when it has other fields (a name, a date) to send together.
      const fields = Array.isArray(node.props?.fields) ? node.props.fields : [];
      for (const f of fields) walk(f, stmt, insideButtons, "", true);
      const defaults = new Map();
      if (!hasFormField(node)) return;
      const ctrl = { ...nextKey(stmt), kind: "form" };
      controls.push(ctrl);
      nodeToControlKey.set(node, ctrl.key);
      if (annotate) node._ctrlKey = ctrl.key;
      collectDefaults(node, defaults);
      const textFields = new Set();
      collectTextFields(node, textFields);
      const firstBtn = Array.isArray(node.props?.buttons?.props?.buttons)
        ? node.props.buttons.props.buttons[0]
        : null;
      const btnAct = firstBtn ? extractButtonAction(firstBtn) : null;
      const explicitName = String(node.props?.name ?? "").trim();
      const formName = explicitName || stmt;
      formMeta.set(ctrl.key, {
        label: btnAct?.message || btnAct?.label || formName,
        message: btnAct?.message || btnAct?.label || formName,
        formName: explicitName,
        defaults,
        textFields,
      });
      return;
    }

    if (ACTION_BLOCK_TYPES.has(node.typeName)) {
      const act = node.props?.action;
      if (act && typeof act === "object" && !isOpenUrlAction(node)) {
        const ctrl = { ...nextKey(stmt), kind: "action", question };
        controls.push(ctrl);
        nodeToControlKey.set(node, ctrl.key);
        if (annotate) node._ctrlKey = ctrl.key;
      }
    }

    const props = node.props;
    if (!props || typeof props !== "object") return;
    if (node.typeName === "CompositeCardItem" && props.footer?.button) {
      walk(props.footer.button, stmt, insideButtons, "", insideForm);
    }
    for (const val of Object.values(props)) {
      if (Array.isArray(val)) {
        for (const item of val) walk(item, stmt, insideButtons, question, insideForm);
      } else if (val && typeof val === "object" && val.type === "element") {
        walk(val, stmt, insideButtons, question, insideForm);
      }
    }
  }

  if (root) walk(root, "root", false, "", false);
  return { controls, nodeToControlKey, stmtHashes, formMeta, choiceMeta, standaloneTextFields };
}

export function serializeFormMeta(formMeta) {
  const out = {};
  if (!formMeta) return out;
  for (const [k, v] of formMeta) {
    out[k] = {
      label: v.label,
      message: v.message,
      defaults: Object.fromEntries(v.defaults ?? []),
    };
  }
  return out;
}

export function buildErrorReport(patchName, parsed, componentSignatures = {}) {
  const lines = [`Patch "${patchName}" was rejected. Your previous page is unchanged.`, ""];
  const errs = parsed?.meta?.errors ?? [];
  const unresolved = parsed?.meta?.unresolved ?? [];
  if (!parsed?.root) {
    lines.push("- Missing `root` statement (every page must define `root = Stack([...])`).");
  }
  for (const e of errs) {
    const loc = e.line != null ? ` (line ${e.line})` : "";
    lines.push(`- ${e.code ?? "error"}${loc}: ${e.message ?? String(e)}`);
    if (e.component && componentSignatures[e.component]) {
      lines.push(`  Signature: ${componentSignatures[e.component]}`);
    }
  }
  if (unresolved.length > 0) {
    lines.push(`- Unresolved references: ${unresolved.join(", ")}`);
    lines.push(
      "  Declare referenced names in the patch (parent before child), or remove them from their parent."
    );
  }
  if (parsed?.meta?.incomplete) {
    lines.push("- Incomplete or truncated OpenUI statement (unclosed string, bracket, or parenthesis).");
  }
  return lines.join("\n") + "\n";
}

export function tryMergeAndParse(ui, parser, currentSource, patchText) {
  try {
    const merged = currentSource
      ? ui.mergeStatements(currentSource, patchText)
      : patchText;
    const parsed = parser.parse(merged);
    const errs = parsed?.meta?.errors ?? [];
    const unresolved = parsed?.meta?.unresolved ?? [];
    const partial = Boolean(parsed?.meta?.incomplete);
    if (parsed?.root && errs.length === 0 && unresolved.length === 0 && !partial) {
      return { ok: true, merged, parsed };
    }
    return { ok: false, merged, parsed };
  } catch (e) {
    return {
      ok: false,
      parsed: {
        root: null,
        meta: {
          errors: [{ code: "exception", message: String(e) }],
          unresolved: [],
        },
      },
    };
  }
}

export function parseAnswersJsonl(raw) {
  const map = new Map();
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

export function buildFormPayload(meta, touchedMap, buttonLabel, buttonMessage) {
  const defaults =
    meta?.defaults instanceof Map
      ? meta.defaults
      : new Map(Object.entries(meta?.defaults ?? {}));
  const merged = new Map(defaults);
  if (touchedMap) {
    const entries =
      touchedMap instanceof Map ? touchedMap.entries() : Object.entries(touchedMap);
    for (const [k, v] of entries) merged.set(k, v);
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

export function formatAnswers(items, note = "", pageDir = "") {
  const cleanNote = String(note ?? "").trim();
  const hasItems = Array.isArray(items) && items.length > 0;
  if (!hasItems && !cleanNote) return "";
  const header = pageDir
    ? `[openui-dashboard: ${pageDir}]`
    : "[openui-dashboard]";
  const parts = [header];
  if (hasItems) {
    // Bullets, not numbers: questions on a page aren't numbered, and a subset
    // may be answered, so "2." would point at nothing.
    const bulleted = items.length > 1;
    const indent = bulleted ? "  " : "";
    for (const it of items) {
      const [first, ...rest] = String(it.message ?? "").split("\n");
      parts.push(bulleted ? `- ${first}` : first, ...rest.map((l) => indent + l));
      const details = String(it.details ?? "").trim();
      if (details) {
        const lines = details.split("\n");
        parts.push(`${indent}Details: ${lines[0]}`, ...lines.slice(1).map((l) => indent + l));
      }
    }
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

// Shared patch-application loop with injected file I/O.
export async function applyPatches(
  dir,
  currentSource,
  errorText,
  patchFiles,
  io,
  { ui, parser, componentSignatures, sleep }
) {
  let source = currentSource;
  let err = errorText;
  let appliedAny = false;
  let rejectedAny = false;

  for (const fname of patchFiles) {
    const ppath = `${dir}/patches/${fname}`;
    let patchText = await io.readText(ppath);
    if (patchText == null || !patchText.trim()) continue;

    let result = tryMergeAndParse(ui, parser, source, patchText);
    if (!result.ok && sleep) {
      await sleep(150);
      const retryText = await io.readText(ppath);
      if (retryText == null) {
        // Patch was already consumed or removed by another client.
        continue;
      }
      if (retryText !== patchText) {
        patchText = retryText;
        result = tryMergeAndParse(ui, parser, source, patchText);
      }
    }

    if (result.ok) {
      source = result.merged;
      await io.writeText(`${dir}/page.oui`, source);
      await io.unlink(`${dir}/error.txt`);
      await io.unlink(ppath);
      err = null;
      appliedAny = true;
    } else {
      try {
        await io.rename(ppath, `${dir}/rejected/${fname}`);
      } catch {
        // If another client already consumed the patch, don't write a bogus error.
        if ((await io.readText(ppath)) == null) continue;
      }
      err = buildErrorReport(fname, result.parsed, componentSignatures);
      await io.writeText(`${dir}/error.txt`, err);
      rejectedAny = true;
    }
  }

  return { source, errorText: err, appliedAny, rejectedAny };
}
