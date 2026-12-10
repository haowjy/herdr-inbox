import { div } from "gpui-kit";
import { Input, TextView, Textarea } from "gpui-base";
import { exec, theme } from "herdr";
import { coordinator, extractButtonAction } from "./coordinator.js";
import { COMPACT_TYPE, RADIUS, TYPE } from "./ui-tokens.js";

const GAP_PX = {
  none: 0,
  xs: 4,
  s: 6,
  m: 10,
  l: 14,
  xl: 20,
  "2xl": 28,
};

function applyFlexProps(el, props, defaultDir = "column", defaultGap = "m") {
  const dir = props?.direction === "row" ? "row" : defaultDir;
  el = el.flex()[dir === "row" ? "flex_row" : "flex_col"]();
  const gap = GAP_PX[props?.gap ?? defaultGap] ?? 10;
  el = el.gap(gap);

  if (props?.wrap) el = el.flex_wrap();

  switch (props?.align) {
    case "start": el = el.items_start(); break;
    case "center": el = el.items_center(); break;
    case "end": el = el.items_end(); break;
    default: break;
  }

  switch (props?.justify) {
    case "start": el = el.justify_start(); break;
    case "center": el = el.justify_center(); break;
    case "end": el = el.justify_end(); break;
    case "between": el = el.justify_between(); break;
    case "around": el = el.justify_around(); break;
    default: break;
  }
  return el;
}

function isSafeHttpUrl(url) {
  return typeof url === "string" && /^https?:\/\//i.test(url.trim());
}

function openExternalUrl(url) {
  if (!isSafeHttpUrl(url)) return;
  exec("xdg-open", [url.trim()]).catch(() => {});
}

function selectableText(id, text, interactive) {
  if (!interactive) return String(text ?? "");
  try {
    return TextView.markdown(id, String(text ?? "")).selectable(true);
  } catch {
    return String(text ?? "");
  }
}

export function renderOpenUIPage(page, opts = {}) {
  const { interactive = true, compact = false, idPrefix = "page" } = opts;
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

  // Allow staging controls even on ended/blocked pages so "Copy answers" works as fallback;
  // direct hc send is still strictly gated in coordinator.deliver().
  const controlsDisabled = !interactive;
  const nowMs = Date.now();
  let seq = 0;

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

  function renderNode(node, activeFormKey = null) {
    if (!node || typeof node !== "object") return null;
    const keyId = `${idPrefix}-${seq++}`;
    const p = node.props ?? {};

    let rendered;
    switch (node.typeName) {
      case "Stack": {
        const kids = (Array.isArray(p.children) ? p.children : [])
          .map((c) => renderNode(c, activeFormKey))
          .filter(Boolean);
        rendered = applyFlexProps(
          div().w_full().min_w(0),
          p,
          "column",
          compact ? "xs" : "m"
        ).children(kids);
        break;
      }

      case "Card": {
        const kids = (Array.isArray(p.children) ? p.children : [])
          .map((c) => renderNode(c, activeFormKey))
          .filter(Boolean);
        if (compact) {
          rendered = applyFlexProps(div().w_full().min_w(0), p, "column", "xs").children(kids);
          break;
        }
        const variant = p.variant ?? "card";
        let box = applyFlexProps(div().w_full().min_w(0).rounded(RADIUS.lg), p, "column", "m");
        if (variant === "clear") {
          box = box.p(6);
        } else if (variant === "sunk") {
          box = box.p(12).bg(canvasBg).border_1().border_color(t.border);
        } else {
          box = box.p(14).bg(t.surface).border_1().border_color(t.border);
        }
        rendered = box.children(kids);
        break;
      }

      case "CardHeader": {
        const col = div().flex().flex_col().gap(compact ? 1 : 2).w_full().min_w(0);
        if (p.title) {
          col.child(
            div()
              .text_size(compact ? COMPACT_TYPE.sm : TYPE.lg)
              .font_semibold()
              .text_color(t.foreground)
              .child(String(p.title))
          );
        }
        if (p.subtitle) {
          col.child(
            div()
              .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
              .text_color(t.muted)
              .child(String(p.subtitle))
          );
        }
        rendered = col;
        break;
      }

      case "TextContent": {
        const size = p.size ?? "default";
        const px =
          size === "small" || size === "small-heavy"
            ? compact ? COMPACT_TYPE.xs : TYPE.sm
            : size === "large" || size === "large-heavy"
            ? compact ? COMPACT_TYPE.sm : TYPE.lg
            : compact ? COMPACT_TYPE.sm : TYPE.md;
        let el = div()
          .w_full()
          .min_w(0)
          .text_size(px)
          .text_color(size === "small" ? t.muted : t.foreground)
          .child(selectableText(`${keyId}-txt`, p.text ?? "", interactive));
        if (size === "small-heavy" || size === "large-heavy") {
          el = el.font_semibold();
        }
        rendered = el;
        break;
      }

      case "MarkDownRenderer": {
        // Normalize occasional double-escaped \\n from models
        const md = String(p.textMarkdown ?? "").replace(/\\n/g, "\n");
        const variant = p.variant ?? "clear";
        let wrap = div()
          .w_full()
          .min_w(0)
          .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
          .text_color(t.foreground);
        if (!compact && variant === "card") {
          wrap = wrap.p(10).rounded(RADIUS.md).bg(t.surface).border_1().border_color(t.border);
        } else if (!compact && variant === "sunk") {
          wrap = wrap.p(10).rounded(RADIUS.md).bg(canvasBg).border_1().border_color(t.border);
        }
        try {
          rendered = wrap.child(TextView.markdown(keyId, md).selectable(interactive));
        } catch {
          rendered = wrap.child(md);
        }
        break;
      }

      case "Callout": {
        const variant = p.variant ?? "info";
        const stripeColor =
          variant === "error"
            ? t.blocked
            : variant === "warning"
            ? t.working
            : variant === "success"
            ? t.done
            : variant === "info"
            ? t.accent
            : t.border;
        rendered = div()
          .w_full()
          .min_w(0)
          .flex()
          .flex_row()
          .rounded(RADIUS.md)
          .bg(canvasBg)
          .border_1()
          .border_color(t.border)
          .overflow_hidden()
          .child(div().w(3).flex_none().bg(stripeColor))
          .child(
            div()
              .flex()
              .flex_col()
              .gap(2)
              .p(compact ? 5 : 10)
              .flex_1()
              .min_w(0)
              .child(
                div()
                  .w_full()
                  .min_w(0)
                  .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
                  .font_semibold()
                  .text_color(t.foreground)
                  .child(String(p.title ?? ""))
              )
              .child(
                div()
                  .w_full()
                  .min_w(0)
                  .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                  .text_color(t.muted)
                  .child(selectableText(`${keyId}-cdesc`, p.description ?? "", interactive))
              )
          );
        break;
      }

      case "Steps": {
        const items = Array.isArray(p.items) ? p.items : [];
        rendered = div()
          .w_full()
          .min_w(0)
          .flex()
          .flex_col()
          .gap(compact ? 4 : 10)
          .children(
            items.map((item, idx) => {
              const ip = item?.props ?? {};
              return div()
                .flex()
                .flex_row()
                .gap(8)
                .items_start()
                .w_full()
                .min_w(0)
                .child(
                  div()
                    .w(compact ? 16 : 22)
                    .h(compact ? 16 : 22)
                    .flex_none()
                    .rounded(RADIUS.full)
                    .bg(t.raised)
                    .border_1()
                    .border_color(t.border)
                    .flex()
                    .items_center()
                    .justify_center()
                    .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
                    .font_semibold()
                    .text_color(t.foreground)
                    .child(String(idx + 1))
                )
                .child(
                  div()
                    .flex()
                    .flex_col()
                    .gap(2)
                    .flex_1()
                    .min_w(0)
                    .child(
                      div()
                        .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
                        .font_semibold()
                        .text_color(t.foreground)
                        .child(String(ip.title ?? ""))
                    )
                    .child(
                      div()
                        .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                        .text_color(t.muted)
                        .child(String(ip.details ?? ""))
                    )
                );
            })
          );
        break;
      }

      case "StepsItem": {
        rendered = div()
          .flex()
          .flex_col()
          .gap(2)
          .child(div().text_size(TYPE.md).font_semibold().text_color(t.foreground).child(String(p.title ?? "")))
          .child(div().text_size(TYPE.sm).text_color(t.muted).child(String(p.details ?? "")));
        break;
      }

      case "TagBlock": {
        const tags = Array.isArray(p.tags) ? p.tags : [];
        const sz = p.size ?? (compact ? "sm" : "md");
        rendered = div()
          .flex()
          .flex_row()
          .flex_wrap()
          .gap(compact ? 4 : 6)
          .children(tags.map((txt) => renderTag(String(txt), "neutral", sz, t)));
        break;
      }

      case "Tag": {
        rendered = renderTag(
          String(p.text ?? ""),
          p.variant ?? "neutral",
          p.size ?? (compact ? "sm" : "md"),
          t
        );
        break;
      }

      // ── Data & Visuals ──

      case "Table": {
        const cols = (Array.isArray(p.columns) ? p.columns : []).filter(Boolean);
        const colData = cols.map((c) => {
          const cp = c?.props ?? {};
          const raw = cp.data;
          const arr = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
          return {
            label: String(cp.label ?? ""),
            type: cp.type ?? "string",
            rows: arr,
          };
        });
        const rowCount = colData.reduce((m, c) => Math.max(m, c.rows.length), 0);

        const table = div()
          .w_full()
          .min_w(0)
          .flex()
          .flex_col()
          .rounded(RADIUS.md)
          .border_1()
          .border_color(t.border)
          .overflow_hidden();

        // Header row
        table.child(
          div()
            .flex()
            .flex_row()
            .w_full()
            .bg(t.raised)
            .border_b_1()
            .border_color(t.border)
            .px(compact ? 6 : 10)
            .py(compact ? 4 : 6)
            .gap(8)
            .children(
              colData.map((c) =>
                div()
                  .flex_1()
                  .min_w(0)
                  .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
                  .font_semibold()
                  .text_color(t.muted)
                  .child(c.label)
              )
            )
        );

        if (rowCount === 0) {
          table.child(
            div()
              .px(10)
              .py(8)
              .text_size(TYPE.xs)
              .text_color(t.dim)
              .child(page.isQueryLoading ? "Loading…" : "No rows")
          );
        } else {
          for (let r = 0; r < rowCount; r++) {
            table.child(
              div()
                .flex()
                .flex_row()
                .w_full()
                .px(compact ? 6 : 10)
                .py(compact ? 4 : 6)
                .gap(8)
                .bg(r % 2 === 1 ? canvasBg : t.surface)
                .when(r < rowCount - 1, (el) => el.border_b_1().border_color(t.border))
                .children(
                  colData.map((c) => {
                    const cell = c.rows[r];
                    const content =
                      cell && typeof cell === "object" && cell.type === "element"
                        ? renderNode(cell, activeFormKey)
                        : div()
                            .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                            .text_color(t.foreground)
                            .child(cell == null ? "" : String(cell));
                    return div().flex_1().min_w(0).child(content);
                  })
                )
            );
          }
        }
        rendered = table;
        break;
      }

      case "ListBlock": {
        const items = Array.isArray(p.items) ? p.items : [];
        const isSmall = p.size === "small" || compact;
        rendered = div()
          .w_full()
          .min_w(0)
          .flex()
          .flex_col()
          .rounded(RADIUS.md)
          .border_1()
          .border_color(t.border)
          .bg(t.surface)
          .overflow_hidden()
          .children(
            items.map((item, idx) => {
              const ip = item?.props ?? {};
              const row = div()
                .id(`${keyId}-li-${idx}`)
                .flex()
                .flex_row()
                .items_center()
                .justify_between()
                .gap(8)
                .px(isSmall ? 8 : 12)
                .py(isSmall ? 5 : 8)
                .when(idx < items.length - 1, (el) => el.border_b_1().border_color(t.border))
                .child(
                  div()
                    .flex()
                    .flex_row()
                    .items_start()
                    .gap(8)
                    .flex_1()
                    .min_w(0)
                    .child(
                      div()
                        .text_size(isSmall ? COMPACT_TYPE.xs : TYPE.xs)
                        .font_semibold()
                        .text_color(t.dim)
                        .child(`${idx + 1}.`)
                    )
                    .child(
                      div()
                        .flex()
                        .flex_col()
                        .gap(1)
                        .flex_1()
                        .min_w(0)
                        .child(
                          div()
                            .text_size(isSmall ? COMPACT_TYPE.sm : TYPE.md)
                            .font_medium()
                            .text_color(t.foreground)
                            .child(String(ip.title ?? ""))
                        )
                        .when(Boolean(ip.subtitle), (el) =>
                          el.child(
                            div()
                              .text_size(isSmall ? COMPACT_TYPE.xs : TYPE.sm)
                              .text_color(t.muted)
                              .child(String(ip.subtitle))
                          )
                        )
                    )
                );
              if (ip.actionLabel) {
                row.child(
                  div()
                    .text_size(TYPE.xs)
                    .text_color(t.accent)
                    .child(String(ip.actionLabel))
                );
              }
              return row;
            })
          );
        break;
      }

      case "CodeBlock": {
        const lang = String(p.language ?? "");
        const code = String(p.codeString ?? "").replace(/\\n/g, "\n");
        rendered = div()
          .w_full()
          .min_w(0)
          .flex()
          .flex_col()
          .rounded(RADIUS.md)
          .bg(canvasBg)
          .border_1()
          .border_color(t.border)
          .overflow_hidden()
          .when(Boolean(lang) && !compact, (el) =>
            el.child(
              div()
                .px(10)
                .py(4)
                .bg(t.raised)
                .border_b_1()
                .border_color(t.border)
                .text_size(TYPE.xs)
                .text_color(t.muted)
                .child(lang)
            )
          )
          .child(
            div()
              .p(compact ? 6 : 10)
              .text_size(compact ? COMPACT_TYPE.sm : TYPE.sm)
              .text_color(t.foreground)
              .child(
                interactive
                  ? selectableText(`${keyId}-code`, "```" + lang + "\n" + code + "\n```", true)
                  : code
              )
          );
        break;
      }

      case "Separator": {
        const vertical = p.orientation === "vertical";
        rendered = vertical
          ? div().w(1).h_full().bg(t.border)
          : div().w_full().h(1).bg(t.border);
        break;
      }

      case "SingleStackedBarChart": {
        const labels = Array.isArray(p.labels) ? p.labels : [];
        const values = Array.isArray(p.values) ? p.values.map((v) => Math.max(0, Number(v) || 0)) : [];
        const total = values.reduce((a, b) => a + b, 0);
        const palette = [
          t.ansi2 || t.done,
          t.accent,
          t.working,
          t.blocked,
          t.ansi5 || t.muted,
          t.ansi6 || t.dim,
        ];

        const bar = div()
          .w_full()
          .h(compact ? 8 : 12)
          .rounded(RADIUS.full)
          .bg(t.raised)
          .overflow_hidden()
          .flex()
          .flex_row();

        if (total > 0) {
          for (let i = 0; i < values.length; i++) {
            const v = values[i];
            if (v <= 0) continue;
            const pct = Math.max(1, (v / total) * 100);
            bar.child(
              div()
                .h_full()
                .bg(palette[i % palette.length])
                .w(`${pct.toFixed(2)}%`)
            );
          }
        }

        const legend = div()
          .flex()
          .flex_row()
          .flex_wrap()
          .gap(10)
          .children(
            labels.map((lbl, i) =>
              div()
                .flex()
                .flex_row()
                .items_center()
                .gap(5)
                .child(div().w(8).h(8).rounded(RADIUS.full).bg(palette[i % palette.length]))
                .child(
                  div()
                    .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
                    .text_color(t.muted)
                    .child(`${lbl}: ${values[i] ?? 0}`)
                )
            )
          );

        rendered = div()
          .w_full()
          .min_w(0)
          .flex()
          .flex_col()
          .gap(6)
          .child(bar)
          .when(!compact, (el) => el.child(legend));
        break;
      }

      case "PieChart": {
        const labels = Array.isArray(p.labels) ? p.labels : [];
        const values = Array.isArray(p.values)
          ? p.values.map((v) => Math.max(0, Number(v) || 0))
          : [];
        const total = values.reduce((a, b) => a + b, 0);
        const palette = [
          t.accent,
          t.ansi2 || t.done,
          t.working,
          t.blocked,
          t.ansi5 || t.muted,
          t.ansi6 || t.dim,
        ];

        const bar = div()
          .w_full()
          .h(compact ? 8 : 12)
          .rounded(RADIUS.full)
          .bg(t.raised)
          .overflow_hidden()
          .flex()
          .flex_row();

        if (total > 0) {
          for (let i = 0; i < values.length; i++) {
            const v = values[i];
            if (v <= 0) continue;
            const pct = Math.max(1, (v / total) * 100);
            bar.child(div().h_full().bg(palette[i % palette.length]).w(`${pct.toFixed(2)}%`));
          }
        }

        const rows = labels.map((lbl, i) => {
          const v = values[i] ?? 0;
          const pct = total > 0 ? ((v / total) * 100).toFixed(1) : "0.0";
          return div()
            .flex()
            .flex_row()
            .items_center()
            .justify_between()
            .gap(8)
            .child(
              div()
                .flex()
                .flex_row()
                .items_center()
                .gap(6)
                .child(div().w(8).h(8).rounded(RADIUS.full).bg(palette[i % palette.length]))
                .child(div().text_size(compact ? COMPACT_TYPE.xs : TYPE.sm).text_color(t.foreground).child(String(lbl)))
            )
            .child(
              div()
                .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
                .text_color(t.muted)
                .child(`${v} (${pct}%)`)
            );
        });

        rendered = div()
          .w_full()
          .min_w(0)
          .flex()
          .flex_col()
          .gap(8)
          .child(bar)
          .when(!compact, (el) => el.child(div().flex().flex_col().gap(4).children(rows)));
        break;
      }

      case "LineChart": {
        const labels = Array.isArray(p.labels) ? p.labels : [];
        const seriesList = (Array.isArray(p.series) ? p.series : []).map((s) => ({
          category: String(s?.props?.category ?? s?.category ?? ""),
          values: Array.isArray(s?.props?.values ?? s?.values)
            ? (s?.props?.values ?? s?.values).map((v) => Number(v) || 0)
            : [],
        }));
        const palette = [
          t.accent,
          t.ansi2 || t.done,
          t.working,
          t.blocked,
          t.ansi5 || t.muted,
        ];
        let minVal = Infinity;
        let maxVal = -Infinity;
        for (const s of seriesList) {
          for (const v of s.values) {
            if (v < minVal) minVal = v;
            if (v > maxVal) maxVal = v;
          }
        }
        if (!isFinite(minVal)) { minVal = 0; maxVal = 1; }
        const span = Math.max(1e-6, maxVal - Math.min(0, minVal));
        const chartH = compact ? 52 : Math.min(180, Math.max(90, Number(p.height) || 120));

        const cols = labels.map((lbl, li) => {
          const bars = seriesList.map((s, si) => {
            const v = s.values[li] ?? 0;
            const hPx = Math.max(4, Math.round(((v - Math.min(0, minVal)) / span) * (chartH - 22)));
            return div()
              .flex()
              .flex_col()
              .items_center()
              .justify_end()
              .gap(2)
              .child(
                div()
                  .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
                  .text_color(t.muted)
                  .child(String(v))
              )
              .child(
                div()
                  .w(seriesList.length > 1 ? 8 : 12)
                  .h(hPx)
                  .rounded(RADIUS.sm)
                  .bg(palette[si % palette.length])
              );
          });
          return div()
            .flex_1()
            .min_w(0)
            .flex()
            .flex_col()
            .items_center()
            .justify_end()
            .gap(4)
            .child(
              div()
                .h(chartH)
                .flex()
                .flex_row()
                .items_end()
                .justify_center()
                .gap(3)
                .children(bars)
            )
            .child(
              div()
                .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
                .text_color(t.dim)
                .child(String(lbl))
            );
        });

        rendered = div()
          .w_full()
          .min_w(0)
          .flex()
          .flex_col()
          .gap(8)
          .when(seriesList.length > 1 && !compact, (el) =>
            el.child(
              div()
                .flex()
                .flex_row()
                .flex_wrap()
                .gap(10)
                .children(
                  seriesList.map((s, si) =>
                    div()
                      .flex()
                      .flex_row()
                      .items_center()
                      .gap(5)
                      .child(div().w(8).h(8).rounded(RADIUS.full).bg(palette[si % palette.length]))
                      .child(div().text_size(TYPE.xs).text_color(t.muted).child(s.category))
                  )
                )
            )
          )
          .child(
            div()
              .w_full()
              .flex()
              .flex_row()
              .items_end()
              .gap(6)
              .px(8)
              .py(6)
              .rounded(RADIUS.md)
              .bg(canvasBg)
              .border_1()
              .border_color(t.border)
              .children(cols)
          );
        break;
      }

      case "Select": {
        const fieldName = String(p.name ?? keyId);
        const items = Array.isArray(p.items) ? p.items : [];
        const formKey = activeFormKey || keyId;
        const sent = activeFormKey ? Boolean(page.sentMap?.get(activeFormKey)) : false;
        const disabled = controlsDisabled || sent;
        const current = coordinator.getFormField(page, formKey, fieldName, p.value ?? null);
        const selectedItem = items.find((it) => String(it?.props?.value) === String(current));
        const displayLabel = selectedItem
          ? String(selectedItem.props.label ?? selectedItem.props.value)
          : String(p.placeholder ?? "Select an option…");
        const openKey = `select:${formKey}:${fieldName}`;
        const isOpen = interactive && !disabled && coordinator.getUiState(page, openKey, false);

        let trigger = div()
          .id(`${keyId}-sel-trig`)
          .w_full()
          .flex()
          .flex_row()
          .items_center()
          .justify_between()
          .px(10)
          .py(7)
          .rounded(RADIUS.md)
          .bg(canvasBg)
          .border_1()
          .border_color(isOpen ? t.accent : inputBorder)
          .child(
            div()
              .text_size(TYPE.md)
              .text_color(selectedItem ? t.foreground : t.dim)
              .child(displayLabel)
          )
          .child(div().text_size(TYPE.xs).text_color(t.muted).child(isOpen ? "▴" : "▾"));

        if (disabled) {
          trigger = trigger.opacity(0.6);
        } else {
          trigger = trigger
            .cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click(() => coordinator.setUiState(page.pageId, openKey, !isOpen));
        }

        const box = div().w_full().min_w(0).flex().flex_col().gap(4).child(trigger);
        if (isOpen) {
          box.child(
            div()
              .w_full()
              .flex()
              .flex_col()
              .rounded(RADIUS.md)
              .bg(popoverBg)
              .border_1()
              .border_color(t.border)
              .overflow_hidden()
              .children(
                items.map((it, idx) => {
                  const val = String(it?.props?.value ?? idx);
                  const lbl = String(it?.props?.label ?? val);
                  const isSel = String(current) === val;
                  return div()
                    .id(`${keyId}-sel-opt-${idx}`)
                    .px(10)
                    .py(6)
                    .bg(isSel ? t.selected : popoverBg)
                    .hover((s) => s.bg(t.hover))
                    .text_size(TYPE.sm)
                    .text_color(isSel ? t.accent : t.foreground)
                    .cursor_pointer()
                    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                    .on_click(() => {
                      coordinator.setFormField(page.pageId, formKey, fieldName, val);
                      coordinator.setUiState(page.pageId, openKey, false);
                    })
                    .child(lbl);
                })
              )
          );
        }
        rendered = box;
        break;
      }

      case "BarChart":
      case "HorizontalBarChart": {
        const labels = Array.isArray(p.labels) ? p.labels : [];
        const seriesList = (Array.isArray(p.series) ? p.series : []).map((s) => ({
          category: String(s?.props?.category ?? s?.category ?? ""),
          values: Array.isArray(s?.props?.values ?? s?.values)
            ? (s?.props?.values ?? s?.values).map((v) => Math.max(0, Number(v) || 0))
            : [],
        }));
        const palette = [
          t.accent,
          t.ansi2 || t.done,
          t.working,
          t.blocked,
          t.ansi5 || t.muted,
          t.ansi6 || t.dim,
        ];
        let maxVal = 0;
        for (const s of seriesList) {
          for (const v of s.values) if (v > maxVal) maxVal = v;
        }
        if (maxVal <= 0) maxVal = 1;

        const box = div().w_full().min_w(0).flex().flex_col().gap(compact ? 4 : 8);
        if (seriesList.length > 1 && !compact) {
          box.child(
            div()
              .flex()
              .flex_row()
              .flex_wrap()
              .gap(10)
              .children(
                seriesList.map((s, si) =>
                  div()
                    .flex()
                    .flex_row()
                    .items_center()
                    .gap(5)
                    .child(div().w(8).h(8).rounded(RADIUS.sm).bg(palette[si % palette.length]))
                    .child(div().text_size(TYPE.xs).text_color(t.muted).child(s.category))
                )
              )
          );
        }

        for (let li = 0; li < labels.length; li++) {
          const row = div().w_full().min_w(0).flex().flex_col().gap(3);
          row.child(
            div()
              .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
              .font_medium()
              .text_color(t.foreground)
              .child(String(labels[li]))
          );
          for (let si = 0; si < seriesList.length; si++) {
            const val = seriesList[si].values[li] ?? 0;
            const pct = val > 0 ? Math.max(2, (val / maxVal) * 100) : 0;
            row.child(
              div()
                .flex()
                .flex_row()
                .items_center()
                .gap(8)
                .w_full()
                .min_w(0)
                .child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .h(compact ? 7 : 10)
                    .rounded(RADIUS.full)
                    .bg(t.raised)
                    .overflow_hidden()
                    .when(pct > 0, (el) =>
                      el.child(
                        div()
                          .h_full()
                          .w(`${pct.toFixed(1)}%`)
                          .rounded(RADIUS.full)
                          .bg(palette[si % palette.length])
                      )
                    )
                )
                .child(
                  div()
                    .flex_none()
                    .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
                    .text_color(t.muted)
                    .child(
                      seriesList.length > 1
                        ? `${val} (${seriesList[si].category})`
                        : String(val)
                    )
                )
            );
          }
          box.child(row);
        }
        rendered = box;
        break;
      }

      case "TextCallout": {
        const variant = p.variant ?? "neutral";
        const fg =
          variant === "danger"
            ? t.blocked
            : variant === "warning"
            ? t.working
            : variant === "success"
            ? t.done
            : variant === "info"
            ? t.accent
            : t.muted;
        rendered = div()
          .w_full()
          .min_w(0)
          .flex()
          .flex_col()
          .gap(2)
          .px(10)
          .py(6)
          .rounded(RADIUS.md)
          .bg(t.raised)
          .when(Boolean(p.title), (el) =>
            el.child(div().text_size(TYPE.sm).font_semibold().text_color(fg).child(String(p.title)))
          )
          .when(Boolean(p.description), (el) =>
            el.child(
              div()
                .w_full()
                .min_w(0)
                .text_size(TYPE.sm)
                .text_color(t.muted)
                .child(String(p.description))
            )
          );
        break;
      }

      case "Tabs": {
        const items = (Array.isArray(p.items) ? p.items : []).filter((it) => it?.props?.value != null);
        if (items.length === 0) {
          rendered = div();
          break;
        }
        const stateKey = `tabs:${node.statementId || keyId}`;
        const activeVal = coordinator.getUiState(page, stateKey, String(items[0].props.value));
        const activeItem =
          items.find((it) => String(it.props.value) === activeVal) ?? items[0];

        const strip = div()
          .flex()
          .flex_row()
          .flex_wrap()
          .gap(4)
          .border_b_1()
          .border_color(t.border)
          .pb(6)
          .children(
            items.map((it, idx) => {
              const val = String(it.props.value);
              const isActive = val === String(activeItem.props.value);
              let tabBtn = div()
                .id(`${keyId}-tab-${idx}`)
                .px(10)
                .py(4)
                .rounded(RADIUS.md)
                .bg(isActive ? t.selected : t.surface)
                .text_size(compact ? COMPACT_TYPE.sm : TYPE.sm)
                .font_medium()
                .text_color(isActive ? t.foreground : t.muted)
                .child(String(it.props.trigger ?? val));
              if (interactive) {
                tabBtn = tabBtn
                  .cursor_pointer()
                  .hover((s) => s.bg(isActive ? t.selected : t.hover).text_color(t.foreground))
                  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                  .on_click(() => coordinator.setUiState(page.pageId, stateKey, val));
              }
              return tabBtn;
            })
          );

        const bodyKids = (Array.isArray(activeItem.props.content) ? activeItem.props.content : [])
          .map((c) => renderNode(c, activeFormKey))
          .filter(Boolean);

        rendered = div()
          .w_full()
          .min_w(0)
          .flex()
          .flex_col()
          .gap(compact ? 4 : 10)
          .child(strip)
          .child(div().w_full().min_w(0).flex().flex_col().gap(compact ? 4 : 8).children(bodyKids));
        break;
      }

      case "Accordion": {
        const items = (Array.isArray(p.items) ? p.items : []).filter((it) => it?.props?.value != null);
        const stateKey = `acc:${node.statementId || keyId}`;
        const openVal = coordinator.getUiState(page, stateKey, "");

        rendered = div()
          .w_full()
          .min_w(0)
          .flex()
          .flex_col()
          .rounded(RADIUS.md)
          .border_1()
          .border_color(t.border)
          .bg(t.surface)
          .overflow_hidden()
          .children(
            items.map((it, idx) => {
              const val = String(it.props.value);
              const isOpen = openVal === val;
              const bodyKids = isOpen
                ? (Array.isArray(it.props.content) ? it.props.content : [])
                    .map((c) => renderNode(c, activeFormKey))
                    .filter(Boolean)
                : [];
              let trigger = div()
                .id(`${keyId}-acc-${idx}`)
                .w_full()
                .flex()
                .flex_row()
                .items_center()
                .justify_between()
                .px(10)
                .py(7)
                .bg(isOpen ? t.raised : t.surface)
                .child(
                  div()
                    .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
                    .font_medium()
                    .text_color(t.foreground)
                    .child(String(it.props.trigger ?? val))
                )
                .child(
                  div()
                    .text_size(TYPE.xs)
                    .text_color(t.muted)
                    .child(isOpen ? "▾" : "▸")
                );
              if (interactive) {
                trigger = trigger
                  .cursor_pointer()
                  .hover((s) => s.bg(t.hover))
                  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                  .on_click(() =>
                    coordinator.setUiState(page.pageId, stateKey, isOpen ? "" : val)
                  );
              }
              return div()
                .w_full()
                .min_w(0)
                .flex()
                .flex_col()
                .when(idx < items.length - 1, (el) => el.border_b_1().border_color(t.border))
                .child(trigger)
                .when(isOpen, (el) =>
                  el.child(
                    div()
                      .w_full()
                      .min_w(0)
                      .p(10)
                      .flex()
                      .flex_col()
                      .gap(6)
                      .bg(canvasBg)
                      .children(bodyKids)
                  )
                );
            })
          );
        break;
      }

      case "SwitchGroup": {
        const fieldName = String(p.name ?? keyId);
        const items = Array.isArray(p.items) ? p.items : [];
        const formKey = activeFormKey || keyId;
        const sent = activeFormKey ? Boolean(page.sentMap?.get(activeFormKey)) : false;
        const disabled = controlsDisabled || sent;

        const defaults = {};
        for (const it of items) {
          if (it?.props?.name && it.props.defaultChecked) {
            defaults[it.props.name] = true;
          }
        }
        const current = coordinator.getFormField(page, formKey, fieldName, p.value ?? defaults);

        const list = div().w_full().min_w(0).flex().flex_col().gap(6);
        for (let i = 0; i < items.length; i++) {
          const item = items[i]?.props ?? {};
          const itemName = String(item.name ?? item.label ?? i);
          const on = Boolean(current && current[itemName]);
          let row = div()
            .id(`${keyId}-sw-${i}`)
            .flex()
            .flex_row()
            .items_center()
            .justify_between()
            .gap(10)
            .px(10)
            .py(7)
            .rounded(RADIUS.md)
            .bg(canvasBg)
            .border_1()
            .border_color(t.border)
            .child(
              div()
                .flex()
                .flex_col()
                .gap(1)
                .flex_1()
                .min_w(0)
                .child(
                  div()
                    .text_size(TYPE.md)
                    .font_medium()
                    .text_color(t.foreground)
                    .child(String(item.label ?? itemName))
                )
                .when(Boolean(item.description), (el) =>
                  el.child(
                    div()
                      .text_size(TYPE.xs)
                      .text_color(t.muted)
                      .child(String(item.description))
                  )
                )
            )
            .child(
              div()
                .w(30)
                .h(16)
                .flex_none()
                .rounded(RADIUS.full)
                .bg(on ? t.accent : t.raised)
                .border_1()
                .border_color(on ? t.accent : t.border)
                .flex()
                .items_center()
                .px(2)
                [on ? "justify_end" : "justify_start"]()
                .child(div().w(10).h(10).rounded(RADIUS.full).bg(on ? t.accent_foreground : t.muted))
            );
          if (disabled) {
            row = row.opacity(0.6);
          } else {
            row = row
              .cursor_pointer()
              .hover((s) => s.bg(t.hover))
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click(() => {
                const next = { ...(current || {}), [itemName]: !on };
                coordinator.setFormField(page.pageId, formKey, fieldName, next);
              });
          }
          list.child(row);
        }
        rendered = list;
        break;
      }

      // ── Forms & Inputs ──

      case "Form": {
        const ctrlKey = page.analysis?.nodeToControlKey?.get(node) ?? keyId;
        const sent = page.sentMap?.get(ctrlKey) ?? null;
        const staged = page.staged?.get(ctrlKey) ?? null;
        const fields = Array.isArray(p.fields) ? p.fields : [];

        const box = div()
          .w_full()
          .min_w(0)
          .flex()
          .flex_col()
          .gap(compact ? 4 : 12);

        for (const f of fields) {
          const el = renderNode(f, ctrlKey);
          if (el) box.child(el);
        }

        if (p.buttons) {
          const btnEl = renderFormButtons(p.buttons, `${keyId}-btns`, {
            t,
            page,
            ctrlKey,
            sent,
            staged,
            controlsDisabled,
            interactive,
            compact,
          });
          if (btnEl) box.child(btnEl);
        }

        if (interactive && sent) {
          box.child(
            div()
              .px(8)
              .py(5)
              .rounded(RADIUS.md)
              .bg(canvasBg)
              .border_1()
              .border_color(t.done)
              .text_size(TYPE.xs)
              .text_color(t.done)
              .child(`Submitted:\n${sent.message}`)
          );
        } else if (interactive && staged) {
          box.child(
            div()
              .px(8)
              .py(5)
              .rounded(RADIUS.md)
              .bg(canvasBg)
              .border_1()
              .border_color(t.accent)
              .text_size(TYPE.xs)
              .text_color(t.accent)
              .child(`Staged:\n${staged.message}`)
          );
        }
        rendered = box;
        break;
      }

      case "FormControl": {
        const col = div().w_full().min_w(0).flex().flex_col().gap(compact ? 2 : 5);
        if (p.label) {
          col.child(
            div()
              .text_size(compact ? COMPACT_TYPE.sm : TYPE.sm)
              .font_semibold()
              .text_color(t.foreground)
              .child(String(p.label))
          );
        }
        if (p.input) {
          const inp = renderNode(p.input, activeFormKey);
          if (inp) col.child(inp);
        }
        if (p.hint && !compact) {
          col.child(div().text_size(TYPE.xs).text_color(t.muted).child(String(p.hint)));
        }
        rendered = col;
        break;
      }

      case "OptionCards": {
        const fieldName = String(p.name ?? keyId);
        const multi = p.type === "multiple";
        const items = Array.isArray(p.items) ? p.items : [];
        const formKey = activeFormKey || keyId;
        const sent = activeFormKey ? Boolean(page.sentMap?.get(activeFormKey)) : false;
        const disabled = controlsDisabled || sent;

        const fallback = multi
          ? Array.isArray(p.defaultValue) ? p.defaultValue : []
          : p.defaultValue ?? null;
        const current = coordinator.getFormField(page, formKey, fieldName, fallback);

        const list = div().w_full().min_w(0).flex().flex_col().gap(compact ? 4 : 6);
        for (let i = 0; i < items.length; i++) {
          const item = items[i]?.props ?? {};
          const val = String(item.value ?? item.title ?? i);
          const selected = multi
            ? Array.isArray(current) && current.includes(val)
            : current === val;
          const itemDisabled = disabled || Boolean(item.disabled);

          let card = div()
            .id(`${keyId}-opt-${i}`)
            .w_full()
            .min_w(0)
            .flex()
            .flex_row()
            .items_start()
            .gap(8)
            .p(compact ? 5 : 10)
            .rounded(RADIUS.md)
            .bg(selected ? t.accent + "18" : canvasBg)
            .border_1()
            .border_color(selected ? t.accent : t.border)
            .child(
              div()
                .w(14)
                .h(14)
                .mt(2)
                .flex_none()
                .flex()
                .items_center()
                .justify_center()
                .rounded(multi ? RADIUS.sm : RADIUS.full)
                .border_1()
                .border_color(selected ? t.accent : t.muted)
                .bg(selected ? t.accent : t.surface)
                .when(selected, (el) =>
                  multi
                    ? el
                        .text_size(10)
                        .font_semibold()
                        .text_color(t.accent_foreground)
                        .child("✓")
                    : el.child(div().w(6).h(6).rounded(RADIUS.full).bg(t.accent_foreground))
                )
            )
            .child(
              div()
                .flex()
                .flex_col()
                .gap(2)
                .flex_1()
                .min_w(0)
                .child(
                  div()
                    .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
                    .font_semibold()
                    .text_color(t.foreground)
                    .child(String(item.title ?? val))
                )
                .when(Boolean(item.subtitle), (el) =>
                  el.child(
                    div()
                      .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                      .text_color(t.muted)
                      .child(String(item.subtitle))
                  )
                )
            );

          if (itemDisabled) {
            card = card.opacity(0.6);
          } else {
            card = card
              .cursor_pointer()
              .when(!selected, (el) => el.hover((s) => s.bg(t.hover)))
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click(() => {
                if (multi) {
                  const arr = Array.isArray(current) ? [...current] : [];
                  const idx = arr.indexOf(val);
                  if (idx >= 0) arr.splice(idx, 1);
                  else arr.push(val);
                  coordinator.setFormField(page.pageId, formKey, fieldName, arr);
                } else {
                  coordinator.setFormField(page.pageId, formKey, fieldName, val);
                }
              });
          }
          list.child(card);
        }
        rendered = list;
        break;
      }

      case "RadioGroup": {
        const fieldName = String(p.name ?? keyId);
        const items = Array.isArray(p.items) ? p.items : [];
        const formKey = activeFormKey || keyId;
        const sent = activeFormKey ? Boolean(page.sentMap?.get(activeFormKey)) : false;
        const disabled = controlsDisabled || sent;
        const current = coordinator.getFormField(
          page,
          formKey,
          fieldName,
          p.value ?? p.defaultValue ?? null
        );

        const list = div().w_full().min_w(0).flex().flex_col().gap(6);
        for (let i = 0; i < items.length; i++) {
          const item = items[i]?.props ?? {};
          const val = String(item.value ?? item.label ?? i);
          const selected = current === val;
          let row = div()
            .id(`${keyId}-rad-${i}`)
            .flex()
            .flex_row()
            .items_start()
            .gap(8)
            .px(10)
            .py(7)
            .rounded(RADIUS.md)
            .bg(selected ? t.accent + "18" : canvasBg)
            .border_1()
            .border_color(selected ? t.accent : t.border)
            .child(
              div()
                .w(14)
                .h(14)
                .mt(2)
                .flex_none()
                .flex()
                .items_center()
                .justify_center()
                .rounded(RADIUS.full)
                .border_1()
                .border_color(selected ? t.accent : t.muted)
                .bg(selected ? t.accent : t.surface)
                .when(selected, (el) =>
                  el.child(div().w(6).h(6).rounded(RADIUS.full).bg(t.accent_foreground))
                )
            )
            .child(
              div()
                .flex()
                .flex_col()
                .gap(1)
                .flex_1()
                .min_w(0)
                .child(
                  div()
                    .text_size(TYPE.md)
                    .font_medium()
                    .text_color(t.foreground)
                    .child(String(item.label ?? val))
                )
                .when(Boolean(item.description), (el) =>
                  el.child(
                    div()
                      .text_size(TYPE.sm)
                      .text_color(t.muted)
                      .child(String(item.description))
                  )
                )
            );
          if (disabled) {
            row = row.opacity(0.6);
          } else {
            row = row
              .cursor_pointer()
              .when(!selected, (el) => el.hover((s) => s.bg(t.hover)))
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click(() => {
                coordinator.setFormField(page.pageId, formKey, fieldName, val);
              });
          }
          list.child(row);
        }
        rendered = list;
        break;
      }

      case "CheckBoxGroup": {
        const fieldName = String(p.name ?? keyId);
        const items = Array.isArray(p.items) ? p.items : [];
        const formKey = activeFormKey || keyId;
        const sent = activeFormKey ? Boolean(page.sentMap?.get(activeFormKey)) : false;
        const disabled = controlsDisabled || sent;

        const defaults = {};
        for (const it of items) {
          if (it?.props?.name && it.props.defaultChecked) {
            defaults[it.props.name] = true;
          }
        }
        const current = coordinator.getFormField(
          page,
          formKey,
          fieldName,
          p.value ?? defaults
        );

        const list = div().w_full().min_w(0).flex().flex_col().gap(6);
        for (let i = 0; i < items.length; i++) {
          const item = items[i]?.props ?? {};
          const itemName = String(item.name ?? item.label ?? i);
          const checked = Boolean(current && current[itemName]);
          let row = div()
            .id(`${keyId}-chk-${i}`)
            .flex()
            .flex_row()
            .items_start()
            .gap(8)
            .px(10)
            .py(7)
            .rounded(RADIUS.md)
            .bg(checked ? t.accent + "18" : canvasBg)
            .border_1()
            .border_color(checked ? t.accent : t.border)
            .child(
              div()
                .w(14)
                .h(14)
                .mt(2)
                .flex_none()
                .flex()
                .items_center()
                .justify_center()
                .rounded(RADIUS.sm)
                .border_1()
                .border_color(checked ? t.accent : t.muted)
                .bg(checked ? t.accent : t.surface)
                .when(checked, (el) =>
                  el
                    .text_size(10)
                    .font_semibold()
                    .text_color(t.accent_foreground)
                    .child("✓")
                )
            )
            .child(
              div()
                .flex()
                .flex_col()
                .gap(1)
                .flex_1()
                .min_w(0)
                .child(
                  div()
                    .text_size(TYPE.md)
                    .font_medium()
                    .text_color(t.foreground)
                    .child(String(item.label ?? itemName))
                )
                .when(Boolean(item.description), (el) =>
                  el.child(
                    div()
                      .text_size(TYPE.sm)
                      .text_color(t.muted)
                      .child(String(item.description))
                  )
                )
            );
          if (disabled) {
            row = row.opacity(0.6);
          } else {
            row = row
              .cursor_pointer()
              .when(!checked, (el) => el.hover((s) => s.bg(t.hover)))
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click(() => {
                const next = { ...(current || {}), [itemName]: !checked };
                coordinator.setFormField(page.pageId, formKey, fieldName, next);
              });
          }
          list.child(row);
        }
        rendered = list;
        break;
      }

      case "Input": {
        const fieldName = String(p.name ?? keyId);
        const formKey = activeFormKey || keyId;
        if (!interactive) {
          rendered = div()
            .w_full()
            .px(8)
            .py(4)
            .rounded(RADIUS.md)
            .bg(canvasBg)
            .border_1()
            .border_color(inputBorder)
            .text_size(COMPACT_TYPE.xs)
            .text_color(t.dim)
            .child(String(p.placeholder ?? ""));
          break;
        }
        const state = coordinator.getFieldState(page, formKey, fieldName);
        if (!state) {
          rendered = div().text_size(TYPE.sm).text_color(t.muted).child(String(p.placeholder ?? ""));
          break;
        }
        rendered = div()
          .w_full()
          .min_w(0)
          .px(10)
          .py(7)
          .rounded(RADIUS.md)
          .bg(canvasBg)
          .border_1()
          .border_color(inputBorder)
          .text_size(TYPE.md)
          .text_color(t.foreground)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(Input.new(state).text_size(TYPE.md).text_color(t.foreground));
        break;
      }

      case "TextArea": {
        const fieldName = String(p.name ?? keyId);
        const formKey = activeFormKey || keyId;
        if (!interactive) {
          rendered = div()
            .w_full()
            .px(8)
            .py(4)
            .rounded(RADIUS.md)
            .bg(canvasBg)
            .border_1()
            .border_color(inputBorder)
            .text_size(COMPACT_TYPE.xs)
            .text_color(t.dim)
            .child(String(p.placeholder ?? ""));
          break;
        }
        const state = coordinator.getFieldState(page, formKey, fieldName);
        if (!state) {
          rendered = div().text_size(TYPE.sm).text_color(t.muted).child(String(p.placeholder ?? ""));
          break;
        }
        rendered = div()
          .w_full()
          .min_w(0)
          .px(10)
          .py(7)
          .rounded(RADIUS.md)
          .bg(canvasBg)
          .border_1()
          .border_color(inputBorder)
          .text_size(TYPE.md)
          .text_color(t.foreground)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(Textarea.new(state).text_size(TYPE.md).text_color(t.foreground));
        break;
      }

      // ── Buttons ──

      case "Buttons": {
        const btns = Array.isArray(p.buttons) ? p.buttons : [];
        const ctrlKey = page.analysis?.nodeToControlKey?.get(node) ?? null;
        const sent = ctrlKey ? page.sentMap?.get(ctrlKey) ?? null : null;
        const staged = ctrlKey ? page.staged?.get(ctrlKey) ?? null : null;
        const dir = p.direction === "column" ? "column" : "row";

        const wrap = div().flex().flex_col().gap(6).w_full();
        const row = div()
          .flex()
          [dir === "row" ? "flex_row" : "flex_col"]()
          .flex_wrap()
          .gap(6)
          .children(
            btns.map((b, i) =>
              renderButton(b, `${keyId}-b${i}`, {
                t,
                page,
                ctrlKey,
                sent,
                staged,
                controlsDisabled,
                interactive,
                compact,
                onPress: null,
              })
            )
          );
        wrap.child(row);

        if (interactive && sent) {
          wrap.child(div().text_size(TYPE.xs).text_color(t.done).child(`Sent: ${sent.message}`));
        } else if (interactive && staged) {
          wrap.child(
            div()
              .text_size(TYPE.xs)
              .text_color(t.accent)
              .child(`Staged: ${staged.message} (click again to unstage)`)
          );
        }
        rendered = wrap;
        break;
      }

      case "Button": {
        const ctrlKey = page.analysis?.nodeToControlKey?.get(node) ?? null;
        const sent = ctrlKey ? page.sentMap?.get(ctrlKey) ?? null : null;
        const staged = ctrlKey ? page.staged?.get(ctrlKey) ?? null : null;
        const wrap = div().flex().flex_col().gap(4);
        wrap.child(
          renderButton(node, keyId, {
            t,
            page,
            ctrlKey,
            sent,
            staged,
            controlsDisabled,
            interactive,
            compact,
            onPress: null,
          })
        );
        if (interactive && sent) {
          wrap.child(div().text_size(TYPE.xs).text_color(t.done).child(`Sent: ${sent.message}`));
        } else if (interactive && staged) {
          wrap.child(
            div()
              .text_size(TYPE.xs)
              .text_color(t.accent)
              .child(`Staged: ${staged.message} (click again to unstage)`)
          );
        }
        rendered = wrap;
        break;
      }

      default: {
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
        break;
      }
    }

    return wrapHighlight(rendered, node);
  }

  const out = renderNode(root, null);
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

function renderFormButtons(buttonsNode, keyId, ctx) {
  const p = buttonsNode?.props ?? {};
  const btns = Array.isArray(p.buttons) ? p.buttons : [];
  const dir = p.direction === "column" ? "column" : "row";
  return div()
    .flex()
    [dir === "row" ? "flex_row" : "flex_col"]()
    .flex_wrap()
    .gap(6)
    .children(
      btns.map((b, i) =>
        renderButton(b, `${keyId}-fb${i}`, {
          ...ctx,
          onPress: (act, cx) => {
            coordinator.submitForm(
              ctx.page.pageId,
              ctx.ctrlKey,
              act.label,
              act.message,
              cx
            );
          },
        })
      )
    );
}

function renderTag(text, variant, size, t) {
  const px = size === "sm" ? 6 : size === "lg" ? 10 : 8;
  const py = size === "sm" ? 2 : size === "lg" ? 4 : 3;
  const fontSize = size === "sm" ? COMPACT_TYPE.xs : size === "lg" ? TYPE.sm : TYPE.xs;
  const fg =
    variant === "danger"
      ? t.blocked
      : variant === "warning"
      ? t.working
      : variant === "success"
      ? t.done
      : variant === "info"
      ? t.accent
      : t.muted;

  return div()
    .px(px)
    .py(py)
    .rounded(RADIUS.full)
    .bg(t.raised)
    .border_1()
    .border_color(t.border)
    .text_size(fontSize)
    .text_color(fg)
    .child(text);
}

function renderButton(node, btnId, ctx) {
  const { t, page, ctrlKey, sent, staged, controlsDisabled, interactive, compact, onPress } = ctx;
  const p = node?.props ?? {};
  const act = extractButtonAction(node);
  const variant = p.variant ?? "primary";
  const isDestructive = p.type === "destructive";
  const isSelected = Boolean(staged && !onPress && staged.message === act.message);
  const isSentChoice = Boolean(sent && !onPress && sent.message === act.message);
  const disabled =
    act.kind === "open_url"
      ? !interactive || !isSafeHttpUrl(act.url)
      : controlsDisabled || Boolean(sent);

  let bg = t.raised;
  let fg = t.foreground;
  let borderColor = t.border;
  let isSolidFill = false;

  if (isSelected) {
    bg = t.accent;
    fg = t.accent_foreground;
    borderColor = t.accent;
    isSolidFill = true;
  } else if (isSentChoice) {
    bg = t.raised;
    fg = t.done;
    borderColor = t.done;
  } else if (isDestructive) {
    bg = t.blocked;
    fg = t.background;
    borderColor = t.blocked;
    isSolidFill = true;
  } else if (variant === "primary") {
    bg = t.solid;
    fg = t.solid_foreground;
    borderColor = t.solid;
    isSolidFill = true;
  } else if (variant === "tertiary") {
    bg = t.surface;
    fg = t.muted;
    borderColor = t.border;
  }

  let el = div()
    .id(btnId)
    .px(compact ? 7 : 12)
    .py(compact ? 3 : 6)
    .rounded(RADIUS.md)
    .bg(bg)
    .border_1()
    .border_color(borderColor)
    .text_size(compact ? COMPACT_TYPE.sm : TYPE.sm)
    .font_medium()
    .text_color(fg)
    .child(act.label);

  if (disabled) {
    el = el.opacity(isSentChoice ? 0.85 : 0.45);
  } else {
    el = el
      .cursor_pointer()
      .hover((s) => (isSolidFill ? s.opacity(0.9) : s.bg(t.hover)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        if (act.kind === "open_url") {
          openExternalUrl(act.url);
          return;
        }
        if (onPress) {
          onPress(act, cx);
          return;
        }
        if (!ctrlKey) return;
        coordinator.handleControlAnswer(page.pageId, ctrlKey, act.label, act.message, cx);
      });
  }

  if (interactive && !onPress && act.kind === "to_assistant" && act.message !== act.label) {
    return div()
      .flex()
      .flex_col()
      .gap(2)
      .child(el)
      .child(
        div()
          .text_size(TYPE.xs)
          .text_color(t.dim)
          .child(`→ ${act.message.length > 60 ? act.message.slice(0, 57) + "…" : act.message}`)
      );
  }
  return el;
}
