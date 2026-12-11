import { div, image, svg } from "gpui-kit";
import { TextView } from "gpui-base";
import { exec } from "herdr";
import { COMPACT_TYPE, RADIUS, TYPE } from "./ui-tokens.js";

export const GAP_PX = {
  none: 0,
  xs: 6,
  s: 8,
  m: 12,
  l: 16,
  xl: 22,
  "2xl": 32,
};

export function resolveGap(gapProp, fallback = 12) {
  if (typeof gapProp === "number" && Number.isFinite(gapProp)) return Math.max(0, gapProp);
  if (typeof gapProp === "string") {
    if (GAP_PX[gapProp] != null) return GAP_PX[gapProp];
    const parsed = parseFloat(gapProp);
    if (Number.isFinite(parsed)) return Math.max(0, parsed);
  }
  return fallback;
}

export function applyFlexProps(el, props, defaultDir = "column", defaultGap = "m") {
  const dir = props?.direction === "row" ? "row" : defaultDir;
  el = el.flex()[dir === "row" ? "flex_row" : "flex_col"]();
  const gap = GAP_PX[props?.gap ?? defaultGap] ?? 12;
  el = el.gap(gap);

  if (props?.wrap) el = el.flex_wrap();

  switch (props?.align) {
    case "start": el = el.items_start(); break;
    case "center": el = el.items_center(); break;
    case "end": el = el.items_end(); break;
    case "stretch": el = el.items_stretch(); break;
    case "baseline": el = el.items_baseline(); break;
    default: break;
  }

  const justify = props?.wrap && props?.justify === "between" ? "start" : props?.justify;
  switch (justify) {
    case "start": el = el.justify_start(); break;
    case "center": el = el.justify_center(); break;
    case "end": el = el.justify_end(); break;
    case "between": el = el.justify_between(); break;
    case "around": el = el.justify_around(); break;
    case "evenly": el = el.justify_evenly(); break;
    default: break;
  }
  return el;
}

export function isSafeHttpUrl(url) {
  return typeof url === "string" && /^https?:\/\//i.test(url.trim());
}

export function isSafeImageSrc(src) {
  if (typeof src !== "string") return false;
  const s = src.trim();
  if (!s) return false;
  if (/^https?:\/\//i.test(s) || s.startsWith("/") || s.startsWith("file://")) return true;
  // Relative asset path under Herdr appHome() (e.g. "data/image-cache/abc.png")
  if (!s.includes("..") && !s.includes(":") && /^[A-Za-z0-9._/-]+$/.test(s)) return true;
  return false;
}

// The page-specific hooks of the render in progress: renderOpenUI sets them around one render
// and clears them after. Read them while rendering, never inside an event handler: by click time
// they belong to another page's render, or to none.
let renderHooks = {};
let imageSeq = 0;
export function setRenderHooks(hooks) {
  renderHooks = hooks ?? {};
  imageSeq = 0;
}

export function getRenderHooks() {
  return renderHooks;
}

/** A click handler that opens an @OpenUrl target for this render's page, or null when the
 *  target can't be opened (the button shows disabled). */
export function urlOpener(url) {
  if (typeof url !== "string") return null;
  const u = url.trim();
  const handler = renderHooks.onOpenUrl;
  if (handler) {
    return /^https?:\/\//i.test(u) || u.startsWith("/") || u.startsWith("file://") || u.startsWith("dashboard://")
      ? (cx) => handler(u, cx)
      : null;
  }
  if (!isSafeHttpUrl(u)) return null;
  return () => {
    exec("xdg-open", [u]).catch(() => {
      exec("open", [u]).catch(() => {});
    });
  };
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function selectableText(id, text, interactive, color = null, opts = null) {
  const str = String(text ?? "");
  if (!interactive || !str) return str;
  try {
    let el = TextView.markdown(id, str).selectable(true);
    if (color) el = el.text_color(color);
    if (opts?.bold) el = el.font_semibold();
    return el;
  } catch {
    return str;
  }
}

export function selectablePlain(id, text, interactive, color = null, opts = null) {
  const str = String(text ?? "");
  // TextView ignores parent font weights and HTML <strong> in this GPUI build,
  // so bold labels/values render as native GPUI text to keep their weight.
  if (!interactive || !str || opts?.bold) return str;
  try {
    let el = TextView.html(id, `<span>${escapeHtml(str)}</span>`).selectable(true);
    if (color) el = el.text_color(color);
    // A text view sizes to its whole line; as a flex child it would never
    // shrink, so long text overran the next table column instead of wrapping.
    return div().min_w(0).max_w_full().child(el);
  } catch {
    return str;
  }
}

export { extractButtonAction } from "./actions.js";

export function variantColor(variant, t) {
  switch (variant) {
    case "danger":
    case "error":
      return t.blocked;
    case "warning":
      return t.working;
    case "success":
      return t.ansi2 || t.done;
    case "info":
      return t.accent;
    default:
      return t.muted;
  }
}

// Series colors follow the user's herdr theme: its accent and terminal colors
// (ansi*), so a theme change recolors every chart. The second six use the
// theme's bright colors; where a theme's bright color is barely different from
// its normal one (many light themes), a tint of the normal color toward the
// background stands in, so 13 series stay distinct before cycling.
const CHART_ANSI = [2, 3, 1, 5, 6, 4];

function rgbOf(hex) {
  const m = /^#?([0-9a-f]{6})/i.exec(String(hex ?? ""));
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixHex(a, b, w) {
  const x = rgbOf(a), y = rgbOf(b);
  if (!x || !y) return a;
  return "#" + x.map((v, i) => Math.round(v * (1 - w) + y[i] * w).toString(16).padStart(2, "0")).join("");
}

function near(a, b) {
  const x = rgbOf(a), y = rgbOf(b);
  return Boolean(x && y) && Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]) < 32; // ~22 for a light theme's bright vs normal; ~56 between distinct pastels
}

export function chartPalette(t) {
  const out = [];
  const add = (c) => {
    if (c && !out.some((o) => near(o, c))) out.push(c);
  };
  add(t.accent);
  for (const i of CHART_ANSI) add(t[`ansi${i}`]);
  for (const i of CHART_ANSI) {
    const normal = t[`ansi${i}`];
    const bright = t[`ansi${i + 8}`];
    add(bright && !near(bright, normal) ? bright : mixHex(normal, t.background, 0.45));
  }
  return out;
}

const LUCIDE_GLYPHS = {
  // Status & checks
  "check": "✓",
  "check-circle": "✓",
  "check-circle-2": "✓",
  "circle-check": "✓",
  "circle-check-big": "✓",
  "check-square": "☑",
  "x": "✕",
  "x-circle": "✕",
  "circle-x": "✕",
  "alert-circle": "!",
  "circle-alert": "!",
  "alert-triangle": "▲",
  "triangle-alert": "▲",
  "info": "i",
  "help-circle": "?",
  "circle-help": "?",
  "ban": "⊘",
  "shield": "⛨",
  "shield-check": "✓",
  "shield-alert": "!",
  // Navigation & arrows
  "arrow-up": "↑",
  "arrow-down": "↓",
  "arrow-left": "←",
  "arrow-right": "→",
  "arrow-up-right": "↗",
  "arrow-down-right": "↘",
  "chevron-up": "▴",
  "chevron-down": "▾",
  "chevron-left": "‹",
  "chevron-right": "›",
  "chevrons-left": "«",
  "chevrons-right": "»",
  "external-link": "↗",
  "refresh-cw": "↻",
  "rotate-cw": "↻",
  "rotate-ccw": "↺",
  "undo": "↶",
  "redo": "↷",
  // Actions & UI
  "plus": "+",
  "plus-circle": "+",
  "circle-plus": "+",
  "minus": "−",
  "search": "⌕",
  "filter": "▽",
  "sliders": "≡",
  "sliders-horizontal": "≡",
  "settings": "⚙",
  "cog": "⚙",
  "wrench": "⚒",
  "edit": "✎",
  "edit-2": "✎",
  "pencil": "✎",
  "trash": "⌫",
  "trash-2": "⌫",
  "copy": "❐",
  "clipboard": "❐",
  "download": "↓",
  "upload": "↑",
  "share": "↗",
  "share-2": "↗",
  "send": "➤",
  "play": "▶",
  "pause": "⏸",
  "square": "■",
  "eye": "◉",
  "eye-off": "◌",
  "lock": "⚿",
  "unlock": "⚿",
  "key": "⚷",
  "link": "∞",
  "link-2": "∞",
  "pin": "⌖",
  "bookmark": "⚑",
  "flag": "⚑",
  "star": "★",
  "heart": "♥",
  "thumbs-up": "▲",
  "thumbs-down": "▼",
  "bell": "◉",
  "bell-ring": "◉",
  "more-horizontal": "⋯",
  "more-vertical": "⋮",
  "menu": "☰",
  "maximize": "⤢",
  "minimize": "⤡",
  // Files, code & dev
  "file": "▤",
  "file-text": "▤",
  "file-code": "⟨⟩",
  "folder": "▣",
  "folder-open": "▣",
  "code": "⟨⟩",
  "code-2": "⟨⟩",
  "terminal": ">_",
  "command": "⌘",
  "git-branch": "⑂",
  "git-commit": "◉",
  "git-merge": "⑂",
  "git-pull-request": "⑂",
  "bug": "✦",
  "cpu": "⊞",
  "database": "⛁",
  "server": "▤",
  "cloud": "☁",
  "globe": "◎",
  "wifi": "◔",
  "package": "◫",
  "box": "◫",
  "layers": "◫",
  "layout": "⊞",
  "grid": "⊞",
  "list": "☰",
  "table": "⊞",
  // Charts & finance
  "trending-up": "↗",
  "trending-down": "↘",
  "bar-chart": "▮",
  "bar-chart-2": "▮",
  "bar-chart-3": "▮",
  "line-chart": "∿",
  "pie-chart": "◔",
  "activity": "∿",
  "gauge": "◔",
  "dollar-sign": "$",
  "credit-card": "▭",
  "wallet": "▭",
  "percent": "%",
  "hash": "#",
  // Time, calendar & communication
  "clock": "◷",
  "timer": "◷",
  "calendar": "▦",
  "calendar-days": "▦",
  "mail": "✉",
  "inbox": "✉",
  "message-square": "◫",
  "message-circle": "◎",
  "phone": "☎",
  // People & objects
  "user": "●",
  "users": "●●",
  "user-check": "✓",
  "building": "▥",
  "building-2": "▥",
  "home": "⌂",
  "map-pin": "⌖",
  "compass": "◎",
  "rocket": "▲",
  "zap": "⚡",
  "flame": "▲",
  "sparkles": "✦",
  "sun": "☀",
  "moon": "☾",
  "image": "▣",
  "camera": "◉",
  "video": "▶",
  "music": "♪",
  "book": "▤",
  "book-open": "▤",
  "tag": "◈",
  "tags": "◈",
  "award": "★",
  "trophy": "★",
  "target": "◎",
};

const CATEGORY_GLYPHS = {
  status: "●",
  navigation: "→",
  action: "▸",
  media: "▣",
  chart: "▮",
  finance: "$",
  communication: "✉",
  development: "⟨⟩",
  code: "⟨⟩",
  file: "▤",
  files: "▤",
  user: "●",
  users: "●●",
  time: "◷",
  calendar: "▦",
  security: "⛨",
  weather: "☀",
  location: "⌖",
  alert: "!",
};

export function extractIconSpec(iconProp) {
  if (!iconProp) return { name: "", category: "" };
  if (typeof iconProp === "string") return { name: iconProp, category: "" };
  const p = iconProp.props ?? iconProp;
  return {
    name: String(p.name ?? ""),
    category: String(p.category ?? ""),
  };
}

export const LUCIDE_ICONS = new Set([
  "activity", "alert-circle", "alert-triangle", "arrow-down", "arrow-down-right", "arrow-left",
  "arrow-right", "arrow-up", "arrow-up-down", "arrow-up-right", "award", "ban", "bar-chart",
  "bar-chart-2", "bar-chart-3", "bell", "bell-ring", "book", "book-open", "bookmark", "box",
  "bug", "building", "building-2", "calendar", "calendar-days", "camera", "chart-bar",
  "chart-column", "chart-line", "chart-pie", "check", "check-check", "check-circle",
  "check-circle-2", "check-square", "chevron-down", "chevron-left", "chevron-right", "chevron-up",
  "chevrons-left", "chevrons-right", "circle-alert", "circle-check", "circle-check-big",
  "circle-help", "circle-plus", "circle-x", "clipboard", "clock", "cloud", "code", "code-2",
  "cog", "command", "compass", "copy", "cpu", "credit-card", "database", "dollar-sign",
  "download", "edit", "edit-2", "ellipsis", "ellipsis-vertical", "external-link", "eye",
  "eye-off", "file", "file-code", "file-text", "filter", "flag", "flame", "folder", "folder-open",
  "funnel", "gauge", "git-branch", "git-commit", "git-commit-horizontal", "git-merge",
  "git-pull-request", "globe", "grid", "hash", "heart", "help-circle", "home", "house", "image",
  "inbox", "info", "key", "layers", "layout", "layout-dashboard", "layout-grid", "line-chart",
  "link", "link-2", "list", "lock", "lock-open", "mail", "map-pin", "maximize", "maximize-2",
  "menu", "message-circle", "message-square", "minimize", "minimize-2", "minus", "moon",
  "more-horizontal", "more-vertical", "music", "package", "pause", "pencil", "percent", "phone",
  "pie-chart", "pin", "play", "plus", "plus-circle", "redo", "redo-2", "refresh-cw", "rocket",
  "rotate-ccw", "rotate-cw", "search", "send", "server", "settings", "share", "share-2", "shield",
  "shield-alert", "shield-check", "sliders", "sliders-horizontal", "sliders-vertical", "sparkles",
  "square", "square-check", "square-pen", "star", "sun", "table", "tag", "tags", "target",
  "terminal", "thumbs-down", "thumbs-up", "timer", "trash", "trash-2", "trending-down",
  "trending-up", "triangle-alert", "trophy", "type", "undo", "undo-2", "unlock", "upload", "user",
  "user-check", "users", "video", "wallet", "wifi", "wrench", "x", "x-circle", "zap",
]);

const CATEGORY_ICONS = {
  status: "circle-check",
  navigation: "arrow-right",
  action: "zap",
  media: "image",
  chart: "bar-chart-2",
  finance: "dollar-sign",
  communication: "mail",
  development: "code",
  code: "code",
  file: "file",
  files: "folder",
  user: "user",
  users: "users",
  time: "clock",
  calendar: "calendar",
  security: "shield",
  weather: "sun",
  location: "map-pin",
  alert: "alert-circle",
};

export function resolveLucideIcon(name, category = "") {
  const key = String(name ?? "").trim().toLowerCase().replace(/[_\s]+/g, "-");
  if (key && LUCIDE_ICONS.has(key)) return key;
  if (key) {
    const parts = key.split("-");
    for (const part of parts) {
      if (LUCIDE_ICONS.has(part)) return part;
    }
  }
  const cat = String(category ?? "").trim().toLowerCase();
  if (cat && CATEGORY_ICONS[cat] && LUCIDE_ICONS.has(CATEGORY_ICONS[cat])) {
    return CATEGORY_ICONS[cat];
  }
  return null;
}

export function renderLucideIcon(nameOrSpec, opts = {}) {
  const spec = typeof nameOrSpec === "string"
    ? { name: nameOrSpec, category: opts.category ?? "" }
    : extractIconSpec(nameOrSpec);
  const size = opts.size ?? 14;
  const color = opts.color ?? null;
  const resolved = resolveLucideIcon(spec.name, spec.category || opts.category || "");
  if (resolved) {
    let el = svg(`mods/openui-dashboard/icons/lucide/${resolved}.svg`).size(size).flex_none();
    if (color) el = el.text_color(color);
    return el;
  }
  const glyph = iconGlyph(spec.name, spec.category || opts.category || "");
  let fallback = div()
    .w(size)
    .h(size)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .text_size(Math.max(10, size - 2))
    .child(glyph);
  if (color) fallback = fallback.text_color(color);
  return fallback;
}

export function iconGlyph(name, category = "") {
  const key = String(name ?? "").trim().toLowerCase().replace(/[_\s]+/g, "-");
  if (key && LUCIDE_GLYPHS[key]) return LUCIDE_GLYPHS[key];
  // Partial token match for compound Lucide names like "arrow-big-up" or "file-plus"
  if (key) {
    const parts = key.split("-");
    for (const part of parts) {
      if (LUCIDE_GLYPHS[part]) return LUCIDE_GLYPHS[part];
    }
  }
  const cat = String(category ?? "").trim().toLowerCase();
  if (cat && CATEGORY_GLYPHS[cat]) return CATEGORY_GLYPHS[cat];
  if (key) return key[0].toUpperCase();
  return "◈";
}

export function renderIconBadge(iconProp, opts, t) {
  const variant = opts?.variant ?? "neutral";
  const size = opts?.size ?? "m";

  const boxPx =
    size === "xs"
      ? 20
      : size === "s" || size === "sm"
      ? 24
      : size === "l" || size === "lg"
      ? 36
      : size === "xl"
      ? 42
      : 32;
  const iconPx =
    size === "xs"
      ? 12
      : size === "s" || size === "sm"
      ? 14
      : size === "l" || size === "lg"
      ? 18
      : size === "xl"
      ? 20
      : 16;

  let bg = t.raised;
  let fg = t.foreground;
  let border = t.border;

  if (variant === "info") {
    bg = t.accent + "1a";
    fg = t.accent;
    border = t.accent + "44";
  } else if (variant === "success") {
    const ok = t.ansi2 || t.done;
    bg = ok + "1a";
    fg = ok;
    border = ok + "44";
  } else if (variant === "warning") {
    bg = t.working + "1a";
    fg = t.working;
    border = t.working + "44";
  } else if (variant === "danger") {
    bg = t.blocked + "1a";
    fg = t.blocked;
    border = t.blocked + "44";
  } else if (variant === "inverted" || variant === "filled") {
    bg = t.solid;
    fg = t.solid_foreground;
    border = t.solid;
  } else if (variant === "soft") {
    bg = t.accent + "14";
    fg = t.accent;
    border = t.border;
  }

  return div()
    .w(boxPx)
    .h(boxPx)
    .flex_none()
    .rounded(RADIUS.lg)
    .bg(bg)
    .border_1()
    .border_color(border)
    .flex()
    .items_center()
    .justify_center()
    .child(renderLucideIcon(iconProp, { size: iconPx, color: fg }));
}

export function variantTint(variant, t) {
  switch (variant) {
    case "danger":
    case "error":
      return { bg: t.blocked + "1f", fg: t.blocked };
    case "warning":
      return { bg: t.working + "26", fg: t.working };
    case "success":
      return { bg: (t.ansi2 || t.done) + "1f", fg: t.ansi2 || t.done };
    case "info":
      return { bg: t.accent + "1f", fg: t.accent };
    default:
      return { bg: t.raised, fg: t.foreground };
  }
}

export function renderTag(text, variant, size, t, iconProp = null, interactive = false, tagId = "tag") {
  const height = size === "sm" ? 24 : size === "lg" ? 36 : 32;
  const px = size === "sm" ? 6 : size === "lg" ? 12 : 8;
  const radius = size === "lg" ? RADIUS.lg : RADIUS.md;
  const fontSize = size === "sm" ? COMPACT_TYPE.xs : size === "lg" ? TYPE.sm : TYPE.xs;
  const { bg, fg } = variantTint(variant, t);
  const spec = iconProp ? extractIconSpec(iconProp) : null;
  const hasIcon = Boolean(spec && (spec.name || spec.category));

  return div()
    .h(height)
    .max_w_full()
    .overflow_hidden()
    .flex()
    .flex_row()
    .items_center()
    .gap(size === "sm" ? 4 : 6)
    .px(px)
    .rounded(radius)
    .bg(bg)
    .text_size(fontSize)
    .font_medium()
    .text_color(fg)
    .when(hasIcon, (el) => el.child(renderLucideIcon(spec, { size: 14, color: fg })))
    .child(div().min_w(0).whitespace_nowrap().truncate().child(selectablePlain(`${tagId}-txt`, text, interactive, fg)));
}

export function galleryModalOpener(images, index = 0) {
  const { resolveImageSrc, onImageClick } = renderHooks;
  if (!onImageClick || !Array.isArray(images) || images.length === 0) return null;
  const resolved = images.map((item) => {
    const raw = typeof item?.src === "string" ? item.src.trim() : "";
    const src = raw && resolveImageSrc ? resolveImageSrc(raw) : raw;
    return {
      src: src && isSafeImageSrc(src) ? src : null,
      alt: String(item?.alt ?? "").trim(),
      details: String(item?.details ?? "").trim(),
    };
  });
  const clamped = Math.max(0, Math.min(resolved.length - 1, index));
  const active = resolved[clamped];
  return () => onImageClick(active?.src ?? null, active?.alt ?? "", { images: resolved, index: clamped });
}

export function renderSafeImage(src, alt, opts, t) {
  const { width = null, height = 140, radius = RADIUS.md, canvasBg = t.background, border = true } = opts ?? {};
  const cleanSrc = typeof src === "string" ? src.trim() : "";
  const cleanAlt = String(alt ?? "").trim();
  const { resolveImageSrc, onImageClick, idPrefix = "img" } = renderHooks;
  const resolvedSrc = cleanSrc && resolveImageSrc ? resolveImageSrc(cleanSrc) : cleanSrc;

  if (resolvedSrc && isSafeImageSrc(resolvedSrc)) {
    try {
      let frame = div()
        .rounded(radius)
        .bg(canvasBg)
        .overflow_hidden()
        .flex()
        .items_center()
        .justify_center();
      if (border) frame = frame.border_1().border_color(t.border);
      if (width != null) frame = frame.w(width).flex_none();
      else frame = frame.w_full();
      if (height != null) frame = frame.h(height);
      if (onImageClick && !opts?.skipLightbox) {
        const onSelect = opts?.onClick ?? null;
        frame = frame
          .id(`${idPrefix}-img-${imageSeq++}`)
          .cursor_pointer()
          .hover((s) => s.border_color(t.accent))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => {
            cx.stop_propagation();
            onSelect?.();
            onImageClick(resolvedSrc, cleanAlt);
          });
      }
      const imgEl = image(resolvedSrc).w_full().h_full();
      return frame.child(imgEl);
    } catch {
      // Fall through to clean alt-text placeholder
    }
  }

  let placeholder = div()
    .rounded(radius)
    .bg(t.raised)
    .border_1()
    .border_color(t.border)
    .px(10)
    .py(8)
    .flex()
    .flex_col()
    .items_center()
    .justify_center()
    .gap(4);
  if (width != null) placeholder = placeholder.w(width).flex_none();
  else placeholder = placeholder.w_full();
  if (height != null) placeholder = placeholder.h(Math.min(height, 84));
  return placeholder
    .child(div().text_size(TYPE.md).text_color(t.dim).child("▣"))
    .when(Boolean(cleanAlt), (el) =>
      el.child(div().text_size(TYPE.xs).text_color(t.muted).child(cleanAlt))
    );
}
