import { div } from "gpui-kit";
import {
  Button as BaseButton,
  Checkbox as BaseCheckbox,
  Input,
  Popup,
  Radio as BaseRadio,
  Textarea,
} from "gpui-base";
import { COMPACT_TYPE, RADIUS, TYPE } from "./ui-tokens.js";
import {
  extractButtonAction,
  extractIconSpec,
  isSafeHttpUrl,
  renderLucideIcon,
  selectablePlain,
  urlOpener,
} from "./render-shared.js";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

// When a popup trigger is clicked while its popup is open, the popup's
// on_mouse_down_out closes it on mouse-down before the trigger's on_click
// fires on mouse-up. Tracking openKey across that single press prevents
// on_click from immediately re-opening the popup.
const suppressNextTriggerClick = new Set();

function noteTriggerMouseDown(openKey, isOpen) {
  if (isOpen) suppressNextTriggerClick.add(openKey);
  else suppressNextTriggerClick.delete(openKey);
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function formatIsoDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseIsoDate(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str ?? "").trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { year: y, month: mo, day: d, iso: `${m[1]}-${m[2]}-${m[3]}` };
}

function parseDateRange(str) {
  const s = String(str ?? "").trim();
  if (!s) return { from: null, to: null };
  const parts = s.split(/\s+to\s+/i);
  const from = parseIsoDate(parts[0])?.iso ?? null;
  const to = parts.length > 1 ? parseIsoDate(parts[1])?.iso ?? null : null;
  return { from, to };
}

function formatHumanDate(iso) {
  const p = parseIsoDate(iso);
  if (!p) return "";
  return `${MONTH_SHORT[p.month - 1]} ${p.day}, ${p.year}`;
}

function formatHumanDateValue(raw, isRange) {
  if (!raw) return "";
  if (!isRange) return formatHumanDate(raw) || raw;
  const { from, to } = parseDateRange(raw);
  if (!from) return "";
  if (!to || from === to) return formatHumanDate(from);
  return `${formatHumanDate(from)} - ${formatHumanDate(to)}`;
}

function addDaysIso(iso, deltaDays) {
  const p = parseIsoDate(iso);
  if (!p) return iso;
  const d = new Date(p.year, p.month - 1, p.day + deltaDays);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function buildCalendarWeeks(year, month1) {
  const firstDow = new Date(year, month1 - 1, 1).getDay();
  const daysInMonth = new Date(year, month1, 0).getDate();

  const cells = [];
  for (let i = 0; i < firstDow; i++) {
    cells.push({ day: null, inMonth: false, iso: null });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({
      day,
      inMonth: true,
      iso: `${year}-${pad2(month1)}-${pad2(day)}`,
    });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ day: null, inMonth: false, iso: null });
  }
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }
  return weeks;
}

function formatCompactNumber(num) {
  if (num == null || !Number.isFinite(num)) return "";
  if (Math.abs(num) >= 1000) {
    try {
      return new Intl.NumberFormat("en-US", {
        notation: "compact",
        compactDisplay: "short",
      })
        .format(num)
        .toLowerCase();
    } catch {
      return `${Number((num / 1000).toFixed(1))}k`;
    }
  }
  return String(num);
}

function clampStep(val, min, max, step) {
  const clamped = Math.min(max, Math.max(min, val));
  if (!step || step <= 0) return Number(clamped.toFixed(2));
  const steps = Math.round((clamped - min) / step);
  const snapped = min + steps * step;
  return Number(Math.min(max, Math.max(min, snapped)).toFixed(4));
}

// Mirrors React's getRowConfiguration: splits `n` items into rows of at most
// `maxPerRow` (1, 2, or 3) so a 3-column grid never ends with a lone card.
function getRowConfiguration(n, maxPerRow) {
  if (n <= 0) return [];
  if (n === 1) return [1];
  if (maxPerRow <= 1) return Array(n).fill(1);
  if (maxPerRow === 2) {
    const res = Array(Math.floor(n / 2)).fill(2);
    if (n % 2) res.push(1);
    return res;
  }
  if (n % 3 === 0) return Array(n / 3).fill(3);
  if (n % 3 === 2) {
    const threes = Math.floor(n / 3);
    const res = Array(threes).fill(3);
    res.splice(Math.ceil(res.length / 2), 0, 2);
    return res;
  }
  const threes = Math.floor((n - 4) / 3);
  return [...Array(threes).fill(3), 2, 2];
}

// Accepts either string or array defaults in both single and multiple modes.
function normalizeSelection(raw, multi) {
  if (multi) {
    if (Array.isArray(raw)) return raw.map(String);
    if (raw != null && raw !== "") return [String(raw)];
    return [];
  }
  if (Array.isArray(raw)) return raw.length > 0 ? String(raw[0]) : null;
  return raw != null && raw !== "" ? String(raw) : null;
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

function validateFieldValue(value, rules) {
  if (!rules || typeof rules !== "object") return null;

  const isEmpty =
    value == null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0) ||
    (typeof value === "object" && !Array.isArray(value) && !Object.values(value).some(Boolean));

  if (rules.required && isEmpty) {
    return typeof rules.required === "string" ? rules.required : "This field is required";
  }
  if (isEmpty) return null;

  const str = Array.isArray(value) ? value.join(", ") : String(value).trim();

  if (typeof rules.minLength === "number" && str.length < rules.minLength) {
    return `Must be at least ${rules.minLength} characters`;
  }
  if (typeof rules.maxLength === "number" && str.length > rules.maxLength) {
    return `Must be at most ${rules.maxLength} characters`;
  }
  if (rules.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str)) {
    return "Please enter a valid email address";
  }
  if (rules.url && !isSafeHttpUrl(str)) {
    return "Please enter a valid URL";
  }
  if (rules.numeric && !/^-?\d+(\.\d+)?$/.test(str)) {
    return "Must be a valid number";
  }
  if (typeof rules.min === "number") {
    const num = Array.isArray(value) ? Number(value[0]) : Number(str);
    if (Number.isFinite(num) && num < rules.min) {
      return `Must be at least ${rules.min}`;
    }
  }
  if (typeof rules.max === "number") {
    const num = Array.isArray(value) ? Number(value[0]) : Number(str);
    if (Number.isFinite(num) && num > rules.max) {
      return `Must be at most ${rules.max}`;
    }
  }
  if (typeof rules.pattern === "string" && rules.pattern) {
    try {
      if (!new RegExp(rules.pattern).test(str)) {
        return "Invalid format";
      }
    } catch {
      // Ignore malformed regex from model output
    }
  }
  return null;
}

function readControlFieldValue(inputNode, formKey, ctx) {
  const ip = inputNode?.props ?? {};
  const fieldName = ip.name ? String(ip.name) : null;
  if (!fieldName) return { fieldName: null, value: undefined };

  if (inputNode.typeName === "Input" || inputNode.typeName === "TextArea") {
    const st = ctx.getTextState?.(formKey, fieldName, {
      kind: inputNode.typeName === "TextArea" ? "textarea" : "input",
      placeholder: ip.placeholder ?? "",
      value: ip.value ?? "",
      rows: ip.rows ?? 3,
    });
    const textVal = st?.value?.() ?? ctx.getFormField(formKey, fieldName, ip.value ?? "");
    return { fieldName, value: textVal };
  }

  let fallback = ip.value ?? ip.defaultValue ?? null;
  if (inputNode.typeName === "CheckBoxGroup" || inputNode.typeName === "SwitchGroup") {
    fallback = ip.value ?? defaultCheckedMap(Array.isArray(ip.items) ? ip.items : []);
  }
  return { fieldName, value: ctx.getFormField(formKey, fieldName, fallback) };
}

function applyGroupVariant(el, variant, t, canvasBg, compact) {
  if (variant === "card") {
    return el
      .p(compact ? 6 : 12)
      .rounded(RADIUS.lg)
      .border_1()
      .border_color(t.border);
  }
  if (variant === "sunk") {
    return el
      .p(compact ? 6 : 12)
      .rounded(RADIUS.lg)
      .bg(canvasBg)
      .border_1()
      .border_color(t.border);
  }
  return el;
}

function renderChoiceRows(items, opts) {
  const {
    focusable,
    getFocusHandle,
    keyPrefix,
    kind,
    variant,
    t,
    canvasBg,
    disabled,
    compact,
    descSize = TYPE.sm,
    getItemKey,
    isSelected,
    renderIndicator,
    onSelect,
  } = opts;

  let list = div().w_full().min_w(0).flex().flex_col().gap(compact ? 6 : 8);
  list = applyGroupVariant(list, variant, t, canvasBg, compact);

  const enabledKeys = items
    .map((it, idx) => ({
      idx,
      key: getItemKey(it?.props ?? {}, idx),
      disabled: disabled || Boolean(it?.props?.disabled),
    }))
    .filter((entry) => !entry.disabled);

  const checkedIdx = items.findIndex((it, i) =>
    isSelected(getItemKey(it?.props ?? {}, i), it?.props ?? {}, i)
  );
  const radioTabIdx = checkedIdx >= 0 ? checkedIdx : enabledKeys[0]?.idx ?? -1;
  for (let i = 0; i < items.length; i++) {
    const item = items[i]?.props ?? {};
    const itemKey = getItemKey(item, i);
    const active = isSelected(itemKey, item, i);
    const itemDisabled = disabled || Boolean(item.disabled);
    const indicator = renderIndicator(active, itemDisabled);
    const body = div()
      .flex()
      .flex_col()
      .gap(2)
      .flex_1()
      .min_w(0)
      .child(
        div()
          .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
          .text_color(itemDisabled ? t.dim : t.foreground)
          .child(String(item.label ?? itemKey))
      )
      .when(Boolean(item.description), (el) =>
        el.child(
          div()
            .text_size(compact ? COMPACT_TYPE.xs : descSize)
            .text_color(itemDisabled ? t.dim : t.muted)
            .child(String(item.description))
        )
      );

    let row;
    if (kind === "radio") {
      row = BaseRadio.new(`${keyPrefix}-${i}`)
        .checked(active)
        .disabled(itemDisabled);
    } else if (kind === "checkbox") {
      row = BaseCheckbox.new(`${keyPrefix}-${i}`)
        .checked(active)
        .disabled(itemDisabled);
    } else {
      row = BaseButton.new(`${keyPrefix}-${i}`).disabled(itemDisabled);
    }

    row = row
      .w_full()
      .flex()
      .flex_row()
      .items_start()
      .gap(8)
      .py(2)
      .px(2)
      .rounded(RADIUS.sm)
      .border_1()
      .border_color("#00000000")
      .child(indicator)
      .child(body);

    if (itemDisabled) {
      row = row.opacity(0.55).cursor_not_allowed();
    } else {
      row = row
        .map((el) => focusable(el, `${keyPrefix}-${i}`))
        // A radio group is one Tab stop, as in React: the checked radio (or the
        // first enabled one when none is) takes it, and arrows move within.
        .when(kind === "radio" && i !== radioTabIdx, (el) => el.tab_stop(false))
        .cursor_pointer()
        .when(kind !== "checkbox", (el) => el.hover((s) => s.bg(t.hover)).active((s) => s.bg(t.selected)))
        .focus((s) => s.border_color(t.accent));

      if (kind === "radio" || kind === "checkbox") {
        row = row.on_change(() => onSelect(itemKey, active));
        // A checked Radio reports no change when clicked again, so clicking a
        // preselected (recommended) option would do nothing. Treat that click
        // as choosing it, so it stages like any other pick.
        if (kind === "radio" && active) row = row.on_mouse_up("left", () => onSelect(itemKey, active));
      } else {
        row = row.on_click(() => onSelect(itemKey, active));
      }

      if (kind === "radio" && enabledKeys.length > 1) {
        row = row.on_key_down((e, cx) => {
          const k = e.key;
          if (k === "down" || k === "right" || k === "up" || k === "left") {
            const curPos = enabledKeys.findIndex((entry) => entry.key === itemKey);
            if (curPos < 0) return;
            const delta = k === "down" || k === "right" ? 1 : -1;
            const next = enabledKeys[(curPos + delta + enabledKeys.length) % enabledKeys.length];
            onSelect(next.key, false);
            getFocusHandle(`${keyPrefix}-${next.idx}`)?.focus();
            cx.stop_propagation();
          }
        });
      }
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
    focusable,
  } = ctx;
  const p = node.props ?? {};

  const getFieldError = (formKey, fieldName) => {
    if (!formKey || !fieldName) return null;
    const errs = getUiState(`formerr:${formKey}`, null);
    return errs && typeof errs === "object" ? errs[fieldName] ?? null : null;
  };

  const clearFieldError = (formKey, fieldName) => {
    if (!formKey || !fieldName) return;
    const errs = getUiState(`formerr:${formKey}`, null);
    if (errs && errs[fieldName]) {
      const next = { ...errs };
      delete next[fieldName];
      setUiState(`formerr:${formKey}`, next);
    }
  };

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
      const endRow = Math.min(startRow + PAGE_SIZE, rowCount);
      const isWide = !compact && colData.length > 5;
      const minTableW = isWide ? colData.length * 124 : null;

      const inner = div()
        .flex()
        .flex_col()
        .when(minTableW != null, (el) => el.min_w(minTableW).w_full())
        .when(minTableW == null, (el) => el.w_full().min_w(0));

      const sel = interactive && !compact;
      inner.child(
        div()
          .flex()
          .flex_row()
          .w_full()
          .border_b_1()
          .border_color(t.border)
          .px(compact ? 6 : 12)
          .py(compact ? 5 : 10)
          .gap(10)
          .children(
            colData.map((c, ci) =>
              div()
                .flex_1()
                .min_w(isWide ? 108 : 0)
                .flex()
                .flex_row()
                .items_center()
                .when(c.type === "number", (el) => el.justify_end())
                .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                .text_color(t.muted)
                .child(selectablePlain(`${keyId}-th-${ci}`, c.label, sel, t.muted))
            )
          )
      );

      if (rowCount === 0) {
        inner.child(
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
          inner.child(
            div()
              .flex()
              .flex_row()
              .w_full()
              .px(compact ? 6 : 12)
              .py(compact ? 5 : 10)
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
                          .w_full()
                          .flex()
                          .flex_row()
                          .items_center()
                          .when(c.type === "number", (el) => el.justify_end())
                          .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                          .text_color(t.foreground)
                          .child(
                            selectablePlain(
                              `${keyId}-td-${r}-${ci}`,
                              cell == null ? "" : String(cell),
                              sel
                            )
                          );
                  return div().flex_1().min_w(isWide ? 108 : 0).child(content);
                })
              )
          );
        }
      }

      const table = div()
        .id(`${keyId}-tbl-wrap`)
        .w_full()
        .min_w(0)
        .rounded(RADIUS.lg)
        .border_1()
        .border_color(t.border)
        .when(isWide, (el) => el.overflow_x_scrollbar())
        .when(!isWide, (el) => el.overflow_hidden())
        .child(inner);

      if (compact || totalPages <= 1) return table;

      const makePageBtn = (btnId, lbl, target, isDisabled, tip) => {
        let btn = BaseButton.new(btnId)
          .w(28)
          .h(28)
          .rounded(RADIUS.md)
          .border_1()
          .border_color(t.border)
          .flex()
          .items_center()
          .justify_center()
          .text_size(TYPE.sm)
          .text_color(t.foreground)
          .disabled(isDisabled || !interactive)
          .child(lbl);
        if (isDisabled || !interactive) {
          btn = btn.opacity(0.35).cursor_not_allowed();
        } else {
          btn = btn
            .map((el) => focusable(el, btnId))
            .tooltip(tip)
            .cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .active((s) => s.bg(t.selected))
            .focus((s) => s.border_color(t.accent))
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
            .child(makePageBtn(`${keyId}-pg-prev`, "‹", Math.max(0, curPage - 1), curPage <= 0, "Previous page"))
            .child(div().text_size(TYPE.xs).text_color(t.muted).child(`${curPage + 1} / ${totalPages}`))
            .child(
              makePageBtn(
                `${keyId}-pg-next`,
                "›",
                Math.min(totalPages - 1, curPage + 1),
                curPage >= totalPages - 1,
                "Next page"
              )
            )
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
      const editKey = `etedit:${ctrlKey}`;
      const editingCell = interactive && !disabled ? getUiState(editKey, null) : null;

      const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const formatShortDate = (raw) => {
        const parsed = parseIsoDate(String(raw ?? ""));
        if (!parsed) return String(raw ?? "");
        return `${SHORT_MONTHS[parsed.month - 1]} ${parsed.day}, ${parsed.year}`;
      };
      const headerIconName = (type) => {
        switch (type) {
          case "url":
            return "link";
          case "date-single":
            return "calendar-days";
          case "select":
            return "list";
          default:
            return "type";
        }
      };

      const isTextLikeCol = (col) => col?.type !== "select" && col?.type !== "date-single";

      const getCellVal = (rIdx, cIdx, initial) => {
        const fieldKey = `cell:${rIdx}:${cIdx}`;
        const col = cols[cIdx];
        if (interactive && !disabled && isTextLikeCol(col)) {
          const st = getTextState?.(ctrlKey, fieldKey, {
            kind: "input",
            placeholder: String(col?.header || ""),
            value: String(getFormField(ctrlKey, fieldKey, String(initial ?? ""))),
            numeric: col?.type === "number",
          });
          if (st?.value) return String(st.value());
        }
        return String(getFormField(ctrlKey, fieldKey, String(initial ?? "")));
      };

      let changeCount = 0;
      for (let rIdx = 0; rIdx < rows.length; rIdx++) {
        const vals = Array.isArray(rows[rIdx]?.values) ? rows[rIdx].values : [];
        for (let cIdx = 0; cIdx < cols.length; cIdx++) {
          const initial = String(vals[cIdx] ?? "");
          if (getCellVal(rIdx, cIdx, initial) !== initial) changeCount++;
        }
      }

      const isWide = !compact && (cols.length > 4 || cols.some((c) => Number(c?.width) > 0));
      const totalCustomWidth = cols.reduce((acc, c) => acc + (Number(c?.width) > 0 ? Number(c.width) : 140), 0);

      const inner = div()
        .flex()
        .flex_col()
        .when(isWide, (el) => el.min_w(totalCustomWidth).w_full())
        .when(!isWide, (el) => el.w_full().min_w(0));

      const applyColSize = (el, col) => {
        const w = Number(col?.width);
        if (!compact && Number.isFinite(w) && w > 0) return el.w(w).flex_none();
        return el.flex_1().min_w(isWide ? 120 : 0);
      };

      inner.child(
        div()
          .flex()
          .flex_row()
          .w_full()
          .bg(t.raised)
          .border_b_1()
          .border_color(t.border)
          .children(
            cols.map((c, ci) =>
              applyColSize(
                div()
                  .flex()
                  .flex_row()
                  .items_center()
                  .gap(6)
                  .px(compact ? 6 : 10)
                  .py(compact ? 5 : 8)
                  .when(ci < cols.length - 1, (el) => el.border_r_1().border_color(t.border))
                  .when(c?.type === "number", (el) => el.justify_end())
                  .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
                  .font_semibold()
                  .text_color(t.muted)
                  .child(renderLucideIcon(headerIconName(c?.type), { size: 13, color: t.muted }))
                  .child(
                    selectablePlain(
                      `${keyId}-eth-${ci}`,
                      c?.header || c?.key || `Col ${ci + 1}`,
                      interactive && !compact,
                      t.muted,
                      { bold: true }
                    )
                  ),
                c
              )
            )
          )
      );

      if (rows.length === 0) {
        inner.child(div().px(10).py(8).text_size(TYPE.xs).text_color(t.dim).child("No rows"));
      } else {
        rows.forEach((row, rIdx) => {
          const vals = Array.isArray(row?.values) ? row.values : [];
          inner.child(
            div()
              .flex()
              .flex_row()
              .items_stretch()
              .w_full()
              .bg(t.surface)
              .when(rIdx < rows.length - 1, (el) => el.border_b_1().border_color(t.border))
              .children(
                cols.map((col, cIdx) => {
                  const initial = vals[cIdx] ?? "";
                  const fieldKey = `cell:${rIdx}:${cIdx}`;
                  const cellTag = `${rIdx}:${cIdx}`;
                  const curVal = getCellVal(rIdx, cIdx, initial);
                  const isLastCol = cIdx === cols.length - 1;

                  const wrapCell = (content) =>
                    applyColSize(
                      div()
                        .min_h(compact ? 26 : 36)
                        .flex()
                        .flex_row()
                        .items_center()
                        .when(!isLastCol, (el) => el.border_r_1().border_color(t.border))
                        .child(content),
                      col
                    );

                  if (!interactive || disabled) {
                    const displayStr = col?.type === "date-single" ? formatShortDate(curVal) : String(curVal);
                    return wrapCell(
                      div()
                        .w_full()
                        .min_w(0)
                        .px(compact ? 6 : 10)
                        .py(compact ? 4 : 7)
                        .flex()
                        .flex_row()
                        .items_center()
                        .when(col?.type === "number", (el) => el.justify_end())
                        .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                        .text_color(t.foreground)
                        .truncate()
                        .child(displayStr)
                    );
                  }

                  if (col?.type === "select" && Array.isArray(col.options) && col.options.length > 0) {
                    const opts = col.options;
                    const curIdx = opts.findIndex((o) => String(o.value) === String(curVal));
                    const curOpt = curIdx >= 0 ? opts[curIdx] : opts[0];
                    const cellOpenKey = `etsel:${ctrlKey}:${rIdx}:${cIdx}`;
                    const cellOpen = Boolean(getUiState(cellOpenKey, false));

                    const cellTrigger = BaseButton.new(`${keyId}-et-${rIdx}-${cIdx}`)
                      .w_full()
                      .h_full()
                      .px(10)
                      .py(7)
                      .bg(cellOpen ? t.hover : t.surface)
                      .when(cellOpen, (el) => el.border_1().border_color(t.accent))
                      .flex()
                      .flex_row()
                      .items_center()
                      .justify_between()
                      .gap(4)
                      .map((el) =>
                        focusable(el, `${keyId}-et-${rIdx}-${cIdx}`, {
                          onMouseDown: () => noteTriggerMouseDown(cellOpenKey, cellOpen),
                        })
                      )
                      .cursor_pointer()
                      .hover((s) => s.bg(t.hover))
                      .focus((s) => s.border_1().border_color(t.accent))
                      .on_click(() => {
                        if (suppressNextTriggerClick.delete(cellOpenKey)) return;
                        setUiState(editKey, null);
                        setUiState(cellOpenKey, !cellOpen);
                      })
                      .on_key_down((e, cx) => {
                        if (e.key === "escape" && cellOpen) {
                          setUiState(cellOpenKey, false);
                          cx.stop_propagation();
                        }
                      })
                      .child(
                        div()
                          .text_size(TYPE.sm)
                          .text_color(t.foreground)
                          .truncate()
                          .child(String(curOpt?.label ?? curOpt?.value ?? ""))
                      )
                      .child(renderLucideIcon(cellOpen ? "chevron-up" : "chevron-down", { size: 12, color: t.muted }));

                    const cellMenu = div()
                      .min_w(140)
                      .max_h(220)
                      .overflow_y_scroll()
                      .flex()
                      .flex_col()
                      .py(4)
                      .rounded(RADIUS.md)
                      .bg(popoverBg)
                      .border_1()
                      .border_color(t.border)
                      .shadow_md()
                      .on_mouse_down_out(() => setUiState(cellOpenKey, false))
                      .children(
                        opts.map((o, oi) => {
                          const isSel = String(o.value) === String(curVal);
                          return div()
                            .id(`${keyId}-et-${rIdx}-${cIdx}-o${oi}`)
                            .flex()
                            .flex_row()
                            .items_center()
                            .justify_between()
                            .gap(8)
                            .px(10)
                            .py(5)
                            .bg(isSel ? t.selected : popoverBg)
                            .hover((s) => s.bg(t.hover))
                            .text_size(TYPE.xs)
                            .text_color(t.foreground)
                            .cursor_pointer()
                            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                            .on_click(() => {
                              setFormField(ctrlKey, fieldKey, String(o.value));
                              setUiState(cellOpenKey, false);
                            })
                            .child(String(o.label ?? o.value))
                            .when(isSel, (el) => el.child(renderLucideIcon("check", { size: 12, color: t.accent })));
                        })
                      );

                    return wrapCell(
                      div()
                        .w_full()
                        .h_full()
                        .child(
                          Popup.new(`${keyId}-et-pop-${rIdx}-${cIdx}`, cellTrigger)
                            .anchor("top_left")
                            .when(cellOpen, (el) => el.content(cellMenu))
                        )
                    );
                  }

                  if (col?.type === "date-single") {
                    const cellOpenKey = `etdp:${ctrlKey}:${rIdx}:${cIdx}`;
                    const viewKey = `etdpv:${ctrlKey}:${rIdx}:${cIdx}`;
                    const cellOpen = Boolean(getUiState(cellOpenKey, false));
                    const todayParsed = parseIsoDate(formatIsoDate(0));
                    const curParsed = parseIsoDate(curVal);
                    const anchor = curParsed || todayParsed;
                    const viewYM = getUiState(viewKey, { year: anchor.year, month: anchor.month });
                    const viewYear = viewYM?.year ?? anchor.year;
                    const viewMonth = viewYM?.month ?? anchor.month;
                    const stepMonth = (delta) => {
                      const d = new Date(viewYear, viewMonth - 1 + delta, 1);
                      setUiState(viewKey, { year: d.getFullYear(), month: d.getMonth() + 1 });
                    };

                    const dateTrigger = BaseButton.new(`${keyId}-et-${rIdx}-${cIdx}`)
                      .w_full()
                      .h_full()
                      .px(10)
                      .py(7)
                      .bg(cellOpen ? t.hover : t.surface)
                      .when(cellOpen, (el) => el.border_1().border_color(t.accent))
                      .flex()
                      .flex_row()
                      .items_center()
                      .justify_between()
                      .gap(6)
                      .map((el) =>
                        focusable(el, `${keyId}-et-${rIdx}-${cIdx}`, {
                          onMouseDown: () => noteTriggerMouseDown(cellOpenKey, cellOpen),
                        })
                      )
                      .cursor_pointer()
                      .hover((s) => s.bg(t.hover))
                      .focus((s) => s.border_1().border_color(t.accent))
                      .on_click(() => {
                        if (suppressNextTriggerClick.delete(cellOpenKey)) return;
                        setUiState(editKey, null);
                        setUiState(cellOpenKey, !cellOpen);
                      })
                      .on_key_down((e, cx) => {
                        if (e.key === "escape" && cellOpen) {
                          setUiState(cellOpenKey, false);
                          cx.stop_propagation();
                        }
                      })
                      .child(
                        div()
                          .text_size(TYPE.sm)
                          .text_color(curVal ? t.foreground : t.dim)
                          .truncate()
                          .child(curVal ? formatShortDate(curVal) : "—")
                      );

                    const weeks = cellOpen ? buildCalendarWeeks(viewYear, viewMonth) : [];
                    const datePop = div()
                      .w(248)
                      .p(10)
                      .rounded(RADIUS.lg)
                      .bg(popoverBg)
                      .border_1()
                      .border_color(t.border)
                      .shadow_md()
                      .flex()
                      .flex_col()
                      .gap(6)
                      .on_mouse_down_out(() => setUiState(cellOpenKey, false))
                      .child(
                        div()
                          .flex()
                          .flex_row()
                          .items_center()
                          .justify_between()
                          .child(
                            BaseButton.new(`${keyId}-etdp-p-${rIdx}-${cIdx}`)
                              .w(24)
                              .h(24)
                              .rounded(RADIUS.sm)
                              .flex()
                              .items_center()
                              .justify_center()
                              .cursor_pointer()
                              .hover((s) => s.bg(t.hover))
                              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                              .on_click(() => stepMonth(-1))
                              .child(renderLucideIcon("chevron-left", { size: 13, color: t.foreground }))
                          )
                          .child(
                            div()
                              .text_size(TYPE.xs)
                              .font_semibold()
                              .text_color(t.foreground)
                              .child(`${MONTH_NAMES[viewMonth - 1]} ${viewYear}`)
                          )
                          .child(
                            BaseButton.new(`${keyId}-etdp-n-${rIdx}-${cIdx}`)
                              .w(24)
                              .h(24)
                              .rounded(RADIUS.sm)
                              .flex()
                              .items_center()
                              .justify_center()
                              .cursor_pointer()
                              .hover((s) => s.bg(t.hover))
                              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                              .on_click(() => stepMonth(1))
                              .child(renderLucideIcon("chevron-right", { size: 13, color: t.foreground }))
                          )
                      )
                      .child(
                        div()
                          .flex()
                          .flex_row()
                          .children(
                            WEEKDAYS.map((wd) =>
                              div()
                                .flex_1()
                                .text_center()
                                .text_size(COMPACT_TYPE.xs)
                                .text_color(t.muted)
                                .child(wd)
                            )
                          )
                      )
                      .children(
                        weeks.map((week, wi) =>
                          div()
                            .flex()
                            .flex_row()
                            .gap(2)
                            .children(
                              week.map((day, di) => {
                                if (!day) return div().flex_1().h(26);
                                const isSel = curParsed?.iso === day.iso;
                                return BaseButton.new(`${keyId}-etd-${rIdx}-${cIdx}-${wi}-${di}`)
                                  .flex_1()
                                  .h(26)
                                  .rounded(RADIUS.sm)
                                  .flex()
                                  .items_center()
                                  .justify_center()
                                  .bg(isSel ? t.accent : popoverBg)
                                  .text_size(TYPE.xs)
                                  .text_color(isSel ? t.solid_foreground : t.foreground)
                                  .cursor_pointer()
                                  .hover((s) => s.bg(isSel ? t.accent : t.hover))
                                  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                                  .on_click(() => {
                                    setFormField(ctrlKey, fieldKey, day.iso);
                                    setUiState(cellOpenKey, false);
                                  })
                                  .child(String(day.day));
                              })
                            )
                        )
                      );

                    return wrapCell(
                      div()
                        .w_full()
                        .h_full()
                        .child(
                          Popup.new(`${keyId}-et-dpop-${rIdx}-${cIdx}`, dateTrigger)
                            .anchor("top_left")
                            .when(cellOpen, (el) => el.content(datePop))
                        )
                    );
                  }

                  const state = getTextState?.(ctrlKey, fieldKey, {
                    kind: "input",
                    placeholder: String(col?.header || ""),
                    value: String(curVal),
                    numeric: col?.type === "number",
                  });
                  if (!state) {
                    return wrapCell(
                      div()
                        .w_full()
                        .px(10)
                        .py(7)
                        .text_size(TYPE.sm)
                        .text_color(t.foreground)
                        .when(col?.type === "number", (el) => el.text_right())
                        .child(String(curVal))
                    );
                  }

                  const isEditing = editingCell === cellTag;
                  if (isEditing) {
                    return wrapCell(
                      div()
                        .w_full()
                        .h_full()
                        .flex()
                        .flex_row()
                        .items_center()
                        .px(8)
                        .py(5)
                        .bg(canvasBg)
                        .border_1()
                        .border_color(t.accent)
                        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                        .on_mouse_down_out(() => setUiState(editKey, null))
                        .on_key_down((e, cx) => {
                          if (e.key === "escape" || e.key === "enter") {
                            setUiState(editKey, null);
                            cx.stop_propagation();
                          }
                        })
                        .child(
                          div()
                            .flex_1()
                            .min_w(0)
                            .child(
                              Input.new(state)
                                .text_size(TYPE.sm)
                                .text_color(t.foreground)
                                .when(col?.type === "number", (el) => el.text_right())
                            )
                        )
                    );
                  }

                  const isUrl = col?.type === "url";
                  const openLink = isUrl ? urlOpener(curVal) : null;
                  return wrapCell(
                    div()
                      .id(`${keyId}-et-${rIdx}-${cIdx}`)
                      .w_full()
                      .h_full()
                      .min_w(0)
                      .px(10)
                      .py(7)
                      .flex()
                      .flex_row()
                      .items_center()
                      .gap(6)
                      .when(col?.type === "number", (el) => el.justify_end())
                      .cursor_pointer()
                      .hover((s) => s.bg(t.hover))
                      .focus((s) => s.border_1().border_color(t.accent))
                      .map((el) => focusable(el, `${keyId}-et-${rIdx}-${cIdx}`))
                      .on_click(() => {
                        setUiState(editKey, cellTag);
                        state.focus();
                      })
                      .on_key_down((e, cx) => {
                        if (e.key === "enter") {
                          setUiState(editKey, cellTag);
                          state.focus();
                          cx.stop_propagation();
                        }
                      })
                      .when(isUrl && Boolean(curVal), (el) =>
                        el.child(renderLucideIcon("link", { size: 13, color: t.muted }))
                      )
                      .child(
                        div()
                          .flex_1()
                          .min_w(0)
                          .text_size(TYPE.sm)
                          .text_color(curVal ? t.foreground : t.dim)
                          .when(col?.type === "number", (el) => el.text_right())
                          .truncate()
                          .child(String(curVal || ""))
                      )
                      .when(Boolean(openLink), (el) =>
                        el.child(
                          BaseButton.new(`${keyId}-et-url-${rIdx}-${cIdx}`)
                            .p(2)
                            .rounded(RADIUS.sm)
                            .tooltip(curVal)
                            .cursor_pointer()
                            .hover((s) => s.bg(t.selected))
                            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                            .on_click((_e, cx) => {
                              cx.stop_propagation();
                              openLink(cx);
                            })
                            .child(renderLucideIcon("external-link", { size: 12, color: t.accent }))
                        )
                      )
                  );
                })
              )
          );
        });
      }

      const table = div()
        .id(`${keyId}-etbl-wrap`)
        .w_full()
        .min_w(0)
        .rounded(RADIUS.lg)
        .border_1()
        .border_color(t.border)
        .when(isWide, (el) => el.overflow_x_scrollbar())
        .when(!isWide, (el) => el.overflow_hidden())
        .child(inner);

      const wrap = div().w_full().min_w(0).flex().flex_col().gap(8).child(table);

      if (interactive && !activeFormKey && (changeCount > 0 || Boolean(staged || sent))) {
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

        const resetChanges = () => {
          setUiState(editKey, null);
          rows.forEach((row, rIdx) => {
            const vals = Array.isArray(row?.values) ? row.values : [];
            cols.forEach((col, cIdx) => {
              const fieldKey = `cell:${rIdx}:${cIdx}`;
              const initial = String(vals[cIdx] ?? "");
              setFormField(ctrlKey, fieldKey, initial);
              if (isTextLikeCol(col)) {
                const st = getTextState?.(ctrlKey, fieldKey, {
                  kind: "input",
                  placeholder: String(col?.header || ""),
                  value: initial,
                  numeric: col?.type === "number",
                });
                st?.set_value?.(initial);
              }
            });
          });
        };

        let saveBtn = BaseButton.new(`${keyId}-et-save`)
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
          .disabled(disabled)
          .child(renderLucideIcon("check", { size: 13, color: staged ? t.accent : sent ? t.done : t.solid_foreground }))
          .child("Save Changes");

        if (disabled) {
          saveBtn = saveBtn.opacity(0.45).cursor_not_allowed();
        } else {
          saveBtn = saveBtn
            .map((el) => focusable(el, `${keyId}-et-save`))
            .cursor_pointer()
            .hover((s) => s.opacity(0.88))
            .active((s) => s.opacity(0.78))
            .focus((s) => s.border_color(t.accent))
            .on_click(() => {
              setUiState(editKey, null);
              onAction?.(ctrlKey, `Save ${tableName}`, formatTableChanges());
            });
        }

        const footerBar = div()
          .w_full()
          .flex()
          .flex_row()
          .items_center()
          .justify_between()
          .gap(8)
          .px(12)
          .py(8)
          .rounded(RADIUS.lg)
          .bg(t.raised)
          .border_1()
          .border_color(t.border)
          .shadow_sm()
          .child(
            div()
              .text_size(TYPE.sm)
              .text_color(t.foreground)
              .child(
                changeCount > 0
                  ? `${changeCount} ${changeCount === 1 ? "change" : "changes"} made`
                  : staged
                  ? "Staged for reply"
                  : "Changes sent"
              )
          )
          .child(
            div()
              .flex()
              .flex_row()
              .items_center()
              .gap(8)
              .when(changeCount > 0 && !disabled, (el) =>
                el.child(
                  BaseButton.new(`${keyId}-et-cancel`)
                    .flex()
                    .flex_row()
                    .items_center()
                    .gap(5)
                    .px(10)
                    .py(6)
                    .rounded(RADIUS.md)
                    .border_1()
                    .border_color(t.border)
                    .text_size(TYPE.sm)
                    .font_medium()
                    .text_color(t.foreground)
                    .map((el) => focusable(el, `${keyId}-et-cancel`))
                    .cursor_pointer()
                    .hover((s) => s.bg(t.hover))
                    .active((s) => s.bg(t.selected))
                    .focus((s) => s.border_color(t.accent))
                    .on_click(resetChanges)
                    .child(renderLucideIcon("rotate-ccw", { size: 13, color: t.foreground }))
                    .child("Reset")
                )
              )
              .child(saveBtn)
          );

        wrap.child(footerBar);
      }

      return wrap;
    }

    case "Label": {
      const isDisabled = Boolean(p.disabled);
      const isRequired = Boolean(p.required);
      let lbl = div()
        .flex()
        .flex_row()
        .items_center()
        .gap(2)
        .text_size(compact ? COMPACT_TYPE.sm : TYPE.sm)
        .font_medium()
        .text_color(isDisabled ? t.dim : t.foreground)
        .when(isDisabled, (el) => el.cursor_not_allowed())
        .child(selectablePlain(`${keyId}-lbl`, p.text ?? "", interactive && !compact, isDisabled ? t.dim : null))
        .when(isRequired, (el) => el.child(div().text_color(t.foreground).child("*")));
      return lbl;
    }

    case "Form": {
      const ctrlKey = page.analysis?.nodeToControlKey?.get(node) ?? keyId;
      const sent = page.sentMap?.get(ctrlKey) ?? null;
      const staged = page.staged?.get(ctrlKey) ?? null;
      const fields = Array.isArray(p.fields) ? p.fields : [];

      const validateForm = () => {
        const errors = {};
        for (const f of fields) {
          const inputNode = f?.props?.input;
          if (!inputNode || inputNode.type !== "element") continue;
          const rules = inputNode.props?.rules;
          if (!rules) continue;
          const { fieldName, value } = readControlFieldValue(inputNode, ctrlKey, ctx);
          if (!fieldName) continue;
          const err = validateFieldValue(value, rules);
          if (err) errors[fieldName] = err;
        }
        setUiState(`formerr:${ctrlKey}`, errors);
        return Object.keys(errors).length === 0;
      };

      const box = div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(compact ? 6 : 16);

      for (const f of fields) {
        const el = renderNode(f, ctrlKey);
        if (el) box.child(el);
      }

      // A form holding only questions isn't an answer of its own (each
      // question stages itself), so its buttons have nothing to send.
      const questionsOnly = Boolean(page.analysis?.controls) && !page.analysis.nodeToControlKey?.has(node);
      if (p.buttons) {
        const btnEl = renderFormButtons(p.buttons, `${keyId}-btns`, {
          focusable,
          onFormSubmit,
          validateForm,
          t,
          page,
          ctrlKey,
          sent,
          staged,
          controlsDisabled: controlsDisabled || questionsOnly,
          interactive,
          compact,
        });
        if (btnEl) box.child(btnEl);
      }

      return box;
    }

    case "FormControl": {
      const sel = interactive && !compact;
      const inputObj = p.input?.type === "element" ? p.input : null;
      const fieldName = inputObj?.props?.name ? String(inputObj.props.name) : null;
      const isRequired = Boolean(inputObj?.props?.rules?.required);
      const errMsg = activeFormKey && fieldName ? getFieldError(activeFormKey, fieldName) : null;

      const col = div().w_full().min_w(0).flex().flex_col().gap(compact ? 3 : 8);
      if (p.label) {
        col.child(
          div()
            .flex()
            .flex_row()
            .items_center()
            .gap(2)
            .text_size(compact ? COMPACT_TYPE.sm : TYPE.sm)
            .font_medium()
            .text_color(t.foreground)
            .child(selectablePlain(`${keyId}-fcl`, p.label, sel))
            .when(isRequired, (el) => el.child(div().text_color(t.foreground).child("*")))
        );
      }
      if (p.input) {
        const inp = renderNode(p.input, activeFormKey);
        if (inp) col.child(inp);
      }
      if (errMsg && !compact) {
        col.child(
          div()
            .flex()
            .flex_row()
            .items_center()
            .gap(5)
            .text_size(TYPE.xs)
            .text_color(t.blocked)
            .child(div().font_semibold().child("!"))
            .child(selectablePlain(`${keyId}-fce`, errMsg, sel, t.blocked))
        );
      } else if (p.hint && !compact) {
        col.child(
          div()
            .text_size(TYPE.xs)
            .text_color(t.muted)
            .child(selectablePlain(`${keyId}-fch`, p.hint, sel, t.muted))
        );
      }
      return col;
    }

    case "OptionCards": {
      const fieldName = String(p.name ?? keyId);
      const multi = p.type === "multiple";
      const items = Array.isArray(p.items) ? p.items : [];
      const formKey = activeFormKey || keyId;
      const disabled = controlsDisabled || Boolean(p.disabled);

      const fallback = normalizeSelection(p.defaultValue, multi);
      const current = getFormField(formKey, fieldName, fallback);

      const widthKey = `optw:${keyId}`;
      const containerW = Number(getUiState(widthKey, 960)) || 960;
      const maxPerRow = compact ? 1 : containerW <= 480 ? 1 : containerW <= 768 ? 2 : 3;
      const rowConfig = getRowConfiguration(items.length, maxPerRow);

      const renderedCards = items.map((raw, i) => {
        const item = raw?.props ?? {};
        const val = String(item.value ?? item.title ?? i);
        const selected = multi
          ? Array.isArray(current) && current.includes(val)
          : current === val;
        const itemDisabled = disabled || Boolean(item.disabled);
        let topEl = null;
        if (item.topContent && typeof item.topContent === "object" && item.topContent.type === "element") {
          if (item.topContent.typeName === "Icon") {
            topEl = div()
              .w(32)
              .h(32)
              .flex_none()
              .rounded(RADIUS.md)
              .bg(t.raised)
              .flex()
              .items_center()
              .justify_center()
              .child(
                renderLucideIcon(item.topContent, {
                  size: 16,
                  color: itemDisabled ? t.dim : t.foreground,
                })
              );
          } else {
            topEl = renderNode(item.topContent, activeFormKey);
          }
        }

        const innerCard = div()
          .w_full()
          .h_full()
          .flex()
          .flex_col()
          .items_start()
          .justify_start()
          .gap(compact ? 4 : 10)
          .p(compact ? 6 : 10)
          .rounded(14)
          .when(selected, (el) => el.bg(t.foreground + "0a"))
          .border_1()
          .border_color(selected ? t.foreground : t.border)
          .when(!itemDisabled && !selected, (el) => el.hover((s) => s.border_color(t.muted)))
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
                  .text_color(itemDisabled ? t.dim : t.foreground)
                  .child(String(item.title ?? val))
              )
              .when(Boolean(item.subtitle), (el) =>
                el.child(
                  div()
                    .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                    .text_color(itemDisabled ? t.dim : t.muted)
                    .child(String(item.subtitle))
                )
              )
          );

        let card = BaseButton.new(`${keyId}-opt-${i}`)
          .flex_1()
          .min_w(0)
          .h_full()
          .flex()
          .flex_col()
          .p(2)
          .rounded(18)
          .border_2()
          .border_color("#00000000")
          .disabled(itemDisabled)
          .child(innerCard);

        if (itemDisabled) {
          card = card.opacity(0.5).cursor_not_allowed();
        } else {
          card = card
            .map((el) => focusable(el, `${keyId}-opt-${i}`))
            .cursor_pointer()
            .active((s) => s.opacity(0.88))
            .focus((s) => s.border_color(t.accent))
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
              clearFieldError(formKey, fieldName);
            });
        }
        return card;
      });

      const grid = div()
        .id(`${keyId}-opt-grid`)
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(compact ? 4 : 8)
        .on_size_change((size) => {
          if (size?.width && Math.abs(size.width - containerW) > 12) {
            setUiState(widthKey, Math.round(size.width));
          }
        });
      let cursor = 0;
      for (const count of rowConfig) {
        const slice = renderedCards.slice(cursor, cursor + count);
        cursor += count;
        grid.child(
          div()
            .w_full()
            .min_w(0)
            .flex()
            .flex_row()
            .items_stretch()
            .gap(compact ? 4 : 8)
            .children(slice)
        );
      }
      return grid;
    }

    case "Chips": {
      const fieldName = String(p.name ?? keyId);
      const multi = p.type !== "single";
      const items = Array.isArray(p.items) ? p.items : [];
      const formKey = activeFormKey || keyId;
      const disabled = controlsDisabled || Boolean(p.disabled);

      const fallback = normalizeSelection(p.defaultValue, multi);
      const current = getFormField(formKey, fieldName, fallback);

      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_row()
        .flex_wrap()
        .gap(compact ? 4 : 4)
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
            const hasIcon = Boolean(spec && (spec.name || spec.category));

            const innerChip = div()
              .flex()
              .flex_row()
              .items_center()
              .gap(6)
              .px(compact ? 6 : 8)
              .py(compact ? 3 : 6)
              .rounded(RADIUS.lg)
              .when(selected, (el) => el.bg(t.foreground + "14"))
              .border_1()
              .border_color(selected ? t.foreground : t.border)
              .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
              .font_normal()
              .text_color(itemDisabled ? t.dim : t.foreground)
              .when(!itemDisabled && !selected, (el) =>
                el.hover((s) => s.bg(t.hover).border_color(t.muted))
              )
              .when(hasIcon, (el) =>
                el.child(renderLucideIcon(spec, { size: 14, color: itemDisabled ? t.dim : t.foreground }))
              )
              .child(lbl);

            let chip = BaseButton.new(`${keyId}-chip-${i}`)
              .p(2)
              .rounded(RADIUS.lg + 4)
              .border_2()
              .border_color("#00000000")
              .disabled(itemDisabled)
              .child(innerChip);

            if (itemDisabled) {
              chip = chip.opacity(0.6).cursor_not_allowed();
            } else {
              chip = chip
                .map((el) => focusable(el, `${keyId}-chip-${i}`))
                .cursor_pointer()
                .active((s) => s.opacity(0.85))
                .focus((s) => s.border_color(t.accent))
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
                  clearFieldError(formKey, fieldName);
                });
            }
            return chip;
          })
        );
    }

    case "Slider": {
      const fieldName = String(p.name ?? keyId);
      const formKey = activeFormKey || keyId;
      const disabled = controlsDisabled || Boolean(p.disabled);
      const min = Number.isFinite(Number(p.min)) ? Number(p.min) : 0;
      const max = Number.isFinite(Number(p.max)) && Number(p.max) > min ? Number(p.max) : min + 100;
      const isDiscrete = p.variant === "discrete";
      const step = Number(p.step) > 0 ? Number(p.step) : isDiscrete ? 1 : (max - min) / 100;
      const rawInit = Array.isArray(p.value)
        ? p.value
        : Array.isArray(p.defaultValue)
        ? p.defaultValue
        : typeof p.value === "number"
        ? [p.value]
        : [min];
      const isRange = rawInit.length >= 2;
      const defaultArr = isRange
        ? [
            clampStep(Number.isFinite(Number(rawInit[0])) ? Number(rawInit[0]) : min, min, max, step),
            clampStep(Number.isFinite(Number(rawInit[1])) ? Number(rawInit[1]) : max, min, max, step),
          ].sort((a, b) => a - b)
        : [clampStep(Number.isFinite(Number(rawInit[0])) ? Number(rawInit[0]) : min, min, max, step)];

      const stored = getFormField(formKey, fieldName, defaultArr);
      const vals = isRange
        ? [
            clampStep(Array.isArray(stored) ? Number(stored[0]) : defaultArr[0], min, max, step),
            clampStep(Array.isArray(stored) ? Number(stored[1]) : defaultArr[1], min, max, step),
          ].sort((a, b) => a - b)
        : [clampStep(Array.isArray(stored) ? Number(stored[0]) : Number(stored), min, max, step)];

      const widthKey = `sliderw:${keyId}`;
      const dragKey = `sliderdrag:${keyId}`;
      const hoverKey = `sliderhov:${keyId}`;
      const trackW = Math.max(80, Number(getUiState(widthKey, 280)) || 280);
      const dragThumbIdx = getUiState(dragKey, -1);
      const hoverThumbIdx = getUiState(hoverKey, -1);

      const ratioOf = (v) => Math.min(1, Math.max(0, (v - min) / Math.max(1e-6, max - min)));
      const valFromX = (localX, w) => {
        const usable = Math.max(1, w - 20);
        const r = Math.min(1, Math.max(0, (localX - 10) / usable));
        return clampStep(min + r * (max - min), min, max, step);
      };

      const sliderInputField = (idx) => `__slider:${fieldName}:${idx}`;
      const syncInputState = (idx, num) => {
        if (!interactive || isDiscrete) return;
        const fname = sliderInputField(idx);
        if (ctx.isTextFocused?.(formKey, fname)) return;
        const st = getTextState?.(formKey, fname, { kind: "input", value: String(num) });
        if (st && st.value() !== String(num)) {
          try {
            st.set_value(String(num));
          } catch {}
        }
      };

      const updateThumb = (thumbIdx, nextVal, fromInput = false) => {
        if (isRange) {
          const next = [...vals];
          next[thumbIdx] = clampStep(nextVal, min, max, step);
          if (thumbIdx === 0 && next[0] > next[1]) next[0] = next[1];
          if (thumbIdx === 1 && next[1] < next[0]) next[1] = next[0];
          setFormField(formKey, fieldName, next);
          if (!fromInput) syncInputState(thumbIdx, next[thumbIdx]);
        } else {
          const clamped = clampStep(nextVal, min, max, step);
          setFormField(formKey, fieldName, [clamped]);
          if (!fromInput) syncInputState(0, clamped);
        }
        clearFieldError(formKey, fieldName);
      };

      const startRatio = isRange ? ratioOf(vals[0]) : 0;
      const endRatio = isRange ? ratioOf(vals[1]) : ratioOf(vals[0]);
      const usableW = Math.max(0, trackW - 20);
      const fillLeft = Math.round(startRatio * usableW);
      const fillWidth = Math.max(0, Math.round((endRatio - startRatio) * usableW) + (endRatio > startRatio ? 10 : 0));

      const dotNodes = [];
      if (isDiscrete) {
        const totalSteps = Math.round((max - min) / Math.max(1e-6, step));
        if (totalSteps > 0 && totalSteps <= 20) {
          for (let i = 0; i <= totalSteps; i++) {
            const r = i / totalSteps;
            const activeDot = r >= startRatio - 1e-6 && r <= endRatio + 1e-6;
            dotNodes.push(
              div()
                .absolute()
                .left(Math.round(10 + r * usableW - 2))
                .top(8)
                .w(4)
                .h(4)
                .rounded(RADIUS.full)
                .bg(activeDot ? t.accent_foreground : t.dim)
            );
          }
        }
      }

      const makeThumb = (thumbIdx, val) => {
        const leftPx = Math.round(ratioOf(val) * usableW);
        const showBadge = !disabled && (dragThumbIdx === thumbIdx || hoverThumbIdx === thumbIdx);
        let thumb = BaseButton.new(`${keyId}-sl-thumb-${thumbIdx}`)
          .absolute()
          .left(leftPx)
          .top(0)
          .w(20)
          .h(20)
          .rounded(RADIUS.sm)
          .bg(t.surface)
          .border_1()
          .border_color(dragThumbIdx === thumbIdx ? t.accent : t.border)
          .shadow_sm()
          .overflow_hidden()
          .disabled(disabled)
          .child(
            div()
              .size_full()
              .bg(t.surface)
              .when(!disabled, (el) => el.hover((s) => s.bg(t.raised)))
              .flex()
              .items_center()
              .justify_center()
              .child(div().w(6).h(6).rounded(2).bg(t.accent))
          );

        if (disabled) {
          thumb = thumb.cursor_not_allowed();
        } else {
          thumb = thumb
            .map((el) => focusable(el, `${keyId}-sl-thumb-${thumbIdx}`, true))
            .cursor_grab()
            .hover((s) => s.border_color(t.accent))
            .active((s) => s.cursor_grabbing().border_color(t.accent))
            .focus((s) => s.border_color(t.accent))
            .on_hover((hovered) => {
              if (hovered) setUiState(hoverKey, thumbIdx);
              else if (hoverThumbIdx === thumbIdx) setUiState(hoverKey, -1);
            })
            .on_key_down((e, cx) => {
              const k = e.key;
              if (k === "right" || k === "up") {
                updateThumb(thumbIdx, val + step);
                cx.stop_propagation();
              } else if (k === "left" || k === "down") {
                updateThumb(thumbIdx, val - step);
                cx.stop_propagation();
              } else if (k === "home") {
                updateThumb(thumbIdx, min);
                cx.stop_propagation();
              } else if (k === "end") {
                updateThumb(thumbIdx, max);
                cx.stop_propagation();
              } else if (k === "pageup") {
                updateThumb(thumbIdx, val + step * 10);
                cx.stop_propagation();
              } else if (k === "pagedown") {
                updateThumb(thumbIdx, val - step * 10);
                cx.stop_propagation();
              }
            });
        }

        const badge = showBadge
          ? div()
              .absolute()
              .left(Math.max(0, Math.min(trackW - 44, leftPx - 12)))
              .top(-28)
              .min_w(44)
              .px(6)
              .py(2)
              .rounded(RADIUS.sm)
              .bg(popoverBg)
              .border_1()
              .border_color(t.border)
              .shadow_sm()
              .flex()
              .items_center()
              .justify_center()
              .text_size(TYPE.xs)
              .text_color(t.foreground)
              .child(formatCompactNumber(val))
          : null;

        return { thumb, badge };
      };

      const thumb0 = makeThumb(0, vals[0]);
      const thumb1 = isRange ? makeThumb(1, vals[1]) : null;

      let trackArea = div()
        .id(`${keyId}-sl-track`)
        .relative()
        .w_full()
        .h(20)
        .flex()
        .items_center()
        .on_size_change((size) => {
          if (size?.width && Math.abs(size.width - trackW) > 1) {
            setUiState(widthKey, Math.round(size.width));
          }
        })
        .child(
          div()
            .w_full()
            .h(10)
            .rounded(RADIUS.sm)
            .bg(t.raised)
            .overflow_hidden()
            .relative()
            .when(fillWidth > 0, (el) =>
              el.child(
                div()
                  .absolute()
                  .left(fillLeft)
                  .top(0)
                  .h(10)
                  .w(fillWidth)
                  .rounded(RADIUS.sm)
                  .bg(t.accent)
              )
            )
        )
        .children(dotNodes)
        .child(thumb0.thumb)
        .when(Boolean(thumb0.badge), (el) => el.child(thumb0.badge))
        .when(Boolean(thumb1), (el) => el.child(thumb1.thumb))
        .when(Boolean(thumb1?.badge), (el) => el.child(thumb1.badge));

      if (disabled) {
        trackArea = trackArea.opacity(0.5).cursor_not_allowed();
      } else {
        trackArea = trackArea
          .cursor_pointer()
          .on_mouse_down("left", (e, cx) => {
            cx.stop_propagation();
            const w = e.bounds?.width || trackW;
            const lx = e.local_position?.x ?? 0;
            const targetVal = valFromX(lx, w);
            const idx = isRange
              ? Math.abs(targetVal - vals[0]) <= Math.abs(targetVal - vals[1])
                ? 0
                : 1
              : 0;
            setUiState(dragKey, idx);
            updateThumb(idx, targetVal);
          })
          .when(dragThumbIdx >= 0, (el) =>
            el
              .on_window_mouse_move((e) => {
                const w = e.bounds?.width || trackW;
                const lx = e.local_position?.x ?? 0;
                updateThumb(dragThumbIdx, valFromX(lx, w));
              })
              .on_window_mouse_up("left", () => {
                setUiState(dragKey, -1);
              })
          );
      }

      const discreteCount = isDiscrete ? Math.floor((max - min) / Math.max(1e-6, step)) + 1 : 0;
      const useDiscreteSelect = isDiscrete && discreteCount > 0 && discreteCount <= 100;

      const makeDiscreteSelect = (thumbIdx, val, options) => {
        const openKey = `slsel:${keyId}:${thumbIdx}`;
        const isOpen = interactive && !disabled && Boolean(getUiState(openKey, false));
        let trig = BaseButton.new(`${keyId}-sl-sel-${thumbIdx}`)
          .min_w(64)
          .h(26)
          .px(8)
          .rounded(RADIUS.md)
          .bg(isOpen ? t.hover : canvasBg)
          .border_1()
          .border_color(isOpen ? t.accent : inputBorder)
          .flex()
          .flex_row()
          .items_center()
          .justify_between()
          .gap(6)
          .disabled(disabled)
          .child(div().text_size(TYPE.sm).text_color(disabled ? t.dim : t.foreground).child(String(val)))
          .child(renderLucideIcon(isOpen ? "chevron-up" : "chevron-down", { size: 13, color: t.muted }));

        if (disabled) {
          trig = trig.opacity(0.6).cursor_not_allowed();
        } else {
          trig = trig
            .map((el) =>
              focusable(el, `${keyId}-sl-sel-${thumbIdx}`, {
                onMouseDown: () => noteTriggerMouseDown(openKey, isOpen),
              })
            )
            .cursor_pointer()
            .hover((s) => s.bg(t.hover).border_color(t.muted))
            .focus((s) => s.border_color(t.accent))
            .on_click(() => {
              if (suppressNextTriggerClick.delete(openKey)) return;
              setUiState(openKey, !isOpen);
            })
            .on_key_down((e, cx) => {
              if (e.key === "escape" && isOpen) {
                setUiState(openKey, false);
                cx.stop_propagation();
              }
            });
        }

        const menu = div()
          .min_w(72)
          .max_h(220)
          .overflow_y_scroll()
          .flex()
          .flex_col()
          .py(4)
          .rounded(RADIUS.lg)
          .bg(popoverBg)
          .border_1()
          .border_color(t.border)
          .shadow_md()
          .on_mouse_down_out(() => setUiState(openKey, false))
          .children(
            options.map((opt, oi) => {
              const isSel = opt === val;
              return div()
                .id(`${keyId}-sl-opt-${thumbIdx}-${oi}`)
                .flex()
                .flex_row()
                .items_center()
                .justify_between()
                .gap(8)
                .px(10)
                .py(5)
                .bg(isSel ? t.selected : popoverBg)
                .hover((s) => s.bg(t.hover))
                .text_size(TYPE.sm)
                .text_color(t.foreground)
                .cursor_pointer()
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click(() => {
                  updateThumb(thumbIdx, opt);
                  setUiState(openKey, false);
                })
                .child(String(opt))
                .when(isSel, (el) => el.child(renderLucideIcon("check", { size: 13, color: t.accent })));
            })
          );

        return Popup.new(`${keyId}-sl-pop-${thumbIdx}`, trig)
          .anchor("top_right")
          .when(isOpen, (el) => el.content(menu));
      };

      const makeNumericInput = (thumbIdx, val) => {
        const fname = sliderInputField(thumbIdx);
        const st = getTextState?.(formKey, fname, {
          kind: "input",
          value: String(val),
          onChange: (raw) => {
            const parsed = Number(String(raw).trim());
            if (String(raw).trim() !== "" && Number.isFinite(parsed) && parsed >= min && parsed <= max) {
              updateThumb(thumbIdx, parsed, true);
            }
          },
        });
        if (!st) {
          return div()
            .px(8)
            .py(2)
            .rounded(RADIUS.md)
            .bg(canvasBg)
            .border_1()
            .border_color(t.border)
            .text_size(TYPE.sm)
            .text_color(t.foreground)
            .child(String(val));
        }
        const curText = String(st.value() ?? "").trim();
        const curNum = Number(curText);
        const invalid = curText === "" || !Number.isFinite(curNum) || curNum < min || curNum > max;
        const isFocused = Boolean(ctx.isTextFocused?.(formKey, fname));
        return div()
          .w(64)
          .h(26)
          .px(6)
          .rounded(RADIUS.md)
          .bg(canvasBg)
          .border_1()
          .border_color(invalid ? t.blocked : isFocused ? t.foreground : inputBorder)
          .flex()
          .items_center()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(Input.new(st).text_size(TYPE.sm).text_color(t.foreground));
      };

      let valueControl;
      if (!interactive || compact || disabled) {
        const valueLabel = isRange ? `${vals[0]} – ${vals[1]}` : String(vals[0]);
        valueControl = div()
          .px(8)
          .py(2)
          .rounded(RADIUS.md)
          .bg(canvasBg)
          .border_1()
          .border_color(t.border)
          .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
          .font_medium()
          .text_color(disabled ? t.dim : t.foreground)
          .child(selectablePlain(`${keyId}-sl-val`, valueLabel, interactive && !compact));
      } else if (useDiscreteSelect) {
        const allOptions = Array.from({ length: discreteCount }, (_, i) =>
          Number((min + i * step).toFixed(4))
        );
        valueControl = isRange
          ? div()
              .flex()
              .flex_row()
              .items_center()
              .gap(6)
              .child(makeDiscreteSelect(0, vals[0], allOptions.filter((o) => o <= vals[1])))
              .child(div().text_size(TYPE.sm).text_color(t.muted).child("–"))
              .child(makeDiscreteSelect(1, vals[1], allOptions.filter((o) => o >= vals[0])))
          : makeDiscreteSelect(0, vals[0], allOptions);
      } else {
        valueControl = isRange
          ? div()
              .flex()
              .flex_row()
              .items_center()
              .gap(6)
              .child(makeNumericInput(0, vals[0]))
              .child(div().text_size(TYPE.sm).text_color(t.muted).child("–"))
              .child(makeNumericInput(1, vals[1]))
          : makeNumericInput(0, vals[0]);
      }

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
                .text_color(disabled ? t.dim : t.foreground)
                .child(p.label ? selectablePlain(`${keyId}-sl-lbl`, p.label, interactive && !compact) : "")
            )
            .child(valueControl)
        )
        .child(trackArea)
        .when(!compact, (el) =>
          el.child(
            div()
              .w_full()
              .flex()
              .flex_row()
              .justify_between()
              .text_size(TYPE.xs)
              .text_color(t.muted)
              .child(formatCompactNumber(min))
              .child(formatCompactNumber(max))
          )
        );
    }

    case "DatePicker": {
      const fieldName = String(p.name ?? keyId);
      const formKey = activeFormKey || keyId;
      const disabled = controlsDisabled || Boolean(p.disabled);
      const isRange = p.mode === "range";
      const hasError = Boolean(getFieldError(formKey, fieldName) || p.hasError);
      const initVal =
        typeof p.value === "string"
          ? p.value
          : p.value && typeof p.value === "object"
          ? [p.value.from, p.value.to].filter(Boolean).join(" to ")
          : "";
      const current = String(getFormField(formKey, fieldName, initVal) ?? "");
      const displayText = formatHumanDateValue(current, isRange);
      const placeholder = isRange ? "Select a range" : "Select a date";

      if (!interactive) {
        return div()
          .w_full()
          .px(8)
          .py(5)
          .rounded(RADIUS.lg)
          .bg(canvasBg)
          .border_1()
          .border_color(hasError ? t.blocked : inputBorder)
          .text_size(COMPACT_TYPE.xs)
          .text_color(displayText ? t.foreground : t.dim)
          .child(displayText || placeholder);
      }

      const openKey = `dpopen:${formKey}:${fieldName}`;
      const viewKey = `dpview:${formKey}:${fieldName}`;
      const focusDayKey = `dpfocus:${formKey}:${fieldName}`;
      const subMenuKey = `dpsub:${formKey}:${fieldName}`; // null | "month" | "year"
      const isOpen = !disabled && Boolean(getUiState(openKey, false));
      const openSubMenu = isOpen ? getUiState(subMenuKey, null) : null;
      const todayIso = formatIsoDate(0);
      const todayParsed = parseIsoDate(todayIso);

      const parsedRange = isRange
        ? parseDateRange(current)
        : { from: parseIsoDate(current)?.iso ?? null, to: null };
      const anchorDate = parseIsoDate(parsedRange.from) || todayParsed;
      const viewYM = getUiState(viewKey, { year: anchorDate.year, month: anchorDate.month });
      const viewYear = viewYM?.year ?? anchorDate.year;
      const viewMonth = viewYM?.month ?? anchorDate.month;
      const focusIso = getUiState(focusDayKey, parsedRange.from || todayIso);

      const selectDay = (iso) => {
        if (!iso) return;
        setUiState(focusDayKey, iso);
        if (!isRange) {
          setFormField(formKey, fieldName, iso);
          clearFieldError(formKey, fieldName);
          setUiState(openKey, false);
          setUiState(subMenuKey, null);
          return;
        }
        if (!parsedRange.from || (parsedRange.from && parsedRange.to)) {
          setFormField(formKey, fieldName, iso);
          clearFieldError(formKey, fieldName);
        } else {
          const [a, b] = iso < parsedRange.from ? [iso, parsedRange.from] : [parsedRange.from, iso];
          setFormField(formKey, fieldName, `${a} to ${b}`);
          clearFieldError(formKey, fieldName);
        }
      };

      const moveFocusDay = (deltaDays) => {
        const nextIso = addDaysIso(focusIso || todayIso, deltaDays);
        const parsed = parseIsoDate(nextIso);
        setUiState(focusDayKey, nextIso);
        if (parsed && (parsed.year !== viewYear || parsed.month !== viewMonth)) {
          setUiState(viewKey, { year: parsed.year, month: parsed.month });
        }
      };

      let trigger = BaseButton.new(`${keyId}-dp-trig`)
        .w_full()
        .h(32)
        .min_w(0)
        .flex()
        .flex_row()
        .items_center()
        .justify_between()
        .gap(8)
        .px(11)
        .rounded(RADIUS.lg)
        .bg(isOpen ? t.hover : canvasBg)
        .border_1()
        .border_color(hasError ? t.blocked : isOpen ? t.accent : inputBorder)
        .disabled(disabled)
        .child(
          div()
            .min_w(0)
            .flex_1()
            .text_size(TYPE.sm)
            .text_color(displayText ? t.foreground : t.dim)
            .truncate()
            .child(displayText || placeholder)
        )
        .child(
          renderLucideIcon(isOpen ? "chevron-up" : "chevron-down", {
            size: 16,
            color: t.muted,
          })
        );

      if (disabled) {
        trigger = trigger.opacity(0.55).cursor_not_allowed();
      } else {
        trigger = trigger
          .map((el) =>
            focusable(el, `${keyId}-dp-trig`, {
              onMouseDown: () => noteTriggerMouseDown(openKey, isOpen),
            })
          )
          .cursor_pointer()
          .hover((s) => s.bg(t.hover).border_color(hasError ? t.blocked : t.muted))
          .focus((s) => s.border_color(hasError ? t.blocked : t.accent))
          .on_click(() => {
            if (suppressNextTriggerClick.delete(openKey)) return;
            if (isOpen) {
              setUiState(openKey, false);
              setUiState(subMenuKey, null);
              return;
            }
            setUiState(focusDayKey, parsedRange.from || todayIso);
            setUiState(openKey, true);
          })
          .on_key_down((e, cx) => {
            const k = e.key;
            if (!isOpen) {
              if (k === "down" || k === "enter" || k === "space") {
                setUiState(focusDayKey, parsedRange.from || todayIso);
                setUiState(openKey, true);
                cx.stop_propagation();
              }
              return;
            }
            if (k === "escape") {
              if (openSubMenu) setUiState(subMenuKey, null);
              else setUiState(openKey, false);
              cx.stop_propagation();
            } else if (k === "left") {
              moveFocusDay(-1);
              cx.stop_propagation();
            } else if (k === "right") {
              moveFocusDay(1);
              cx.stop_propagation();
            } else if (k === "up") {
              moveFocusDay(-7);
              cx.stop_propagation();
            } else if (k === "down") {
              moveFocusDay(7);
              cx.stop_propagation();
            } else if (k === "enter" || k === "space") {
              selectDay(focusIso);
              cx.stop_propagation();
            }
          });
      }

      const weeks = isOpen ? buildCalendarWeeks(viewYear, viewMonth) : [];
      const yearOptions = [];
      for (let y = viewYear - 12; y <= viewYear + 12; y++) yearOptions.push(y);

      const headerDropdown = (kind, label, widthPx) => {
        const subOpen = openSubMenu === kind;
        return BaseButton.new(`${keyId}-dp-${kind}`)
          .h(28)
          .min_w(widthPx)
          .px(8)
          .rounded(RADIUS.md)
          .bg(subOpen ? t.hover : canvasBg)
          .border_1()
          .border_color(subOpen ? t.accent : inputBorder)
          .flex()
          .flex_row()
          .items_center()
          .justify_between()
          .gap(6)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover).border_color(t.muted))
          .on_click(() => setUiState(subMenuKey, subOpen ? null : kind))
          .child(div().text_size(TYPE.sm).font_medium().text_color(t.foreground).child(label))
          .child(
            renderLucideIcon(subOpen ? "chevron-up" : "chevron-down", {
              size: 13,
              color: t.muted,
            })
          );
      };

      const calendarPopover = div()
        .w(268)
        .p(14)
        .rounded(14)
        .bg(popoverBg)
        .border_1()
        .border_color(t.border)
        .shadow_md()
        .flex()
        .flex_col()
        .gap(8)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_mouse_down_out(() => {
          setUiState(openKey, false);
          setUiState(subMenuKey, null);
        })
        .child(
          div()
            .w_full()
            .flex()
            .flex_row()
            .items_center()
            .justify_between()
            .gap(8)
            .child(headerDropdown("month", MONTH_NAMES[viewMonth - 1], 132))
            .child(headerDropdown("year", String(viewYear), 84))
        )
        .when(openSubMenu === "month", (el) =>
          el.child(
            div()
              .w_full()
              .h(180)
              .overflow_y_scroll()
              .flex()
              .flex_col()
              .py(4)
              .rounded(RADIUS.md)
              .bg(canvasBg)
              .border_1()
              .border_color(t.border)
              .children(
                MONTH_NAMES.map((mName, mi) => {
                  const mNum = mi + 1;
                  const activeM = mNum === viewMonth;
                  return div()
                    .id(`${keyId}-dp-m-${mi}`)
                    .flex()
                    .flex_row()
                    .items_center()
                    .justify_between()
                    .px(10)
                    .py(5)
                    .bg(activeM ? t.selected : canvasBg)
                    .hover((s) => s.bg(t.hover))
                    .text_size(TYPE.sm)
                    .text_color(t.foreground)
                    .cursor_pointer()
                    .on_click(() => {
                      setUiState(viewKey, { year: viewYear, month: mNum });
                      setUiState(subMenuKey, null);
                    })
                    .child(mName)
                    .when(activeM, (c) => c.child(renderLucideIcon("check", { size: 13, color: t.accent })));
                })
              )
          )
        )
        .when(openSubMenu === "year", (el) =>
          el.child(
            div()
              .w_full()
              .h(180)
              .overflow_y_scroll()
              .flex()
              .flex_col()
              .py(4)
              .rounded(RADIUS.md)
              .bg(canvasBg)
              .border_1()
              .border_color(t.border)
              .children(
                yearOptions.map((y) => {
                  const activeY = y === viewYear;
                  return div()
                    .id(`${keyId}-dp-y-${y}`)
                    .flex()
                    .flex_row()
                    .items_center()
                    .justify_between()
                    .px(10)
                    .py(5)
                    .bg(activeY ? t.selected : canvasBg)
                    .hover((s) => s.bg(t.hover))
                    .text_size(TYPE.sm)
                    .text_color(t.foreground)
                    .cursor_pointer()
                    .on_click(() => {
                      setUiState(viewKey, { year: y, month: viewMonth });
                      setUiState(subMenuKey, null);
                    })
                    .child(String(y))
                    .when(activeY, (c) => c.child(renderLucideIcon("check", { size: 13, color: t.accent })));
                })
              )
          )
        )
        .when(!openSubMenu, (el) =>
          el
            .child(
              div()
                .w_full()
                .flex()
                .flex_row()
                .children(
                  WEEKDAYS.map((wd) =>
                    div()
                      .w(34)
                      .h(24)
                      .flex()
                      .items_center()
                      .justify_center()
                      .text_size(TYPE.xs)
                      .text_color(t.muted)
                      .child(wd)
                  )
                )
            )
            .child(
              div()
                .w_full()
                .flex()
                .flex_col()
                .gap(2)
                .children(
                  weeks.map((week, wi) =>
                    div()
                      .w_full()
                      .flex()
                      .flex_row()
                      .children(
                        week.map((cell, di) => {
                          if (!cell.inMonth || !cell.iso) {
                            return div().w(34).h(30);
                          }
                          const isToday = cell.iso === todayIso;
                          const isStart = parsedRange.from === cell.iso;
                          const isEnd = parsedRange.to === cell.iso;
                          const isSingleEndpoint = isStart && (!parsedRange.to || parsedRange.from === parsedRange.to);
                          const isEndpoint = isStart || isEnd;
                          const isFocusedDay = cell.iso === focusIso;
                          const isInRange = Boolean(
                            isRange &&
                              parsedRange.from &&
                              parsedRange.to &&
                              cell.iso > parsedRange.from &&
                              cell.iso < parsedRange.to
                          );

                          let dayBtn = BaseButton.new(`${keyId}-dp-d-${wi}-${di}`)
                            .w(34)
                            .h(30)
                            .flex()
                            .items_center()
                            .justify_center()
                            .text_size(TYPE.xs)
                            .cursor_pointer()
                            .on_click(() => selectDay(cell.iso))
                            .child(String(cell.day));

                          if (isEndpoint) {
                            dayBtn = dayBtn
                              .bg(t.accent)
                              .text_color(t.accent_foreground)
                              .font_semibold()
                              .hover((s) => s.opacity(0.9));
                            if (isSingleEndpoint || !isRange) {
                              dayBtn = dayBtn.rounded(RADIUS.md);
                            } else if (isStart) {
                              dayBtn = dayBtn.rounded_l(RADIUS.md);
                            } else {
                              dayBtn = dayBtn.rounded_r(RADIUS.md);
                            }
                          } else if (isInRange) {
                            dayBtn = dayBtn
                              .bg(t.accent + "26")
                              .text_color(t.foreground)
                              .hover((s) => s.bg(t.accent + "38"));
                          } else {
                            dayBtn = dayBtn
                              .rounded(RADIUS.md)
                              .when(isToday, (b) => b.bg(t.raised).font_semibold())
                              .text_color(t.foreground)
                              .hover((s) => s.bg(t.hover));
                          }

                          if (isFocusedDay && !isEndpoint) {
                            dayBtn = dayBtn.border_1().border_color(t.accent);
                          }
                          return dayBtn;
                        })
                      )
                  )
                )
            )
        );

      return div()
        .w_full()
        .min_w(0)
        .child(
          Popup.new(`${keyId}-dp-pop`, trigger)
            .anchor("top_left")
            .when(isOpen, (el) => el.content(calendarPopover))
        );
    }

    case "RadioGroup": {
      const fieldName = String(p.name ?? keyId);
      const items = Array.isArray(p.items) ? p.items : [];
      // On a live page each RadioGroup is a question of its own: it shows only
      // the pick staged in the composer, never the agent's default, so what
      // looks chosen is what will be sent.
      const questionKey = page?.analysis?.nodeToControlKey?.get(node) ?? null;
      const formKey = questionKey || activeFormKey || keyId;
      const disabled = controlsDisabled || Boolean(p.disabled);
      const current = getFormField(formKey, fieldName, questionKey ? null : (p.value ?? p.defaultValue ?? null));
      return renderChoiceRows(items, {
        focusable,
        getFocusHandle: ctx.getFocusHandle,
        keyPrefix: `${keyId}-rad`,
        kind: "radio",
        variant: p.variant ?? "clear",
        t,
        canvasBg,
        disabled,
        compact,
        getItemKey: (item, i) => String(item.value ?? item.label ?? i),
        isSelected: (val) => current === val,
        renderIndicator: (selected) =>
          div()
            .w(16)
            .h(16)
            .mt(1)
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
        onSelect: (val) => {
          setFormField(formKey, fieldName, val);
          clearFieldError(formKey, fieldName);
        },
      });
    }

    case "CheckBoxGroup": {
      const fieldName = String(p.name ?? keyId);
      const items = Array.isArray(p.items) ? p.items : [];
      const formKey = activeFormKey || keyId;
      const disabled = controlsDisabled || Boolean(p.disabled);
      const current = getFormField(formKey, fieldName, p.value ?? defaultCheckedMap(items));
      return renderChoiceRows(items, {
        focusable,
        getFocusHandle: ctx.getFocusHandle,
        keyPrefix: `${keyId}-chk`,
        kind: "checkbox",
        variant: p.variant ?? "clear",
        t,
        canvasBg,
        disabled,
        compact,
        getItemKey: (item, i) => String(item.name ?? item.label ?? i),
        isSelected: (itemName) => Boolean(current && current[itemName]),
        renderIndicator: (checked, itemDisabled) =>
          div()
            .w(16)
            .h(16)
            .mt(1)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .rounded(RADIUS.sm)
            .border_1()
            .border_color(checked ? t.accent : t.muted)
            .bg(checked ? t.accent : t.surface)
            .when(!checked && !itemDisabled, (el) =>
              el.hover((s) => s.bg(t.hover).border_color(t.foreground))
            )
            .when(checked, (el) =>
              el.child(renderLucideIcon("check", { size: 11, color: t.accent_foreground }))
            ),
        onSelect: (itemName, checked) => {
          setFormField(formKey, fieldName, { ...(current || {}), [itemName]: !checked });
          clearFieldError(formKey, fieldName);
        },
      });
    }

    case "SwitchGroup": {
      const fieldName = String(p.name ?? keyId);
      const items = Array.isArray(p.items) ? p.items : [];
      const formKey = activeFormKey || keyId;
      const disabled = controlsDisabled || Boolean(p.disabled);
      const current = getFormField(formKey, fieldName, p.value ?? defaultCheckedMap(items));
      return renderChoiceRows(items, {
        focusable,
        getFocusHandle: ctx.getFocusHandle,
        keyPrefix: `${keyId}-sw`,
        kind: "switch",
        variant: p.variant ?? "clear",
        t,
        canvasBg,
        disabled,
        compact,
        descSize: TYPE.sm,
        getItemKey: (item, i) => String(item.name ?? item.label ?? i),
        isSelected: (itemName) => Boolean(current && current[itemName]),
        renderIndicator: (on) =>
          div()
            .w(28)
            .h(16)
            .mt(1)
            .flex_none()
            .rounded(RADIUS.full)
            .bg(on ? t.accent : t.raised)
            .border_1()
            .border_color(on ? t.accent : t.border)
            .flex()
            .items_center()
            .px(2)
            [on ? "justify_end" : "justify_start"]()
            .child(
              div()
                .w(10)
                .h(10)
                .rounded(RADIUS.full)
                .bg(on ? t.accent_foreground : t.surface)
                .shadow_sm()
            ),
        onSelect: (itemName, on) => {
          setFormField(formKey, fieldName, { ...(current || {}), [itemName]: !on });
          clearFieldError(formKey, fieldName);
        },
      });
    }

    case "Select": {
      const fieldName = String(p.name ?? keyId);
      const items = Array.isArray(p.items) ? p.items : [];
      const formKey = activeFormKey || keyId;
      const disabled = controlsDisabled || Boolean(p.disabled);
      const size = p.size ?? "medium";
      const hasError = Boolean(getFieldError(formKey, fieldName) || p.hasError);
      const current = getFormField(formKey, fieldName, p.value ?? null);
      const selectedIdx = items.findIndex((it) => String(it?.props?.value) === String(current));
      const selectedItem = selectedIdx >= 0 ? items[selectedIdx] : null;
      const displayLabel = selectedItem
        ? String(selectedItem.props.label ?? selectedItem.props.value)
        : String(p.placeholder ?? "Select an option…");
      const openKey = `select:${formKey}:${fieldName}`;
      const hlKey = `selecthl:${formKey}:${fieldName}`;
      const widthKey = `selectw:${keyId}`;
      const isOpen = interactive && !disabled && Boolean(getUiState(openKey, false));
      const hlIdx = Number(getUiState(hlKey, selectedIdx >= 0 ? selectedIdx : 0));
      const triggerW = Number(getUiState(widthKey, 0)) || 0;

      const padX = size === "small" ? 8 : size === "large" ? 12 : 11;
      const trigH = size === "small" ? 28 : size === "large" ? 38 : 32;
      const radius = size === "small" ? RADIUS.md : RADIUS.lg;
      const fontSize = size === "small" ? TYPE.xs : TYPE.sm;

      const selectIdx = (idx) => {
        if (idx < 0 || idx >= items.length) return;
        const val = String(items[idx]?.props?.value ?? idx);
        setFormField(formKey, fieldName, val);
        clearFieldError(formKey, fieldName);
        setUiState(openKey, false);
      };

      let trigger = BaseButton.new(`${keyId}-sel-trig`)
        .w_full()
        .h(trigH)
        .flex()
        .flex_row()
        .items_center()
        .justify_between()
        .gap(8)
        .px(padX)
        .rounded(radius)
        .bg(isOpen ? t.hover : canvasBg)
        .border_1()
        .border_color(hasError ? t.blocked : isOpen ? t.accent : inputBorder)
        .disabled(disabled)
        .child(
          div()
            .min_w(0)
            .flex_1()
            .text_size(fontSize)
            .text_color(selectedItem ? t.foreground : t.dim)
            .truncate()
            .child(displayLabel)
        )
        .child(
          renderLucideIcon(isOpen ? "chevron-up" : "chevron-down", {
            size: 15,
            color: t.muted,
          })
        );

      if (disabled) {
        trigger = trigger.opacity(0.6).cursor_not_allowed();
      } else {
        trigger = trigger
          .map((el) =>
            focusable(el, `${keyId}-sel-trig`, {
              onMouseDown: () => noteTriggerMouseDown(openKey, isOpen),
            })
          )
          .cursor_pointer()
          .hover((s) => s.bg(t.hover).border_color(hasError ? t.blocked : t.muted))
          .focus((s) => s.border_color(hasError ? t.blocked : t.accent))
          .on_click(() => {
            if (suppressNextTriggerClick.delete(openKey)) return;
            if (isOpen) {
              // Enter / Space on BaseButton activates on_click while the menu
              // is open: commit the highlighted option and close.
              selectIdx(hlIdx);
              return;
            }
            setUiState(hlKey, selectedIdx >= 0 ? selectedIdx : 0);
            setUiState(openKey, true);
          })
          .on_key_down((e, cx) => {
            const k = e.key;
            if (k === "escape" && isOpen) {
              setUiState(openKey, false);
              cx.stop_propagation();
            } else if (k === "down") {
              if (!isOpen) {
                setUiState(openKey, true);
                setUiState(hlKey, selectedIdx >= 0 ? selectedIdx : 0);
              } else if (items.length > 0) {
                setUiState(hlKey, (hlIdx + 1) % items.length);
              }
              cx.stop_propagation();
            } else if (k === "up") {
              if (!isOpen) {
                setUiState(openKey, true);
                setUiState(hlKey, selectedIdx >= 0 ? selectedIdx : Math.max(0, items.length - 1));
              } else if (items.length > 0) {
                setUiState(hlKey, (hlIdx - 1 + items.length) % items.length);
              }
              cx.stop_propagation();
            } else if (k === "home" && isOpen && items.length > 0) {
              setUiState(hlKey, 0);
              cx.stop_propagation();
            } else if (k === "end" && isOpen && items.length > 0) {
              setUiState(hlKey, items.length - 1);
              cx.stop_propagation();
            }
          });
      }

      const menuEl = div()
        .when(triggerW > 0, (el) => el.w(triggerW))
        .when(triggerW <= 0, (el) => el.min_w(220))
        .max_h(300)
        .overflow_y_scroll()
        .flex()
        .flex_col()
        .py(4)
        .rounded(12)
        .bg(popoverBg)
        .border_1()
        .border_color(t.border)
        .shadow_md()
        .on_mouse_down_out(() => setUiState(openKey, false))
        .children(
          items.map((it, idx) => {
            const val = String(it?.props?.value ?? idx);
            const lbl = String(it?.props?.label ?? val);
            const isSel = String(current) === val;
            const isHl = idx === hlIdx;
            return div()
              .id(`${keyId}-sel-opt-${idx}`)
              .flex()
              .flex_row()
              .items_center()
              .justify_between()
              .gap(8)
              .px(10)
              .py(7)
              .bg(isSel ? t.selected : isHl ? t.hover : popoverBg)
              .hover((s) => s.bg(t.hover))
              .text_size(size === "small" ? TYPE.xs : TYPE.sm)
              .text_color(t.foreground)
              .cursor_pointer()
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click(() => selectIdx(idx))
              .child(lbl)
              .when(isSel, (el) => el.child(renderLucideIcon("check", { size: 14, color: t.accent })));
          })
        );

      return div()
        .id(`${keyId}-sel-wrap`)
        .w_full()
        .min_w(0)
        .on_size_change((sz) => {
          if (sz?.width && Math.abs(sz.width - triggerW) > 2) {
            setUiState(widthKey, Math.round(sz.width));
          }
        })
        .child(
          Popup.new(`${keyId}-sel-pop`, trigger)
            .anchor("top_left")
            .when(isOpen, (el) => el.content(menuEl))
        );
    }

    case "Input":
    case "TextArea": {
      const isArea = node.typeName === "TextArea";
      const isPassword = !isArea && p.type === "password";
      const fieldName = String(p.name ?? keyId);
      const formKey = activeFormKey || keyId;
      const disabled = controlsDisabled || Boolean(p.disabled);
      const hasError = Boolean(getFieldError(formKey, fieldName) || p.hasError);
      const size = p.size ?? "medium";
      const padX = isArea ? 12 : size === "small" ? 8 : size === "large" ? 12 : 11;
      const padY = isArea ? 8 : size === "small" ? 4 : size === "large" ? 8 : 6;
      const radius = isArea
        ? RADIUS.lg
        : size === "small"
        ? RADIUS.md
        : RADIUS.lg;

      if (!interactive || disabled) {
        const rawVal = String(p.value ?? "");
        const display = rawVal
          ? isPassword
            ? "•".repeat(rawVal.length)
            : rawVal
          : String(p.placeholder || "");
        return div()
          .w_full()
          .px(compact ? 8 : padX)
          .py(compact ? 4 : padY)
          .rounded(radius)
          .bg(disabled && interactive ? t.raised : canvasBg)
          .border_1()
          .border_color(hasError ? t.blocked : inputBorder)
          .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
          .text_color(t.dim)
          .when(disabled && interactive, (el) => el.opacity(0.65).cursor_not_allowed())
          .child(display);
      }

      const state = getTextState?.(formKey, fieldName, {
        kind: isArea ? "textarea" : "input",
        type: p.type ?? "text",
        placeholder: p.placeholder ?? "",
        value: p.value ?? "",
        rows: p.rows ?? 3,
      });
      if (!state) {
        return div().text_size(TYPE.sm).text_color(t.muted).child(String(p.placeholder ?? ""));
      }
      const isFocused = Boolean(ctx.isTextFocused?.(formKey, fieldName));
      const ringColor = hasError
        ? t.blocked + "40"
        : isFocused
        ? t.accent + "40"
        : "#00000000";
      const borderCol = hasError
        ? t.blocked
        : isFocused
        ? t.accent
        : inputBorder;
      const widget = (isArea ? Textarea.new(state) : Input.new(state))
        .w_full()
        .min_w(0)
        .px(padX)
        .py(padY)
        .rounded(radius)
        .bg(canvasBg)
        .border_1()
        .border_color(borderCol)
        .hover((s) => s.border_color(hasError ? t.blocked : isFocused ? t.accent : t.muted))
        .focus((s) => s.border_color(hasError ? t.blocked : t.accent))
        .text_size(TYPE.sm)
        .text_color(t.foreground);
      return div()
        .w_full()
        .min_w(0)
        .p(2)
        .rounded(radius + 2)
        .bg(ringColor)
        .on_mouse_down("left", (_e, cx) => {
          cx.stop_propagation();
          clearFieldError(formKey, fieldName);
        })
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
        .when(dir === "row", (el) => el.items_center())
        .flex_wrap()
        .gap(compact ? 6 : 12)
        .children(
          btns.map((b, i) =>
            renderButton(b, `${keyId}-b${i}`, {
              focusable,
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
        focusable,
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
      const isDestructive = p.type === "destructive" || p.appearance === "destructive";
      const size = p.size ?? "medium";
      const isCircle = p.shape === "circle";
      const dimPx =
        size === "3-extra-small"
          ? 20
          : size === "2-extra-small"
          ? 24
          : size === "extra-small"
          ? 28
          : size === "small"
          ? 32
          : size === "large"
          ? 40
          : 36;
      const squareRadius =
        size === "3-extra-small" || size === "2-extra-small"
          ? 3
          : size === "extra-small"
          ? RADIUS.sm
          : size === "small"
          ? 5
          : size === "large"
          ? RADIUS.lg
          : RADIUS.md;
      const iconPx =
        size === "3-extra-small"
          ? 12
          : size === "2-extra-small"
          ? 13
          : size === "extra-small"
          ? 14
          : size === "large"
          ? 18
          : 16;
      const isOpenUrl = act.kind === "open_url";
      const isSelected = Boolean(!isOpenUrl && staged && staged.message === act.message);
      const isSentChoice = Boolean(!isOpenUrl && !isSelected && sent && sent.message === act.message);
      const openUrl = isOpenUrl ? urlOpener(act.url) : null;
      const disabled = Boolean(p.disabled) || (isOpenUrl ? !interactive || !openUrl : controlsDisabled);
      const { bg, fg, borderColor, isSolidFill, hoverBg, activeBg, activeBorder } = resolveButtonColors(
        variant,
        isDestructive,
        isSelected,
        isSentChoice,
        t
      );

      const spec = extractIconSpec(p.icon);
      const hasShadow = !disabled && Boolean(bg) && variant === "primary" && !isDestructive;

      let btn = BaseButton.new(`${keyId}-ibtn`)
        .w(dimPx)
        .h(dimPx)
        .flex_none()
        .rounded(isCircle ? RADIUS.full : squareRadius)
        .when(Boolean(bg), (el) => el.bg(bg))
        .when(hasShadow, (el) => el.shadow_sm())
        [isSelected ? "border_2" : "border_1"]()
        .border_color(borderColor)
        .flex()
        .items_center()
        .justify_center()
        .text_color(fg)
        .disabled(disabled)
        .child(renderLucideIcon(spec, { size: iconPx, color: fg }));

      if (p.name) {
        btn = btn.tooltip(isOpenUrl && act.url ? `${p.name} (${act.url})` : String(p.name));
      }

      if (disabled) {
        btn = btn.opacity(isSentChoice ? 0.85 : 0.45).cursor_not_allowed();
      } else {
        btn = btn
          .map((el) => focusable(el, `${keyId}-ibtn`))
          .cursor_pointer()
          .hover((s) => (isSolidFill ? s.opacity(0.88) : s.bg(hoverBg)))
          .active((s) => {
            if (isSolidFill) return s.opacity(0.78);
            const next = s.bg(activeBg);
            return activeBorder ? next.border_color(activeBorder) : next;
          })
          .focus((s) => s.border_color(t.accent))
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

function resolveButtonColors(variant, isDestructive, isSelected, isSentChoice, t) {
  let bg = null;
  let fg = t.foreground;
  let borderColor = t.border;
  let isSolidFill = false;
  let hoverBg = t.hover;
  let activeBg = t.selected;
  let activeBorder = null;

  if (isDestructive) {
    if (variant === "primary") {
      bg = t.blocked;
      fg = t.accent_foreground;
      borderColor = t.blocked;
      isSolidFill = true;
    } else if (variant === "secondary") {
      bg = t.blocked + "14";
      fg = t.blocked;
      borderColor = t.blocked + "66";
      hoverBg = t.blocked + "26";
      activeBg = t.blocked + "33";
    } else {
      bg = null;
      fg = t.blocked;
      borderColor = "#00000000";
      hoverBg = t.blocked + "20";
      activeBg = t.blocked + "2e";
      activeBorder = t.blocked + "66";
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
    activeBorder = t.border;
  }

  // Layer staged/sent state on top of the React variant without colliding with primary's solid fill.
  if (isSelected) {
    borderColor = t.accent;
    if (!isSolidFill) bg = t.accent + "14";
  } else if (isSentChoice) {
    borderColor = t.done;
  }

  return { bg, fg, borderColor, isSolidFill, hoverBg, activeBg, activeBorder };
}

function renderFormButtons(buttonsNode, keyId, ctx) {
  const p = buttonsNode?.props ?? {};
  const btns = Array.isArray(p.buttons) ? p.buttons : [];
  const dir = p.direction === "column" ? "column" : "row";
  const firstActionIdx = btns.findIndex((b) => extractButtonAction(b).kind !== "open_url");
  return div()
    .flex()
    [dir === "row" ? "flex_row" : "flex_col"]()
    .when(dir === "row", (el) => el.items_center())
    .flex_wrap()
    .gap(ctx.compact ? 6 : 12)
    .children(
      btns.map((b, i) => {
        const variant = b?.props?.variant ?? "primary";
        return renderButton(b, `${keyId}-fb${i}`, {
          ...ctx,
          isDefaultFormBtn: i === firstActionIdx,
          onPress: (act) => {
            if (variant === "primary" && ctx.validateForm && !ctx.validateForm()) {
              return;
            }
            ctx.onFormSubmit?.(ctx.ctrlKey, act.label, act.message);
          },
        });
      })
    );
}

function renderButton(node, btnId, ctx) {
  const { t, ctrlKey, sent, staged, controlsDisabled, interactive, compact, onPress, focusable } = ctx;
  const p = node?.props ?? {};
  const act = extractButtonAction(node);
  const variant = p.variant ?? "primary";
  const isDestructive = p.type === "destructive" || p.buttonType === "destructive";
  const size = p.size ?? "medium";
  const isOpenUrl = act.kind === "open_url";
  const isSelected = Boolean(
    !isOpenUrl &&
      staged &&
      (onPress
        ? staged.buttonMessage != null
          ? staged.buttonMessage === act.message
          : Boolean(ctx.isDefaultFormBtn)
        : staged.message === act.message)
  );
  const isSentChoice = Boolean(
    !isOpenUrl &&
      !isSelected &&
      sent &&
      (onPress
        ? String(sent.message ?? "").split("\n")[0] === (act.message || act.label)
        : sent.message === act.message)
  );
  const openUrl = isOpenUrl ? urlOpener(act.url) : null;
  const disabled = Boolean(p.disabled) || (isOpenUrl ? !interactive || !openUrl : controlsDisabled);
  const { bg, fg, borderColor, isSolidFill, hoverBg, activeBg, activeBorder } = resolveButtonColors(
    variant,
    isDestructive,
    isSelected,
    isSentChoice,
    t
  );

  const px = compact
    ? 7
    : size === "extra-small"
    ? 8
    : size === "small"
    ? 10
    : size === "large"
    ? 16
    : 12;
  const py = compact
    ? 3
    : size === "extra-small"
    ? 4
    : size === "small"
    ? 5
    : size === "large"
    ? 10
    : 7;
  const radius = compact
    ? RADIUS.sm
    : size === "extra-small"
    ? RADIUS.sm
    : size === "small"
    ? 5
    : size === "large"
    ? RADIUS.lg
    : RADIUS.md;
  const fontSize = compact
    ? COMPACT_TYPE.sm
    : size === "extra-small" || size === "small"
    ? TYPE.xs
    : size === "large"
    ? TYPE.md
    : TYPE.sm;
  const hasShadow = !disabled && !compact && Boolean(bg) && variant === "primary" && !isDestructive;

  const leftSpec = p.iconLeft ? extractIconSpec(p.iconLeft) : null;
  const hasLeftIcon = Boolean(leftSpec && (leftSpec.name || leftSpec.category));
  const rightSpec = p.iconRight ? extractIconSpec(p.iconRight) : null;
  const hasRightIcon = Boolean(rightSpec && (rightSpec.name || rightSpec.category));
  const btnIconPx = size === "extra-small" || size === "small" ? 13 : size === "large" ? 16 : 14;

  let el = BaseButton.new(btnId)
    .flex()
    .flex_row()
    .items_center()
    .justify_center()
    .gap(6)
    .px(px)
    .py(py)
    .rounded(radius)
    .when(Boolean(bg), (b) => b.bg(bg))
    .when(hasShadow, (b) => b.shadow_sm())
    [isSelected ? "border_2" : "border_1"]()
    .border_color(borderColor)
    .text_size(fontSize)
    .font_medium()
    .text_color(fg)
    .disabled(disabled)
    .when(isSelected, (b) =>
      b.child(renderLucideIcon("check", { size: btnIconPx, color: isSolidFill ? fg : t.accent }))
    )
    .when(isSentChoice, (b) =>
      b.child(renderLucideIcon("check", { size: btnIconPx, color: t.done }))
    )
    .when(hasLeftIcon, (b) => b.child(renderLucideIcon(leftSpec, { size: btnIconPx, color: fg })))
    .child(act.label)
    .when(hasRightIcon, (b) => b.child(renderLucideIcon(rightSpec, { size: btnIconPx, color: fg })));

  if (p.tooltip) {
    el = el.tooltip(String(p.tooltip));
  } else if (isOpenUrl && act.url) {
    el = el.tooltip(String(act.url));
  }

  if (disabled) {
    el = el.opacity(isSentChoice ? 0.85 : 0.45).cursor_not_allowed();
  } else {
    el = el
      .map((el) => focusable(el, btnId))
      .cursor_pointer()
      .hover((s) => (isSolidFill ? s.opacity(0.88) : s.bg(hoverBg)))
      .active((s) => {
        if (isSolidFill) return s.opacity(0.78);
        const next = s.bg(activeBg);
        return activeBorder ? next.border_color(activeBorder) : next;
      })
      .focus((s) => s.border_color(t.accent))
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
