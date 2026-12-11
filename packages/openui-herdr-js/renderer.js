import { div } from "gpui-kit";
import { theme } from "herdr";
import { COMPACT_TYPE, RADIUS, TYPE } from "./ui-tokens.js";
import { setRenderHooks } from "./render-shared.js";
import { renderLayoutNode } from "./render-layout.js";
import { renderContentNode } from "./render-content.js";
import { renderCardNode } from "./render-cards.js";
import { renderChartNode } from "./render-charts.js";
import { renderFormNode } from "./render-forms.js";

const RENDERERS = [
  renderLayoutNode,
  renderContentNode,
  renderCardNode,
  renderChartNode,
  renderFormNode,
];

export function renderOpenUI(page, opts = {}) {
  const { interactive = true, compact = false, idPrefix = "page", callbacks = {} } = opts;
  const getUiState = (k, fb) => (callbacks.getUiState ? callbacks.getUiState(k, fb) : fb);
  const setUiState = (k, v) => callbacks.setUiState?.(k, v);
  const getFormField = (fk, fn, fb) =>
    callbacks.getFormField ? callbacks.getFormField(fk, fn, fb) : fb;
  const setFormField = (fk, fn, v) => callbacks.setFormField?.(fk, fn, v);
  const onFormSubmit = (fk, lbl, msg) => callbacks.onFormSubmit?.(fk, lbl, msg);
  const onAction = (ck, lbl, msg) => callbacks.onAction?.(ck, lbl, msg);
  const getTextState = opts.getTextState ?? callbacks.getTextState ?? null;
  const isTextFocused = opts.isTextFocused ?? callbacks.isTextFocused ?? (() => false);
  const getFocusHandle = opts.getFocusHandle ?? null;
  const pushOverlay = opts.pushOverlay ?? null;
  let focusScopeCollector = null;

  function registerFocusTarget(target) {
    if (focusScopeCollector && target) focusScopeCollector.push(target);
  }

  // A keyboard-reachable control: a Tab stop that tracks a focus handle (keys
  // travel the focus path, so without one on_key_down never fires) and takes
  // focus on mouse down. The press stops there so a clickable card or the page
  // behind it doesn't also react; `propagate` lets it through to a parent that
  // owns the gesture (the slider track starts its drag from the thumb's press).
  // Don't add another stop_propagation mouse-down on the same element: it can
  // run first and swallow the focus.
  function focusable(el, id, opts = false) {
    if (focusScopeCollector && id) {
      focusScopeCollector.push({
        id,
        isFocused: () => Boolean(getFocusHandle?.(id)?.is_focused()),
        focus: () => getFocusHandle?.(id)?.focus(),
      });
    }
    const propagate = typeof opts === "boolean" ? opts : Boolean(opts?.propagate);
    const onMouseDown = typeof opts === "object" && opts ? opts.onMouseDown ?? null : null;
    const handle = interactive ? getFocusHandle?.(id) : null;
    if (!handle) {
      el = el.tab_index(0);
      return onMouseDown ? el.on_mouse_down("left", (e, cx) => onMouseDown(e, cx)) : el;
    }
    return el
      .tab_index(0)
      .track_focus(handle)
      .on_mouse_down("left", (e, cx) => {
        onMouseDown?.(e, cx);
        handle.focus();
        if (!propagate) cx.stop_propagation();
      });
  }

  const t = theme();
  const canvasBg = t.canvas || t.background;
  const inputBorder = t.input || t.border;
  const popoverBg = t.popover || t.surface;

  const root = page?.evaluatedRoot ?? page?.parsed?.root;
  if (!root) {
    return div()
      .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
      .text_color(t.muted)
      .child("No content yet.");
  }

  const controlsDisabled = !interactive;
  const nowMs = Date.now();
  let seq = 0;
  let activeStmtId = null;

  function isHighlighted(node) {
    if (!interactive || !node?.statementId) return false;
    const exp = page.changedStatements?.get(node.statementId);
    return exp != null && exp > nowMs;
  }

  function wrapHighlight(el, node) {
    if (!isHighlighted(node)) return el;
    return div()
      .w_full()
      .rounded(RADIUS.lg)
      .border_1()
      .border_color(t.accent)
      .bg(t.accent + "14")
      .p(2)
      .child(el);
  }

  const ctx = {
    t,
    canvasBg,
    inputBorder,
    popoverBg,
    page,
    interactive,
    compact,
    controlsDisabled,
    idPrefix,
    nextId: () => `${idPrefix}-${seq++}`,
    renderNode,
    getUiState,
    setUiState,
    getFormField,
    setFormField,
    onFormSubmit,
    onAction,
    getTextState,
    isTextFocused,
    getFocusHandle: (id) => (interactive ? getFocusHandle?.(id) ?? null : null),
    pushOverlay,
    withFocusCollector(fn) {
      const prev = focusScopeCollector;
      const targets = [];
      focusScopeCollector = targets;
      try {
        return { result: fn(), focusTargets: targets };
      } finally {
        focusScopeCollector = prev;
      }
    },
    registerFocusTarget,
    focusable,
    getActiveStmtId: () => activeStmtId,
  };

  function renderNode(node, activeFormKey = null) {
    if (!node || typeof node !== "object") return null;
    const prevStmtId = activeStmtId;
    if (node.statementId) activeStmtId = node.statementId;
    try {
      const keyId = ctx.nextId();

      let rendered = null;
      for (const fn of RENDERERS) {
        rendered = fn(node, keyId, activeFormKey, ctx);
        if (rendered != null) break;
      }

      if (rendered == null) {
        rendered = div()
          .px(8)
          .py(4)
          .rounded(RADIUS.sm)
          .bg(t.raised)
          .border_1()
          .border_color(t.border)
          .text_size(TYPE.xs)
          .text_color(t.muted)
          .child(`[${node.typeName ?? "Unknown"}]`);
      }

      return wrapHighlight(rendered, node);
    } finally {
      activeStmtId = prevStmtId;
    }
  }

  setRenderHooks({
    idPrefix,
    resolveImageSrc: opts.resolveImageSrc ?? callbacks.resolveImageSrc ?? null,
    resolveMermaid: opts.resolveMermaid ?? callbacks.resolveMermaid ?? null,
    onImageClick: interactive ? (opts.onImageClick ?? callbacks.onImageClick ?? null) : null,
    onOpenUrl: interactive ? (opts.onOpenUrl ?? callbacks.onOpenUrl ?? null) : null,
  });
  let out;
  try {
    out = renderNode(root, null);
  } finally {
    setRenderHooks(null);
  }
  const qErrors = Array.isArray(page.queryErrors) ? page.queryErrors : [];
  if (interactive && qErrors.length > 0) {
    return div()
      .w_full()
      .flex()
      .flex_col()
      .gap(8)
      .child(out)
      .child(
        div()
          .px(10)
          .py(6)
          .rounded(RADIUS.md)
          .bg(t.raised)
          .border_1()
          .border_color(t.working)
          .text_size(TYPE.xs)
          .text_color(t.working)
          .child(`Live query error: ${qErrors.map((e) => e.message ?? String(e)).join("; ")}`)
      );
  }
  return out;
}
