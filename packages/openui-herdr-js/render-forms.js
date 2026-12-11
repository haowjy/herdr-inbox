import { div } from "gpui-kit";
import { Input, Textarea } from "gpui-base";
import { COMPACT_TYPE, RADIUS, TYPE } from "./ui-tokens.js";
import {
  extractButtonAction,
  extractIconSpec,
  iconGlyph,
  selectablePlain,
  urlOpener,
} from "./render-shared.js";

function formatIsoDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function clampStep(val, min, max, step) {
  const clamped = Math.min(max, Math.max(min, val));
  if (!step || step <= 0) return Number(clamped.toFixed(2));
  const steps = Math.round((clamped - min) / step);
  const snapped = min + steps * step;
  return Number(Math.min(max, Math.max(min, snapped)).toFixed(4));
}

function defaultCheckedMap(items) {
  const defaults = {};
  for (const it of items) {
    if (it?.props?.name && it.props.defaultChecked) {
      defaults[it.props.name] = true;
    }
  }
  return defaults;
}

function renderChoiceRows(items, opts) {
  const {
    keyPrefix,
    t,
    disabled,
    descSize = TYPE.sm,
    getItemKey,
    isSelected,
    renderIndicator,
    onSelect,
  } = opts;

  const list = div().w_full().min_w(0).flex().flex_col().gap(8);
  for (let i = 0; i < items.length; i++) {
    const item = items[i]?.props ?? {};
    const itemKey = getItemKey(item, i);
    const active = isSelected(itemKey, item, i);
    const indicator = renderIndicator(active);
    const body = div()
      .flex()
      .flex_col()
      .gap(2)
      .flex_1()
      .min_w(0)
      .child(
        div()
          .text_size(TYPE.md)
          .text_color(t.foreground)
          .child(String(item.label ?? itemKey))
      )
      .when(Boolean(item.description), (el) =>
        el.child(
          div()
            .text_size(descSize)
            .text_color(t.muted)
            .child(String(item.description))
        )
      );

    let row = div()
      .id(`${keyPrefix}-${i}`)
      .flex()
      .flex_row()
      .items_start()
      .gap(8)
      .py(2)
      .child(indicator)
      .child(body);

    if (disabled) {
      row = row.opacity(0.55);
    } else {
      row = row
        .cursor_pointer()
        .hover((s) => s.opacity(0.88))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => onSelect(itemKey, active));
    }
    list.child(row);
  }
  return list;
}

export function renderFormNode(node, keyId, activeFormKey, ctx) {
  const {
    t,
    canvasBg,
    inputBorder,
    popoverBg,
    page,
    interactive,
    compact,
    controlsDisabled,
    renderNode,
    getUiState,
    setUiState,
    getFormField,
    setFormField,
    onFormSubmit,
    onAction,
    getTextState,
  } = ctx;
  const p = node.props ?? {};

  switch (node.typeName) {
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
      const PAGE_SIZE = 10;
      const totalPages = Math.max(1, Math.ceil(rowCount / PAGE_SIZE));
      const pageStateKey = `tblpage:${node.statementId || keyId}`;
      const rawPage = Number(getUiState(pageStateKey, 0)) || 0;
      const curPage = Math.min(totalPages - 1, Math.max(0, rawPage));
      const startRow = compact ? 0 : curPage * PAGE_SIZE;
      const endRow = compact ? rowCount : Math.min(startRow + PAGE_SIZE, rowCount);

      const table = div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .rounded(RADIUS.lg)
        .border_1()
        .border_color(t.border)
        .overflow_hidden();

      const sel = interactive && !compact;
      table.child(
        div()
          .flex()
          .flex_row()
          .w_full()
          .border_b_1()
          .border_color(t.border)
          .px(compact ? 6 : 12)
          .py(compact ? 5 : 9)
          .gap(10)
          .children(
            colData.map((c, ci) =>
              div()
                .flex_1()
                .min_w(0)
                .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                .text_color(t.muted)
                .when(c.type === "number", (el) => el.text_right())
                .child(selectablePlain(`${keyId}-th-${ci}`, c.label, sel, t.muted))
            )
          )
      );

      if (rowCount === 0) {
        table.child(
          div()
            .px(12)
            .py(10)
            .text_size(TYPE.xs)
            .text_color(t.dim)
            .child(page.isQueryLoading ? "Loading…" : "No rows")
        );
      } else {
        for (let r = startRow; r < endRow; r++) {
          const visIdx = r - startRow;
          table.child(
            div()
              .flex()
              .flex_row()
              .w_full()
              .px(compact ? 6 : 12)
              .py(compact ? 5 : 9)
              .gap(10)
              .when(visIdx % 2 === 1, (el) => el.bg(canvasBg))
              .when(r < endRow - 1, (el) => el.border_b_1().border_color(t.border))
              .children(
                colData.map((c, ci) => {
                  const cell = c.rows[r];
                  const content =
                    cell && typeof cell === "object" && cell.type === "element"
                      ? renderNode(cell, activeFormKey)
                      : div()
                          .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                          .text_color(t.foreground)
                          .when(c.type === "number", (el) => el.text_right())
                          .child(selectablePlain(`${keyId}-td-${r}-${ci}`, cell == null ? "" : String(cell), sel));
                  return div().flex_1().min_w(0).child(content);
                })
              )
          );
        }
      }

      if (compact || totalPages <= 1) return table;

      const makePageBtn = (btnId, lbl, target, isDisabled) => {
        let btn = div()
          .id(btnId)
          .w(26)
          .h(26)
          .rounded(RADIUS.md)
          .border_1()
          .border_color(t.border)
          .flex()
          .items_center()
          .justify_center()
          .text_size(TYPE.sm)
          .text_color(t.foreground)
          .child(lbl);
        if (isDisabled || !interactive) {
          btn = btn.opacity(0.35);
        } else {
          btn = btn
            .cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click(() => setUiState(pageStateKey, target));
        }
        return btn;
      };

      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(8)
        .child(table)
        .child(
          div()
            .w_full()
            .flex()
            .flex_row()
            .items_center()
            .justify_end()
            .gap(8)
            .child(makePageBtn(`${keyId}-pg-prev`, "‹", Math.max(0, curPage - 1), curPage <= 0))
            .child(div().text_size(TYPE.xs).text_color(t.muted).child(`${curPage + 1} / ${totalPages}`))
            .child(makePageBtn(`${keyId}-pg-next`, "›", Math.min(totalPages - 1, curPage + 1), curPage >= totalPages - 1))
        );
    }

    case "Col":
      return div();

    case "EditableTable": {
      const cols = Array.isArray(p.columns) ? p.columns : [];
      const rows = Array.isArray(p.data) ? p.data : [];
      const tableName = String(p.name || "Table");
      const ctrlKey = activeFormKey || page.analysis?.nodeToControlKey?.get(node) || keyId;
      const sent = page.sentMap?.get(ctrlKey) ?? null;
      const staged = page.staged?.get(ctrlKey) ?? null;
      const disabled = controlsDisabled;

      const getCellVal = (rIdx, cIdx, initial) =>
        getFormField(ctrlKey, `cell:${rIdx}:${cIdx}`, String(initial ?? ""));

      const table = div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .rounded(RADIUS.md)
        .border_1()
        .border_color(t.border)
        .overflow_hidden();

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
            cols.map((c, ci) =>
              div()
                .flex_1()
                .min_w(0)
                .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
                .font_semibold()
                .text_color(t.muted)
                .child(selectablePlain(`${keyId}-eth-${ci}`, c?.header || c?.key || `Col ${ci + 1}`, interactive && !compact, t.muted))
            )
          )
      );

      if (rows.length === 0) {
        table.child(div().px(10).py(8).text_size(TYPE.xs).text_color(t.dim).child("No rows"));
      } else {
        rows.forEach((row, rIdx) => {
          const vals = Array.isArray(row?.values) ? row.values : [];
          table.child(
            div()
              .flex()
              .flex_row()
              .items_center()
              .w_full()
              .px(compact ? 6 : 10)
              .py(compact ? 4 : 5)
              .gap(8)
              .bg(rIdx % 2 === 1 ? canvasBg : t.surface)
              .when(rIdx < rows.length - 1, (el) => el.border_b_1().border_color(t.border))
              .children(
                cols.map((col, cIdx) => {
                  const initial = vals[cIdx] ?? "";
                  const fieldKey = `cell:${rIdx}:${cIdx}`;
                  const curVal = getCellVal(rIdx, cIdx, initial);

                  if (!interactive || disabled) {
                    return div()
                      .flex_1()
                      .min_w(0)
                      .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                      .text_color(t.foreground)
                      .child(String(curVal));
                  }

                  if (col?.type === "select" && Array.isArray(col.options) && col.options.length > 0) {
                    const opts = col.options;
                    const curIdx = opts.findIndex((o) => String(o.value) === String(curVal));
                    const curOpt = curIdx >= 0 ? opts[curIdx] : opts[0];
                    return div()
                      .id(`${keyId}-et-${rIdx}-${cIdx}`)
                      .flex_1()
                      .min_w(0)
                      .px(8)
                      .py(4)
                      .rounded(RADIUS.sm)
                      .bg(t.raised)
                      .border_1()
                      .border_color(inputBorder)
                      .flex()
                      .flex_row()
                      .items_center()
                      .justify_between()
                      .gap(4)
                      .cursor_pointer()
                      .hover((s) => s.bg(t.hover).border_color(t.accent))
                      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                      .on_click(() => {
                        const nextOpt = opts[(curIdx + 1) % opts.length];
                        setFormField(ctrlKey, fieldKey, String(nextOpt.value));
                      })
                      .child(
                        div()
                          .text_size(TYPE.xs)
                          .text_color(t.foreground)
                          .truncate()
                          .child(String(curOpt?.label ?? curOpt?.value ?? ""))
                      )
                      .child(div().text_size(COMPACT_TYPE.xs).text_color(t.muted).child("▾"));
                  }

                  const state = getTextState?.(ctrlKey, fieldKey, {
                    kind: "input",
                    placeholder: String(col?.header || ""),
                    value: String(curVal),
                  });
                  if (!state) {
                    return div()
                      .flex_1()
                      .min_w(0)
                      .text_size(TYPE.sm)
                      .text_color(t.foreground)
                      .child(String(curVal));
                  }
                  return div()
                    .flex_1()
                    .min_w(0)
                    .px(6)
                    .py(4)
                    .rounded(RADIUS.sm)
                    .bg(canvasBg)
                    .border_1()
                    .border_color(inputBorder)
                    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                    .child(Input.new(state).text_size(TYPE.xs).text_color(t.foreground));
                })
              )
          );
        });
      }

      const wrap = div().w_full().min_w(0).flex().flex_col().gap(6).child(table);

      if (interactive && !activeFormKey) {
        const formatTableChanges = () => {
          const lines = [`Update ${tableName}`];
          rows.forEach((row, rIdx) => {
            const vals = Array.isArray(row?.values) ? row.values : [];
            const pairs = cols.map((col, cIdx) => {
              const k = col?.header || col?.key || `col${cIdx + 1}`;
              return `${k}=${getCellVal(rIdx, cIdx, vals[cIdx] ?? "")}`;
            });
            lines.push(`- ${row?.id ?? `row-${rIdx + 1}`}: ${pairs.join(", ")}`);
          });
          return lines.join("\n");
        };

        let saveBtn = div()
          .id(`${keyId}-et-save`)
          .flex()
          .flex_row()
          .items_center()
          .gap(5)
          .px(12)
          .py(6)
          .rounded(RADIUS.md)
          .bg(t.solid)
          [staged ? "border_2" : "border_1"]()
          .border_color(staged ? t.accent : sent ? t.done : t.solid)
          .text_size(TYPE.sm)
          .font_medium()
          .text_color(t.solid_foreground)
          .when(Boolean(staged || sent), (el) =>
            el.child(div().text_color(staged ? t.accent : t.done).font_semibold().child("✓"))
          )
          .child("Save changes");

        if (disabled) {
          saveBtn = saveBtn.opacity(0.45);
        } else {
          saveBtn = saveBtn
            .cursor_pointer()
            .hover((s) => s.opacity(0.9))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click(() => onAction?.(ctrlKey, `Save ${tableName}`, formatTableChanges()));
        }

        wrap.child(div().flex().flex_row().items_center().gap(8).child(saveBtn));
      }

      return wrap;
    }

    case "Label": {
      return div()
        .text_size(compact ? COMPACT_TYPE.sm : TYPE.sm)
        .font_medium()
        .text_color(t.foreground)
        .child(selectablePlain(`${keyId}-lbl`, p.text ?? "", interactive && !compact));
    }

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
          onFormSubmit,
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

      return box;
    }

    case "FormControl": {
      const sel = interactive && !compact;
      const col = div().w_full().min_w(0).flex().flex_col().gap(compact ? 2 : 5);
      if (p.label) {
        col.child(
          div()
            .text_size(compact ? COMPACT_TYPE.sm : TYPE.sm)
            .font_semibold()
            .text_color(t.foreground)
            .child(selectablePlain(`${keyId}-fcl`, p.label, sel))
        );
      }
      if (p.input) {
        const inp = renderNode(p.input, activeFormKey);
        if (inp) col.child(inp);
      }
      if (p.hint && !compact) {
        col.child(div().text_size(TYPE.xs).text_color(t.muted).child(selectablePlain(`${keyId}-fch`, p.hint, sel, t.muted)));
      }
      return col;
    }

    case "OptionCards": {
      const fieldName = String(p.name ?? keyId);
      const multi = p.type === "multiple";
      const items = Array.isArray(p.items) ? p.items : [];
      const formKey = activeFormKey || keyId;
      const disabled = controlsDisabled;

      const fallback = multi
        ? Array.isArray(p.defaultValue) ? p.defaultValue : []
        : p.defaultValue ?? null;
      const current = getFormField(formKey, fieldName, fallback);

      const colsPerRow = compact
        ? 1
        : items.length <= 1
        ? 1
        : items.length === 2 || items.length === 4
        ? 2
        : 3;

      const renderedCards = items.map((raw, i) => {
        const item = raw?.props ?? {};
        const val = String(item.value ?? item.title ?? i);
        const selected = multi
          ? Array.isArray(current) && current.includes(val)
          : current === val;
        const itemDisabled = disabled || Boolean(item.disabled);
        const topEl =
          item.topContent && typeof item.topContent === "object" && item.topContent.type === "element"
            ? renderNode(item.topContent, activeFormKey)
            : null;

        let card = div()
          .id(`${keyId}-opt-${i}`)
          .flex_1()
          .min_w(0)
          .flex()
          .flex_col()
          .items_start()
          .gap(compact ? 4 : 8)
          .p(compact ? 6 : 10)
          .rounded(RADIUS.lg)
          .when(selected, (el) => el.bg(t.raised))
          .border_1()
          .border_color(selected ? t.accent : t.border)
          .when(Boolean(topEl), (el) => el.child(topEl))
          .child(
            div()
              .w_full()
              .flex()
              .flex_col()
              .gap(2)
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
          card = card.opacity(0.5);
        } else {
          card = card
            .cursor_pointer()
            .when(!selected, (el) => el.hover((s) => s.border_color(t.muted)))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click(() => {
              if (multi) {
                const arr = Array.isArray(current) ? [...current] : [];
                const idx = arr.indexOf(val);
                if (idx >= 0) arr.splice(idx, 1);
                else arr.push(val);
                setFormField(formKey, fieldName, arr);
              } else {
                setFormField(formKey, fieldName, val);
              }
            });
        }
        return card;
      });

      const grid = div().w_full().min_w(0).flex().flex_col().gap(compact ? 4 : 10);
      for (let i = 0; i < renderedCards.length; i += colsPerRow) {
        grid.child(
          div()
            .w_full()
            .min_w(0)
            .flex()
            .flex_row()
            .items_stretch()
            .gap(compact ? 4 : 10)
            .children(renderedCards.slice(i, i + colsPerRow))
        );
      }
      return grid;
    }

    case "Chips": {
      const fieldName = String(p.name ?? keyId);
      const multi = p.type !== "single";
      const items = Array.isArray(p.items) ? p.items : [];
      const formKey = activeFormKey || keyId;
      const disabled = controlsDisabled;

      const fallback = multi
        ? Array.isArray(p.defaultValue)
          ? p.defaultValue
          : p.defaultValue != null
          ? [String(p.defaultValue)]
          : []
        : p.defaultValue ?? null;
      const current = getFormField(formKey, fieldName, fallback);

      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_row()
        .flex_wrap()
        .gap(compact ? 4 : 6)
        .children(
          items.map((raw, i) => {
            const item = raw?.props ?? raw ?? {};
            const val = String(item.value ?? item.label ?? i);
            const lbl = String(item.label ?? val);
            const selected = multi
              ? Array.isArray(current) && current.includes(val)
              : current === val;
            const itemDisabled = disabled || Boolean(item.disabled);
            const spec = item.icon ? extractIconSpec(item.icon) : null;
            const glyph = spec && (spec.name || spec.category) ? iconGlyph(spec.name, spec.category) : null;

            let chip = div()
              .id(`${keyId}-chip-${i}`)
              .flex()
              .flex_row()
              .items_center()
              .gap(6)
              .px(compact ? 7 : 10)
              .py(compact ? 3 : 5)
              .rounded(RADIUS.md)
              .when(selected, (el) => el.bg(t.accent + "1a"))
              .border_1()
              .border_color(selected ? t.accent : t.border)
              .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
              .font_medium()
              .text_color(t.foreground)
              .when(Boolean(glyph), (el) => el.child(div().text_size(TYPE.xs).child(glyph)))
              .child(lbl);

            if (itemDisabled) {
              chip = chip.opacity(0.5);
            } else {
              chip = chip
                .cursor_pointer()
                .hover((s) => (selected ? s.opacity(0.9) : s.bg(t.hover).border_color(t.accent)))
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click(() => {
                  if (multi) {
                    const arr = Array.isArray(current) ? [...current] : [];
                    const idx = arr.indexOf(val);
                    if (idx >= 0) arr.splice(idx, 1);
                    else arr.push(val);
                    setFormField(formKey, fieldName, arr);
                  } else {
                    setFormField(formKey, fieldName, selected ? "" : val);
                  }
                });
            }
            return chip;
          })
        );
    }

    case "Slider": {
      const fieldName = String(p.name ?? keyId);
      const formKey = activeFormKey || keyId;
      const disabled = controlsDisabled;
      const min = Number.isFinite(Number(p.min)) ? Number(p.min) : 0;
      const max = Number.isFinite(Number(p.max)) && Number(p.max) > min ? Number(p.max) : min + 100;
      const step = Number(p.step) > 0 ? Number(p.step) : p.variant === "discrete" ? 1 : (max - min) / 10;
      const rawDefault = Array.isArray(p.value)
        ? p.value[0]
        : Array.isArray(p.defaultValue)
        ? p.defaultValue[0]
        : typeof p.value === "number"
        ? p.value
        : min;
      const stored = getFormField(formKey, fieldName, [clampStep(Number(rawDefault) || min, min, max, step)]);
      const curVal = clampStep(
        Array.isArray(stored) ? Number(stored[0]) : Number(stored),
        min,
        max,
        step
      );

      const tickCount = Math.min(10, Math.max(4, Math.round((max - min) / Math.max(1e-6, step))));
      const ticks = [];
      for (let i = 0; i <= tickCount; i++) {
        const tv = clampStep(min + ((max - min) * i) / tickCount, min, max, step);
        const filled = tv <= curVal + 1e-6;
        let seg = div()
          .id(`${keyId}-sl-t${i}`)
          .flex_1()
          .h(8)
          .rounded(RADIUS.full)
          .bg(filled ? t.accent : t.raised);
        if (!disabled) {
          seg = seg
            .cursor_pointer()
            .hover((s) => s.opacity(0.85))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click(() => setFormField(formKey, fieldName, [tv]));
        }
        ticks.push(seg);
      }

      const makeStepBtn = (btnId, lbl, delta) => {
        let btn = div()
          .id(btnId)
          .w(24)
          .h(24)
          .flex_none()
          .rounded(RADIUS.sm)
          .bg(t.raised)
          .border_1()
          .border_color(t.border)
          .flex()
          .items_center()
          .justify_center()
          .text_size(TYPE.sm)
          .font_semibold()
          .text_color(t.foreground)
          .child(lbl);
        if (disabled) {
          btn = btn.opacity(0.5);
        } else {
          btn = btn
            .cursor_pointer()
            .hover((s) => s.bg(t.hover).border_color(t.accent))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click(() => setFormField(formKey, fieldName, [clampStep(curVal + delta, min, max, step)]));
        }
        return btn;
      };

      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(6)
        .child(
          div()
            .flex()
            .flex_row()
            .items_center()
            .justify_between()
            .gap(8)
            .child(
              div()
                .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                .text_color(t.foreground)
                .child(p.label ? selectablePlain(`${keyId}-sl-lbl`, p.label, interactive && !compact) : "")
            )
            .child(
              div()
                .px(8)
                .py(2)
                .rounded(RADIUS.md)
                .bg(canvasBg)
                .border_1()
                .border_color(t.border)
                .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                .font_medium()
                .text_color(t.foreground)
                .child(selectablePlain(`${keyId}-sl-val`, String(curVal), interactive && !compact))
            )
        )
        .child(
          div()
            .w_full()
            .flex()
            .flex_row()
            .items_center()
            .gap(6)
            .child(makeStepBtn(`${keyId}-sl-dec`, "−", -step))
            .child(
              div()
                .flex_1()
                .min_w(0)
                .flex()
                .flex_row()
                .items_center()
                .gap(2)
                .children(ticks)
            )
            .child(makeStepBtn(`${keyId}-sl-inc`, "+", step))
        )
        .when(!compact, (el) =>
          el.child(
            div()
              .w_full()
              .flex()
              .flex_row()
              .justify_between()
              .text_size(TYPE.xs)
              .text_color(t.muted)
              .child(String(min))
              .child(String(max))
          )
        );
    }

    case "DatePicker": {
      const fieldName = String(p.name ?? keyId);
      const formKey = activeFormKey || keyId;
      const disabled = controlsDisabled;
      const isRange = p.mode === "range";
      const initVal =
        typeof p.value === "string"
          ? p.value
          : p.value && typeof p.value === "object"
          ? [p.value.from, p.value.to].filter(Boolean).join(" to ")
          : "";
      const current = String(getFormField(formKey, fieldName, initVal) ?? "");

      if (!interactive) {
        return div()
          .w_full()
          .px(8)
          .py(5)
          .rounded(RADIUS.md)
          .bg(canvasBg)
          .border_1()
          .border_color(inputBorder)
          .text_size(COMPACT_TYPE.xs)
          .text_color(current ? t.foreground : t.dim)
          .child(current || (isRange ? "YYYY-MM-DD to YYYY-MM-DD" : "YYYY-MM-DD"));
      }

      const placeholder = isRange ? "YYYY-MM-DD to YYYY-MM-DD" : "YYYY-MM-DD";
      const state = getTextState?.(formKey, fieldName, {
        kind: "input",
        placeholder,
        value: current,
      });

      const presets = isRange
        ? [
            { lbl: "Today–+1d", val: `${formatIsoDate(0)} to ${formatIsoDate(1)}` },
            { lbl: "Next 7d", val: `${formatIsoDate(0)} to ${formatIsoDate(7)}` },
          ]
        : [
            { lbl: "Today", val: formatIsoDate(0) },
            { lbl: "+1d", val: formatIsoDate(1) },
            { lbl: "+7d", val: formatIsoDate(7) },
          ];

      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(6)
        .child(
          div()
            .w_full()
            .min_w(0)
            .flex()
            .flex_row()
            .items_center()
            .gap(8)
            .px(10)
            .py(6)
            .rounded(RADIUS.md)
            .bg(canvasBg)
            .border_1()
            .border_color(inputBorder)
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .child(div().text_size(TYPE.sm).text_color(t.muted).child("▦"))
            .child(
              div()
                .flex_1()
                .min_w(0)
                .child(
                  state
                    ? Input.new(state).text_size(TYPE.sm).text_color(t.foreground)
                    : div().text_size(TYPE.sm).text_color(t.muted).child(current || placeholder)
                )
            )
        )
        .when(!disabled, (el) =>
          el.child(
            div()
              .flex()
              .flex_row()
              .flex_wrap()
              .gap(5)
              .children(
                presets.map((pr, pi) =>
                  div()
                    .id(`${keyId}-dp-p${pi}`)
                    .px(8)
                    .py(3)
                    .rounded(RADIUS.sm)
                    .bg(current === pr.val ? t.accent + "22" : t.raised)
                    .border_1()
                    .border_color(current === pr.val ? t.accent : t.border)
                    .text_size(TYPE.xs)
                    .text_color(current === pr.val ? t.accent : t.muted)
                    .cursor_pointer()
                    .hover((s) => s.bg(t.hover).text_color(t.foreground))
                    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                    .on_click(() => {
                      state?.set_value?.(pr.val);
                      setFormField(formKey, fieldName, pr.val);
                    })
                    .child(pr.lbl)
                )
              )
          )
        );
    }

    case "RadioGroup": {
      const fieldName = String(p.name ?? keyId);
      const items = Array.isArray(p.items) ? p.items : [];
      const formKey = activeFormKey || keyId;
      const disabled = controlsDisabled;
      const current = getFormField(formKey, fieldName, p.value ?? p.defaultValue ?? null);
      return renderChoiceRows(items, {
        keyPrefix: `${keyId}-rad`,
        t,
        canvasBg,
        disabled,
        getItemKey: (item, i) => String(item.value ?? item.label ?? i),
        isSelected: (val) => current === val,
        renderIndicator: (selected) =>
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
            ),
        onSelect: (val) => setFormField(formKey, fieldName, val),
      });
    }

    case "CheckBoxGroup": {
      const fieldName = String(p.name ?? keyId);
      const items = Array.isArray(p.items) ? p.items : [];
      const formKey = activeFormKey || keyId;
      const disabled = controlsDisabled;
      const current = getFormField(formKey, fieldName, p.value ?? defaultCheckedMap(items));
      return renderChoiceRows(items, {
        keyPrefix: `${keyId}-chk`,
        t,
        canvasBg,
        disabled,
        getItemKey: (item, i) => String(item.name ?? item.label ?? i),
        isSelected: (itemName) => Boolean(current && current[itemName]),
        renderIndicator: (checked) =>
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
                .text_size(COMPACT_TYPE.xs)
                .font_semibold()
                .text_color(t.accent_foreground)
                .child("✓")
            ),
        onSelect: (itemName, checked) =>
          setFormField(formKey, fieldName, { ...(current || {}), [itemName]: !checked }),
      });
    }

    case "SwitchGroup": {
      const fieldName = String(p.name ?? keyId);
      const items = Array.isArray(p.items) ? p.items : [];
      const formKey = activeFormKey || keyId;
      const disabled = controlsDisabled;
      const current = getFormField(formKey, fieldName, p.value ?? defaultCheckedMap(items));
      return renderChoiceRows(items, {
        keyPrefix: `${keyId}-sw`,
        t,
        disabled,
        descSize: TYPE.sm,
        getItemKey: (item, i) => String(item.name ?? item.label ?? i),
        isSelected: (itemName) => Boolean(current && current[itemName]),
        renderIndicator: (on) =>
          div()
            .w(28)
            .h(16)
            .mt(2)
            .flex_none()
            .rounded(RADIUS.full)
            .bg(on ? t.accent : t.raised)
            .border_1()
            .border_color(on ? t.accent : t.border)
            .flex()
            .items_center()
            .px(2)
            [on ? "justify_end" : "justify_start"]()
            .child(div().w(10).h(10).rounded(RADIUS.full).bg(on ? t.accent_foreground : t.surface)),
        onSelect: (itemName, on) =>
          setFormField(formKey, fieldName, { ...(current || {}), [itemName]: !on }),
      });
    }

    case "Select": {
      const fieldName = String(p.name ?? keyId);
      const items = Array.isArray(p.items) ? p.items : [];
      const formKey = activeFormKey || keyId;
      const disabled = controlsDisabled;
      const current = getFormField(formKey, fieldName, p.value ?? null);
      const selectedItem = items.find((it) => String(it?.props?.value) === String(current));
      const displayLabel = selectedItem
        ? String(selectedItem.props.label ?? selectedItem.props.value)
        : String(p.placeholder ?? "Select an option…");
      const openKey = `select:${formKey}:${fieldName}`;
      const isOpen = interactive && !disabled && getUiState(openKey, false);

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
          .on_click(() => setUiState(openKey, !isOpen));
      }

      const box = div().w_full().min_w(0).flex().flex_col().gap(4).child(trigger);
      if (isOpen) {
        box.child(
          div()
            .w_full()
            .flex()
            .flex_col()
            .py(4)
            .rounded(RADIUS.md)
            .bg(popoverBg)
            .border_1()
            .border_color(t.border)
            .shadow_md()
            .overflow_hidden()
            .children(
              items.map((it, idx) => {
                const val = String(it?.props?.value ?? idx);
                const lbl = String(it?.props?.label ?? val);
                const isSel = String(current) === val;
                return div()
                  .id(`${keyId}-sel-opt-${idx}`)
                  .flex()
                  .flex_row()
                  .items_center()
                  .justify_between()
                  .gap(8)
                  .px(10)
                  .py(6)
                  .bg(isSel ? t.selected : popoverBg)
                  .hover((s) => s.bg(t.hover))
                  .text_size(TYPE.sm)
                  .text_color(t.foreground)
                  .cursor_pointer()
                  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                  .on_click(() => {
                    setFormField(formKey, fieldName, val);
                    setUiState(openKey, false);
                  })
                  .child(lbl)
                  .when(isSel, (el) => el.child(div().text_size(TYPE.xs).text_color(t.accent).child("✓")));
              })
            )
        );
      }
      return box;
    }

    case "Input":
    case "TextArea": {
      const isArea = node.typeName === "TextArea";
      const fieldName = String(p.name ?? keyId);
      const formKey = activeFormKey || keyId;
      if (!interactive) {
        return div()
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
      }
      const state = getTextState?.(formKey, fieldName, {
        kind: isArea ? "textarea" : "input",
        placeholder: p.placeholder ?? "",
        value: p.value ?? "",
        rows: p.rows ?? 3,
      });
      if (!state) {
        return div().text_size(TYPE.sm).text_color(t.muted).child(String(p.placeholder ?? ""));
      }
      const widget = isArea
        ? Textarea.new(state).text_size(TYPE.sm).text_color(t.foreground)
        : Input.new(state).text_size(TYPE.sm).text_color(t.foreground);
      return div()
        .w_full()
        .min_w(0)
        .px(10)
        .py(7)
        .rounded(RADIUS.md)
        .bg(canvasBg)
        .border_1()
        .border_color(inputBorder)
        .text_size(TYPE.sm)
        .text_color(t.foreground)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(widget);
    }

    case "Buttons": {
      const btns = Array.isArray(p.buttons) ? p.buttons : [];
      const ctrlKey = page.analysis?.nodeToControlKey?.get(node) ?? null;
      const sent = ctrlKey ? page.sentMap?.get(ctrlKey) ?? null : null;
      const staged = ctrlKey ? page.staged?.get(ctrlKey) ?? null : null;
      const dir = p.direction === "column" ? "column" : "row";

      return div()
        .w_full()
        .flex()
        [dir === "row" ? "flex_row" : "flex_col"]()
        .flex_wrap()
        .gap(8)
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
              onAction,
            })
          )
        );
    }

    case "Button": {
      const ctrlKey = page.analysis?.nodeToControlKey?.get(node) ?? null;
      const sent = ctrlKey ? page.sentMap?.get(ctrlKey) ?? null : null;
      const staged = ctrlKey ? page.staged?.get(ctrlKey) ?? null : null;
      return renderButton(node, keyId, {
        t,
        page,
        ctrlKey,
        sent,
        staged,
        controlsDisabled,
        interactive,
        compact,
        onPress: null,
        onAction,
      });
    }

    case "IconButton": {
      const ctrlKey = page.analysis?.nodeToControlKey?.get(node) ?? null;
      const sent = ctrlKey ? page.sentMap?.get(ctrlKey) ?? null : null;
      const staged = ctrlKey ? page.staged?.get(ctrlKey) ?? null : null;
      const act = extractButtonAction(node);
      const variant = p.variant ?? "secondary";
      const isDestructive = p.type === "destructive";
      const size = p.size ?? "medium";
      const isCircle = p.shape === "circle";
      const dimPx =
        size === "extra-small" ? 28 : size === "small" ? 32 : size === "large" ? 40 : 36;
      const fontSize =
        size === "extra-small" ? TYPE.xs : size === "large" ? TYPE.lg : TYPE.sm;
      const isSelected = Boolean(staged && staged.message === act.message);
      const isSentChoice = Boolean(sent && sent.message === act.message);
      const openUrl = act.kind === "open_url" ? urlOpener(act.url) : null;
      const disabled =
        act.kind === "open_url"
          ? !interactive || !openUrl
          : controlsDisabled;

      let bg = null;
      let fg = t.foreground;
      let borderColor = t.border;
      let isSolidFill = false;

      if (isDestructive) {
        if (variant === "primary") {
          bg = t.blocked;
          fg = t.accent_foreground;
          borderColor = t.blocked;
          isSolidFill = true;
        } else if (variant === "secondary") {
          bg = t.blocked + "10";
          fg = t.blocked;
          borderColor = t.blocked + "55";
        } else {
          bg = null;
          fg = t.blocked;
          borderColor = "#00000000";
        }
      } else if (variant === "primary") {
        bg = t.solid;
        fg = t.solid_foreground;
        borderColor = t.solid;
        isSolidFill = true;
      } else if (variant === "tertiary") {
        bg = null;
        fg = t.foreground;
        borderColor = "#00000000";
      }

      if (isSelected) {
        borderColor = t.accent;
        if (!isSolidFill) bg = t.accent + "14";
      } else if (isSentChoice) {
        borderColor = t.done;
      }

      const spec = extractIconSpec(p.icon);
      const glyph = iconGlyph(spec.name, spec.category);

      let btn = div()
        .id(`${keyId}-ibtn`)
        .w(dimPx)
        .h(dimPx)
        .flex_none()
        .rounded(isCircle ? RADIUS.full : RADIUS.md)
        .when(Boolean(bg), (el) => el.bg(bg))
        [isSelected ? "border_2" : "border_1"]()
        .border_color(borderColor)
        .flex()
        .items_center()
        .justify_center()
        .text_size(fontSize)
        .font_semibold()
        .text_color(fg)
        .child(glyph);

      if (disabled) {
        btn = btn.opacity(isSentChoice ? 0.85 : 0.45);
      } else {
        btn = btn
          .cursor_pointer()
          .hover((s) => (isSolidFill ? s.opacity(0.9) : s.bg(t.hover)))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => {
            if (act.kind === "open_url") {
              openUrl(cx);
              return;
            }
            if (!ctrlKey) return;
            onAction?.(ctrlKey, act.label, act.message);
          });
      }
      return btn;
    }

    case "OptionCard":
    case "ChipItem":
    case "RadioItem":
    case "CheckBoxItem":
    case "SwitchItem":
    case "SelectItem":
      return div();

    default:
      return null;
  }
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
          onPress: (act) => {
            ctx.onFormSubmit?.(ctx.ctrlKey, act.label, act.message);
          },
        })
      )
    );
}

function renderButton(node, btnId, ctx) {
  const { t, ctrlKey, sent, staged, controlsDisabled, interactive, compact, onPress } = ctx;
  const p = node?.props ?? {};
  const act = extractButtonAction(node);
  const variant = p.variant ?? "primary";
  const isDestructive = p.type === "destructive";
  const size = p.size ?? "medium";
  const isSelected = Boolean(
    staged && (onPress ? true : staged.message === act.message)
  );
  const isSentChoice = Boolean(
    !isSelected && sent && (onPress ? true : sent.message === act.message)
  );
  const openUrl = act.kind === "open_url" ? urlOpener(act.url) : null;
  const disabled =
    act.kind === "open_url"
      ? !interactive || !openUrl
      : controlsDisabled;

  let bg = null;
  let fg = t.foreground;
  let borderColor = t.border;
  let isSolidFill = false;

  if (isDestructive) {
    if (variant === "primary") {
      bg = t.blocked;
      fg = t.accent_foreground;
      borderColor = t.blocked;
      isSolidFill = true;
    } else if (variant === "secondary") {
      bg = t.blocked + "10";
      fg = t.blocked;
      borderColor = t.blocked + "55";
    } else {
      bg = null;
      fg = t.blocked;
      borderColor = "#00000000";
    }
  } else if (variant === "primary") {
    bg = t.solid;
    fg = t.solid_foreground;
    borderColor = t.solid;
    isSolidFill = true;
  } else if (variant === "tertiary") {
    bg = null;
    fg = t.foreground;
    borderColor = "#00000000";
  }

  // Layer staged/sent state on top of the React variant without colliding with primary's solid fill.
  if (isSelected) {
    borderColor = t.accent;
    if (!isSolidFill) bg = t.accent + "14";
  } else if (isSentChoice) {
    borderColor = t.done;
  }

  const px = compact
    ? 7
    : size === "extra-small"
    ? 8
    : size === "small"
    ? 10
    : size === "large"
    ? 14
    : 12;
  const py = compact
    ? 3
    : size === "extra-small"
    ? 4
    : size === "small"
    ? 5
    : size === "large"
    ? 8
    : 6;
  const fontSize = compact
    ? COMPACT_TYPE.sm
    : size === "extra-small" || size === "small"
    ? TYPE.xs
    : TYPE.sm;

  let el = div()
    .id(btnId)
    .flex()
    .flex_row()
    .items_center()
    .gap(5)
    .px(px)
    .py(py)
    .rounded(RADIUS.md)
    .when(Boolean(bg), (b) => b.bg(bg))
    [isSelected ? "border_2" : "border_1"]()
    .border_color(borderColor)
    .text_size(fontSize)
    .font_medium()
    .text_color(fg)
    .when(isSelected, (b) =>
      b.child(div().text_color(isSolidFill ? fg : t.accent).font_semibold().child("✓"))
    )
    .when(isSentChoice, (b) =>
      b.child(div().text_color(t.done).font_semibold().child("✓"))
    )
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
          openUrl(cx);
          return;
        }
        if (onPress) {
          onPress(act, cx);
          return;
        }
        if (!ctrlKey) return;
        ctx.onAction?.(ctrlKey, act.label, act.message);
      });
  }

  return el;
}
