import { div, image } from "gpui-kit";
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

export function selectableText(id, text, interactive, color = null) {
  const str = String(text ?? "");
  if (!interactive || !str) return str;
  try {
    let el = TextView.markdown(id, str).selectable(true);
    if (color) el = el.text_color(color);
    return el;
  } catch {
    return str;
  }
}

export function selectablePlain(id, text, interactive, color = null) {
  const str = String(text ?? "");
  if (!interactive || !str) return str;
  try {
    let el = TextView.html(id, `<span>${escapeHtml(str)}</span>`).selectable(true);
    if (color) el = el.text_color(color);
    return el;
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

export function chartPalette(t) {
  return [
    t.accent,
    t.ansi2 || t.done,
    t.working,
    t.blocked,
    t.ansi5 || t.muted,
    t.ansi6 || t.dim,
  ];
}

export function renderChartLegend(items, t, compact, shape = "circle", interactive = false, keyPrefix = "leg") {
  const radius = shape === "square" ? RADIUS.sm : RADIUS.full;
  return div()
    .flex()
    .flex_row()
    .flex_wrap()
    .gap(compact ? 6 : 10)
    .children(
      items.map((it, idx) => {
        const text = it.value != null ? `${it.label}: ${it.value}` : String(it.label);
        return div()
          .flex()
          .flex_row()
          .items_center()
          .gap(5)
          .child(div().w(8).h(8).rounded(radius).bg(it.color))
          .child(
            div()
              .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
              .text_color(t.muted)
              .child(selectablePlain(`${keyPrefix}-${idx}`, text, interactive && !compact, t.muted))
          );
      })
    );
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
  const { name, category } = extractIconSpec(iconProp);
  const glyph = iconGlyph(name, category);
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
      : 30;
  const fontSize =
    size === "xs"
      ? COMPACT_TYPE.xs
      : size === "s" || size === "sm"
      ? TYPE.xs
      : size === "l" || size === "lg" || size === "xl"
      ? TYPE.lg
      : TYPE.sm;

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
    .rounded(RADIUS.md)
    .bg(bg)
    .border_1()
    .border_color(border)
    .flex()
    .items_center()
    .justify_center()
    .text_size(fontSize)
    .font_semibold()
    .text_color(fg)
    .child(glyph);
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
  const px = size === "sm" ? 6 : size === "lg" ? 12 : 8;
  const py = size === "sm" ? 3 : size === "lg" ? 6 : 5;
  const radius = size === "lg" ? RADIUS.md : RADIUS.sm;
  const fontSize = size === "sm" ? COMPACT_TYPE.xs : size === "lg" ? TYPE.sm : TYPE.xs;
  const { bg, fg } = variantTint(variant, t);
  const spec = iconProp ? extractIconSpec(iconProp) : null;
  const glyph = spec && (spec.name || spec.category) ? iconGlyph(spec.name, spec.category) : null;

  return div()
    .max_w_full()
    .overflow_hidden()
    .flex()
    .flex_row()
    .items_center()
    .gap(size === "sm" ? 4 : 6)
    .px(px)
    .py(py)
    .rounded(radius)
    .bg(bg)
    .text_size(fontSize)
    .font_medium()
    .text_color(fg)
    .when(Boolean(glyph), (el) => el.child(div().flex_none().text_size(fontSize).text_color(fg).child(glyph)))
    .child(div().min_w(0).whitespace_nowrap().truncate().child(selectablePlain(`${tagId}-txt`, text, interactive, fg)));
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
      if (onImageClick) {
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
