import { Background, PathBuilder, div } from "gpui-kit";
import { COMPACT_TYPE, RADIUS, TYPE } from "./ui-tokens.js";
import { chartPalette, selectablePlain } from "./render-shared.js";

// ── Shared helpers ──────────────────────────────────────────────────────────

// Immutable GPUI `Path` geometry cached per AST node so hover/tooltip
// re-renders reuse built paths instead of rebuilding PathBuilders every frame.
const chartPathCache = new WeakMap();

function getCachedPaths(node, sig, buildFn) {
  let bySig = chartPathCache.get(node);
  if (bySig?.has(sig)) return bySig.get(sig);
  const built = buildFn();
  if (!bySig) {
    bySig = new Map();
    chartPathCache.set(node, bySig);
  } else if (bySig.size >= 4) {
    bySig.clear();
  }
  bySig.set(sig, built);
  return built;
}

function hiddenSignature(hiddenSet) {
  return hiddenSet.size === 0 ? "" : Array.from(hiddenSet).sort((a, b) => a - b).join(",");
}

function canPaintPath() {
  return typeof window !== "undefined" && typeof window.paint_path === "function";
}

function paintPathEl(path, bg) {
  return window.paint_path(path, bg).absolute().inset_0();
}

function pctStr(v) {
  return `${v.toFixed(2)}%`;
}

function formatCompactNum(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return "0";
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(abs >= 1e13 ? 0 : 1)}T`;
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(abs >= 1e10 ? 0 : 1)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(abs >= 1e7 ? 0 : 1)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(abs >= 1e4 ? 0 : 1)}K`;
  if (abs === 0) return "0";
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toFixed(abs < 1 ? 2 : 1)));
}

// D3-style nice step inside a tight [lo, hi] domain so charts don't waste
// plot area rounding the domain up to the next power-of-10 step.
function computeTightTicks(rawMin, rawMax, targetCount = 6) {
  let lo = Number.isFinite(rawMin) ? rawMin : 0;
  let hi = Number.isFinite(rawMax) ? rawMax : 1;
  if (lo === hi) {
    if (lo === 0) hi = 1;
    else if (lo > 0) lo = 0;
    else hi = 0;
  }
  const span = hi - lo;
  const count = Math.max(2, targetCount);
  const roughStep = span / count;
  const pow10 = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const err = roughStep / pow10;
  let step;
  if (err >= Math.sqrt(50)) step = 10 * pow10;
  else if (err >= Math.sqrt(10)) step = 5 * pow10;
  else if (err >= Math.sqrt(2)) step = 2 * pow10;
  else step = pow10;

  const start = Math.ceil((lo - step * 1e-9) / step);
  const stop = Math.floor((hi + step * 1e-9) / step);
  const ticks = [];
  for (let i = start; i <= stop && ticks.length < 20; i++) {
    const val = i * step;
    ticks.push(Math.abs(val) < step * 1e-6 ? 0 : Number(val.toPrecision(10)));
  }
  if (ticks.length < 2) {
    return { min: lo, max: hi, ticks: [lo, hi] };
  }
  return { min: lo, max: hi, ticks };
}

function renderPositionedYAxis(ticks, toYPct, plotH, t) {
  const formatted = ticks.map((tk) => formatCompactNum(tk));
  const maxChars = Math.max(2, ...formatted.map((s) => s.length));
  const axisW = Math.max(32, maxChars * 7 + 12);
  return div()
    .relative()
    .w(axisW)
    .h(plotH)
    .flex_none()
    .children(
      ticks.map((tk, i) =>
        div()
          .absolute()
          .right(8)
          .top(pctStr(toYPct(tk)))
          .mt(-7)
          .text_size(TYPE.xs)
          .text_color(t.muted)
          .whitespace_nowrap()
          .child(formatted[i])
      )
    );
}

function renderPositionedXAxis(ticks, toXPct, t) {
  return div()
    .relative()
    .w_full()
    .h(18)
    .mt(5)
    .children(
      ticks.map((tk) => {
        const xp = toXPct(tk);
        const label = div()
          .text_size(TYPE.xs)
          .text_color(t.muted)
          .whitespace_nowrap()
          .child(formatCompactNum(tk));
        if (xp <= 2.5) {
          return div().absolute().top(0).left(0).child(label);
        }
        if (xp >= 97.5) {
          return div().absolute().top(0).right(0).child(label);
        }
        return div()
          .absolute()
          .top(0)
          .left(pctStr(xp))
          .ml(-32)
          .w(64)
          .flex()
          .justify_center()
          .child(label);
      })
    );
}

function normalizeSeries(rawSeries, clampNonNegative = false) {
  return (Array.isArray(rawSeries) ? rawSeries : []).map((s) => {
    const rawVals = s?.props?.values ?? s?.values;
    const values = Array.isArray(rawVals)
      ? rawVals.map((v) => {
          const n = Number(v);
          if (!Number.isFinite(n)) return 0;
          return clampNonNegative ? Math.max(0, n) : n;
        })
      : [];
    return {
      category: String(s?.props?.category ?? s?.category ?? ""),
      values,
    };
  });
}

function normalizeSlices(rawLabels, rawValues) {
  const labels = Array.isArray(rawLabels) ? rawLabels : [];
  const values = Array.isArray(rawValues) ? rawValues : [];
  if (labels.length > 0 && values.length > 0) {
    return labels.map((lbl, i) => ({
      label: String(lbl ?? ""),
      value: Math.max(0, Number(values[i]) || 0),
    }));
  }
  // Legacy Slice[] fallback
  return labels
    .map((item) => {
      const sp = item?.props ?? item;
      if (!sp || typeof sp !== "object") return null;
      return {
        label: String(sp.category ?? sp.label ?? ""),
        value: Math.max(0, Number(sp.value) || 0),
      };
    })
    .filter(Boolean);
}

function hexGradientFill(color, topHexAlpha = "99", bottomHexAlpha = "08", startPos = 0, endPos = 1) {
  if (typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color)) {
    const s0 = Math.max(0, Math.min(0.95, startPos));
    const s1 = Math.max(s0 + 0.04, Math.min(1, endPos));
    return Background.linear_gradient(
      180,
      Background.stop(color + topHexAlpha, s0),
      Background.stop(color + bottomHexAlpha, s1)
    );
  }
  return Background.solid(color).opacity(0.35);
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

// Key UI state (hidden series, hover, legend expansion) by chart identity so
// rewriting a page with a different chart at the same tree position starts fresh.
function chartStateBaseKey(keyId, node, itemNames) {
  const sig = `${node.typeName ?? ""}\x1f${node.statementId ?? ""}\x1f${itemNames.join("\x1f")}`;
  return `${keyId}-${hashString(sig)}`;
}

function makeHoverSetter(hoverKey, idx, getUiState, setUiState) {
  return (hovered) => {
    if (hovered) {
      setUiState(hoverKey, idx);
    } else if (getUiState(hoverKey, -1) === idx) {
      setUiState(hoverKey, -1);
    }
  };
}

function getHiddenSet(hiddenKey, getUiState) {
  const raw = getUiState(hiddenKey, null);
  return new Set(Array.isArray(raw) ? raw : []);
}

function toggleHiddenIndex(hiddenKey, idx, totalCount, getUiState, setUiState) {
  const hidden = getHiddenSet(hiddenKey, getUiState);
  if (hidden.has(idx)) {
    hidden.delete(idx);
  } else if (hidden.size + 1 < totalCount) {
    hidden.add(idx);
  }
  setUiState(hiddenKey, Array.from(hidden));
}

function renderAxisCaption(xLabel, yLabel, t, compact) {
  if (compact || (!xLabel && !yLabel)) return null;
  const row = div()
    .w_full()
    .flex()
    .flex_row()
    .justify_center()
    .items_center()
    .gap(14)
    .text_size(TYPE.xs);
  if (xLabel) {
    row.child(
      div()
        .flex()
        .flex_row()
        .gap(4)
        .child(div().text_color(t.dim).child("X-Axis:"))
        .child(div().text_color(t.foreground).font_medium().child(String(xLabel)))
    );
  }
  if (yLabel) {
    row.child(
      div()
        .flex()
        .flex_row()
        .gap(4)
        .child(div().text_color(t.dim).child("Y-Axis:"))
        .child(div().text_color(t.foreground).font_medium().child(String(yLabel)))
    );
  }
  return row;
}

function estimateLegendItemWidth(it) {
  const labelChars = String(it.label ?? "").length;
  const metaChars = it.meta != null ? String(it.meta).length : 0;
  return 10 + 6 + labelChars * 6.8 + (metaChars > 0 ? 6 + metaChars * 6.8 : 0) + 8 + 12;
}

function renderInlineLegend(items, opts) {
  const {
    t,
    compact,
    interactive,
    keyId,
    stateBase,
    getUiState,
    setUiState,
    focusable,
    hiddenSet,
    onToggle,
    onHover,
  } = opts;
  if (compact || items.length === 0) return null;

  const LINE_BUDGET = 740;
  const TOGGLE_BTN_W = 92;
  const totalEstW = items.reduce((acc, it) => acc + estimateLegendItemWidth(it), 0);
  const canCollapse = Boolean(stateBase && getUiState && setUiState && totalEstW > LINE_BUDGET && items.length > 3);
  const expandKey = canCollapse ? `${stateBase}-leg-exp` : null;
  const isExpanded = canCollapse && interactive ? Boolean(getUiState(expandKey, false)) : false;

  let visibleCount = items.length;
  if (canCollapse && !isExpanded) {
    let used = 0;
    visibleCount = 0;
    for (const it of items) {
      const w = estimateLegendItemWidth(it);
      if (visibleCount > 0 && used + w > LINE_BUDGET - TOGGLE_BTN_W) break;
      used += w;
      visibleCount++;
    }
    if (visibleCount >= items.length) visibleCount = items.length;
  }
  const showToggle = canCollapse && (isExpanded || visibleCount < items.length);
  const displayItems = showToggle && !isExpanded ? items.slice(0, visibleCount) : items;

  const container = div()
    .w_full()
    .flex()
    .flex_row()
    .when(!showToggle || isExpanded, (el) => el.flex_wrap())
    .justify_center()
    .items_center()
    .gap(12)
    .children(
      displayItems.map((it, idx) => {
        const isHidden = hiddenSet?.has(idx) ?? false;
        let row = div()
          .flex()
          .flex_row()
          .items_center()
          .gap(6)
          .px(4)
          .py(2)
          .rounded(RADIUS.sm)
          .when(isHidden, (el) => el.opacity(0.3))
          .child(div().w(10).h(10).flex_none().rounded(2).bg(it.color))
          .child(
            div()
              .text_size(TYPE.xs)
              .text_color(t.foreground)
              .whitespace_nowrap()
              .child(selectablePlain(`${keyId}-il-${idx}`, it.label, interactive && !onToggle, t.foreground))
          );
        if (it.meta != null) {
          row = row.child(
            div()
              .text_size(TYPE.xs)
              .text_color(t.muted)
              .whitespace_nowrap()
              .child(String(it.meta))
          );
        }
        if (interactive && (onToggle || onHover)) {
          row = row
            .id(`${keyId}-ib-${idx}`)
            .cursor_pointer()
            .hover((s) => s.bg(t.raised));
          if (onToggle) {
            row = row
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click((_e, cx) => {
                cx?.stop_propagation?.();
                onToggle(idx);
              });
          }
          if (onHover) {
            row = row.on_hover((hovered) => onHover(idx, hovered));
          }
        }
        return row;
      })
    );

  if (showToggle) {
    const hiddenCount = items.length - visibleCount;
    const toggleLabel = isExpanded ? "Show Less ▴" : `${hiddenCount} more ▾`;
    const toggleFn = () => setUiState(expandKey, !isExpanded);
    let btn = div()
      .id(`${keyId}-leg-more`)
      .flex_none()
      .px(6)
      .py(2)
      .rounded(RADIUS.sm)
      .border_1()
      .border_color("#00000000")
      .text_size(TYPE.xs)
      .text_color(t.foreground)
      .whitespace_nowrap()
      .child(toggleLabel);
    if (interactive) {
      btn = btn
        .map((el) => (focusable ? focusable(el, `${stateBase}-leg-more`) : el))
        .cursor_pointer()
        .hover((s) => s.bg(t.raised))
        .focus((s) => s.border_color(t.accent))
        .on_click((_e, cx) => {
          cx?.stop_propagation?.();
          toggleFn();
        })
        .on_key_down((e, cx) => {
          if (e.key === "enter" || e.key === "space") {
            toggleFn();
            cx.stop_propagation();
          }
        });
    }
    container.child(btn);
  }

  return container;
}

function renderStackedLegend(items, opts) {
  const { t, compact, interactive, keyId, hiddenSet, hoveredIdx, onToggle, onHover } = opts;
  if (compact || items.length === 0) return null;
  let list = div()
    .w_full()
    .flex()
    .flex_col()
    .gap(2)
    .children(
      items.map((it, idx) => {
        const isHidden = hiddenSet?.has(idx) ?? false;
        const isHovered = hoveredIdx === idx;
        let row = div()
          .w_full()
          .h(32)
          .flex_none()
          .flex()
          .flex_row()
          .items_center()
          .justify_between()
          .gap(10)
          .px(8)
          .py(4)
          .rounded(RADIUS.md)
          .when(isHovered, (el) => el.bg(t.raised))
          .when(isHidden, (el) => el.opacity(0.3))
          .child(
            div()
              .flex()
              .flex_row()
              .items_center()
              .gap(8)
              .min_w(0)
              .child(div().w(10).h(10).flex_none().rounded(2).bg(it.color))
              .child(
                div()
                  .text_size(TYPE.sm)
                  .text_color(t.foreground)
                  .truncate()
                  .child(String(it.label))
              )
          )
          .child(
            div()
              .flex_none()
              .text_size(TYPE.sm)
              .text_color(t.foreground)
              .child(String(it.rightText ?? ""))
          );
        if (interactive) {
          row = row
            .id(`${keyId}-sl-${idx}`)
            .cursor_pointer()
            .hover((s) => s.bg(t.raised))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => {
              cx?.stop_propagation?.();
              onToggle?.(idx);
            })
            .on_hover((hovered) => onHover?.(idx, hovered));
        }
        return row;
      })
    );
  if (items.length > 9) {
    list = list.h(296).overflow_y_scrollbar();
  }
  return list;
}

function renderChartTooltip(title, rows, opts) {
  // `x` (percent of the parent's width) puts the card beside the hovered
  // column or point, on whichever side has room, like Recharts' cursor-following
  // tooltip; without it the card sits in a top corner.
  const { t, popoverBg, alignRight = false, x = null, top = 6 } = opts;
  let card = div()
    .absolute()
    .top(top)
    .map((el) =>
      x == null
        ? alignRight
          ? el.right(8)
          : el.left(8)
        : x < 50
        ? el.left(`${x.toFixed(2)}%`).ml(12)
        : el.right(`${(100 - x).toFixed(2)}%`).mr(12)
    )
    .min_w(128)
    .max_w(240)
    .p(8)
    .rounded(10)
    .bg(popoverBg)
    .border_1()
    .border_color(t.border)
    .shadow_md()
    .flex()
    .flex_col()
    .gap(5);

  if (title) {
    card = card
      .child(
        div()
          .text_size(TYPE.xs)
          .font_semibold()
          .text_color(t.foreground)
          .child(String(title))
      )
      .child(div().w_full().h(1).bg(t.border));
  }
  rows.forEach((r, ri) => {
    if (ri > 0) {
      card = card.child(div().w_full().h(1).bg(t.border).opacity(0.45));
    }
    card = card.child(
      div()
        .w_full()
        .flex()
        .flex_row()
        .items_center()
        .justify_between()
        .gap(10)
        .child(
          div()
            .flex()
            .flex_row()
            .items_center()
            .gap(6)
            .min_w(0)
            .when(Boolean(r.color), (el) =>
              el.child(div().w(10).h(10).flex_none().rounded(2).bg(r.color))
            )
            .child(div().text_size(TYPE.xs).text_color(t.muted).child(String(r.label)))
        )
        .child(
          div()
            .flex_none()
            .text_size(TYPE.xs)
            .font_medium()
            .text_color(t.foreground)
            .child(String(r.value))
        )
    );
  });
  return card;
}

// ── Vector path builders ────────────────────────────────────────────────────

function buildDashedHGrid(yPcts, color) {
  const b = PathBuilder.stroke(1).dash_array([3, 3]);
  for (const yp of yPcts) {
    b.move_to("0%", pctStr(yp)).line_to("100%", pctStr(yp));
  }
  return paintPathEl(b.build(), Background.solid(color).opacity(0.45));
}

function buildDashedVGrid(xPcts, color) {
  const b = PathBuilder.stroke(1).dash_array([3, 3]);
  for (const xp of xPcts) {
    b.move_to(pctStr(xp), "0%").line_to(pctStr(xp), "100%");
  }
  return paintPathEl(b.build(), Background.solid(color).opacity(0.4));
}

/**
 * Fritsch-Carlson monotone cubic tangents so `natural` curves are smooth
 * and never overshoot data extrema.
 */
function computeMonotoneTangents(pts) {
  const n = pts.length;
  const m = new Array(n).fill(0);
  if (n < 2) return m;
  const dx = [];
  const dy = [];
  const slopes = [];
  for (let i = 0; i < n - 1; i++) {
    const dxi = Math.max(1e-6, pts[i + 1].x - pts[i].x);
    const dyi = pts[i + 1].y - pts[i].y;
    dx.push(dxi);
    dy.push(dyi);
    slopes.push(dyi / dxi);
  }
  m[0] = slopes[0];
  m[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      m[i] = 0;
    } else {
      m[i] = (slopes[i - 1] + slopes[i]) / 2;
    }
  }
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(slopes[i]) < 1e-9) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = m[i] / slopes[i];
      const b = m[i + 1] / slopes[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const s = 3 / h;
        m[i] = s * a * slopes[i];
        m[i + 1] = s * b * slopes[i];
      }
    }
  }
  return m;
}

function appendSeriesCurve(builder, pts, variant, reverse = false) {
  const list = reverse ? [...pts].reverse() : pts;
  const n = list.length;
  if (n === 0) return;
  if (variant === "step") {
    for (let i = 1; i < n; i++) {
      const prev = list[i - 1];
      const curr = list[i];
      const midX = (prev.x + curr.x) / 2;
      builder.line_to(pctStr(midX), pctStr(prev.y));
      builder.line_to(pctStr(midX), pctStr(curr.y));
      builder.line_to(pctStr(curr.x), pctStr(curr.y));
    }
    return;
  }
  if (variant === "linear" || n < 3) {
    for (let i = 1; i < n; i++) {
      builder.line_to(pctStr(list[i].x), pctStr(list[i].y));
    }
    return;
  }
  // Natural smooth monotone cubic bezier.
  // GPUI PathBuilder.cubic_bezier_to takes (to_x, to_y, ctrl_a_x, ctrl_a_y, ctrl_b_x, ctrl_b_y).
  const tangents = computeMonotoneTangents(pts);
  for (let i = 1; i < n; i++) {
    const p0 = list[i - 1];
    const p1 = list[i];
    const orig0 = reverse ? n - i : i - 1;
    const orig1 = reverse ? n - 1 - i : i;
    const dx = (p1.x - p0.x) / 3;
    const c1x = p0.x + dx;
    const c1y = Math.max(0, Math.min(100, p0.y + tangents[orig0] * dx));
    const c2x = p1.x - dx;
    const c2y = Math.max(0, Math.min(100, p1.y - tangents[orig1] * dx));
    builder.cubic_bezier_to(
      pctStr(p1.x),
      pctStr(p1.y),
      pctStr(c1x),
      pctStr(c1y),
      pctStr(c2x),
      pctStr(c2y)
    );
  }
}

/**
 * Builds a filled annular sector (or pie wedge when innerR === 0) in pixel space.
 * Splits arcs >= 180 deg into two halves so GPUI's arc_to never degenerates.
 */
function buildArcSectorPath(cx, cy, innerR, outerR, startAngle, endAngle, roundCaps = false) {
  const sweep = endAngle - startAngle;
  if (sweep <= 1e-4) return null;
  const clampedSweep = Math.min(sweep, Math.PI * 2 - 1e-4);
  const a0 = startAngle;
  const a1 = startAngle + clampedSweep;
  const b = PathBuilder.fill();

  const ox0 = cx + outerR * Math.cos(a0);
  const oy0 = cy + outerR * Math.sin(a0);
  const ox1 = cx + outerR * Math.cos(a1);
  const oy1 = cy + outerR * Math.sin(a1);

  b.move_to(ox0, oy0);
  if (clampedSweep > Math.PI * 0.98) {
    const aMid = a0 + clampedSweep / 2;
    b.arc_to(outerR, outerR, 0, false, true, cx + outerR * Math.cos(aMid), cy + outerR * Math.sin(aMid));
    b.arc_to(outerR, outerR, 0, false, true, ox1, oy1);
  } else {
    b.arc_to(outerR, outerR, 0, clampedSweep > Math.PI, true, ox1, oy1);
  }

  if (innerR > 0.5) {
    const ix1 = cx + innerR * Math.cos(a1);
    const iy1 = cy + innerR * Math.sin(a1);
    const ix0 = cx + innerR * Math.cos(a0);
    const iy0 = cy + innerR * Math.sin(a0);
    const capR = (outerR - innerR) / 2;

    if (roundCaps && capR > 0.5 && clampedSweep < Math.PI * 1.98) {
      b.arc_to(capR, capR, 0, false, true, ix1, iy1);
    } else {
      b.line_to(ix1, iy1);
    }

    if (clampedSweep > Math.PI * 0.98) {
      const aMid = a0 + clampedSweep / 2;
      b.arc_to(innerR, innerR, 0, false, false, cx + innerR * Math.cos(aMid), cy + innerR * Math.sin(aMid));
      b.arc_to(innerR, innerR, 0, false, false, ix0, iy0);
    } else {
      b.arc_to(innerR, innerR, 0, clampedSweep > Math.PI, false, ix0, iy0);
    }

    if (roundCaps && capR > 0.5 && clampedSweep < Math.PI * 1.98) {
      b.arc_to(capR, capR, 0, false, true, ox0, oy0);
    }
  } else if (clampedSweep < Math.PI * 1.98) {
    b.line_to(cx, cy);
  }

  b.close();
  return b.build();
}

// ── Main Chart Renderer ─────────────────────────────────────────────────────

// Like Recharts' preserveStartEnd interval: past a dozen categories, always show
// the first and last x labels plus every k-th in between, dropping the last
// regular tick when it would crowd the final label.
function showXLabel(i, n, compact) {
  if (i === n - 1) return true;
  const step = Math.ceil(n / (compact ? 8 : 12));
  return i % step === 0 && n - 1 - i > step / 2;
}

export function renderChartNode(node, keyId, _activeFormKey, ctx) {
  const { t, canvasBg, popoverBg, interactive, compact, getUiState, setUiState, focusable } = ctx;
  const sel = interactive && !compact;
  const p = node.props ?? {};
  const palette = chartPalette(t);

  switch (node.typeName) {
    case "SingleStackedBarChart": {
      const slices = normalizeSlices(p.labels, p.values);
      if (slices.length === 0 || slices.every((s) => s.value <= 0)) return div();
      const stateBase = chartStateBaseKey(keyId, node, slices.map((s) => s.label));
      const hiddenKey = `${stateBase}-hidden`;
      const hoverKey = `${stateBase}-hover`;
      const hiddenSet = interactive ? getHiddenSet(hiddenKey, getUiState) : new Set();
      const hoveredIdx = interactive ? Number(getUiState(hoverKey, -1)) : -1;

      const visibleEntries = slices
        .map((s, i) => ({ ...s, origIdx: i, color: palette[i % palette.length] }))
        .filter((s) => !hiddenSet.has(s.origIdx) && s.value > 0);
      const total = visibleEntries.reduce((acc, s) => acc + s.value, 0);

      const barTrack = div()
        .w_full()
        .h(compact ? 10 : 20)
        .rounded(RADIUS.md)
        .bg(canvasBg)
        .border_1()
        .border_color(t.border)
        .p(compact ? 1 : 2)
        .flex()
        .flex_row()
        .gap(1);

      let hoverMidPct = 50;
      if (total > 0) {
        let cumPct = 0;
        visibleEntries.forEach((entry, vi) => {
          const pct = Math.max(1.5, (entry.value / total) * 100);
          if (hoveredIdx === entry.origIdx) {
            hoverMidPct = Math.min(95, Math.max(5, cumPct + pct / 2));
          }
          cumPct += pct;
          const isFirst = vi === 0;
          const isLast = vi === visibleEntries.length - 1;
          const isDimmed = hoveredIdx >= 0 && hoveredIdx !== entry.origIdx;
          let seg = div()
            .relative()
            .h_full()
            .w(`${pct.toFixed(2)}%`)
            .bg(entry.color)
            .when(isFirst, (el) => el.rounded_l(RADIUS.sm))
            .when(isLast, (el) => el.rounded_r(RADIUS.sm))
            .when(isDimmed, (el) => el.opacity(0.4))
            .child(
              div()
                .absolute()
                .left(4)
                .right(4)
                .top("50%")
                .h(1)
                .bg("#ffffff")
                .opacity(0.28)
            );
          if (interactive && !compact) {
            seg = seg
              .id(`${keyId}-ssb-${entry.origIdx}`)
              .cursor_pointer()
              .on_hover(makeHoverSetter(hoverKey, entry.origIdx, getUiState, setUiState));
          }
          barTrack.child(seg);
        });
      }

      const legendItems = slices.map((s, i) => {
        const pct = total > 0 && !hiddenSet.has(i) ? `${((s.value / total) * 100).toFixed(1)}%` : "0%";
        return {
          label: s.label,
          meta: pct,
          color: palette[i % palette.length],
        };
      });

      const hoveredSlice = hoveredIdx >= 0 && hoveredIdx < slices.length ? slices[hoveredIdx] : null;
      const hoveredPct = hoveredSlice && total > 0 ? ((hoveredSlice.value / total) * 100).toFixed(1) : "0.0";

      return div()
        .relative()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(compact ? 4 : 10)
        .child(barTrack)
        .when(!compact && legendItems.length > 0, (el) =>
          el
            .child(div().w_full().h(1).bg(t.border))
            .child(
              renderInlineLegend(legendItems, {
                t,
                compact,
                interactive,
                keyId,
                stateBase,
                getUiState,
                setUiState,
                focusable,
                hiddenSet,
                onToggle: (idx) => toggleHiddenIndex(hiddenKey, idx, slices.length, getUiState, setUiState),
                onHover: (idx, hovered) => makeHoverSetter(hoverKey, idx, getUiState, setUiState)(hovered),
              })
            )
        )
        .when(Boolean(hoveredSlice) && !compact, (el) =>
          el.child(
            renderChartTooltip(
              hoveredSlice.label,
              [
                {
                  color: palette[hoveredIdx % palette.length],
                  label: "Value",
                  value: formatCompactNum(hoveredSlice.value),
                },
                {
                  color: palette[hoveredIdx % palette.length],
                  label: "Percentage",
                  value: `${hoveredPct}%`,
                },
              ],
              { t, popoverBg, x: hoverMidPct, top: 26 }
            )
          )
        );
    }

    case "PieChart": {
      const slices = [...normalizeSlices(p.labels, p.values)].sort((a, b) => b.value - a.value);
      if (slices.length === 0 || slices.every((s) => s.value <= 0)) return div();
      const isDonut = p.variant === "donut";
      const isSemi = p.appearance === "semiCircular";
      const stateBase = chartStateBaseKey(keyId, node, slices.map((s) => s.label));
      const hiddenKey = `${stateBase}-hidden`;
      const hoverKey = `${stateBase}-hover`;
      const hiddenSet = interactive ? getHiddenSet(hiddenKey, getUiState) : new Set();
      const hoveredIdx = interactive ? Number(getUiState(hoverKey, -1)) : -1;

      const visibleEntries = slices
        .map((s, i) => ({ ...s, origIdx: i, color: palette[i % palette.length] }))
        .filter((s) => !hiddenSet.has(s.origIdx) && s.value > 0);
      const total = visibleEntries.reduce((acc, s) => acc + s.value, 0);

      const svgW = compact ? (isSemi ? 132 : 96) : isSemi ? 380 : 296;
      const svgH = compact ? (isSemi ? 72 : 96) : isSemi ? 210 : 296;
      const cx = svgW / 2;
      const cy = isSemi ? svgH - 12 : svgH / 2;
      const outerR = isSemi ? Math.min(svgW * 0.45, svgH - 20) : svgW * 0.45;
      const bandInnerR = isDonut ? outerR * 0.9 : 0;
      const holeR = isDonut ? bandInnerR * 0.28 : 0;

      const startAngleBase = isSemi ? -Math.PI : -Math.PI / 2;
      const totalSweep = isSemi ? Math.PI : Math.PI * 2;
      const padAngle = visibleEntries.length > 1 && isDonut ? (0.5 * Math.PI) / 180 : 0;

      const graphic = div().relative().w(svgW).h(svgH).flex_none();

      if (canPaintPath() && total > 0) {
        const pieSig = `pie:${compact ? 1 : 0}:${isDonut ? 1 : 0}:${isSemi ? 1 : 0}:${hiddenSignature(hiddenSet)}`;
        const sectors = getCachedPaths(node, pieSig, () => {
          const out = [];
          let curAngle = startAngleBase;
          for (const entry of visibleEntries) {
            const share = entry.value / total;
            const rawSweep = share * totalSweep;
            const a0 = curAngle + padAngle / 2;
            const a1 = curAngle + Math.max(0.01, rawSweep - padAngle / 2);
            curAngle += rawSweep;
            out.push({
              origIdx: entry.origIdx,
              a0,
              a1,
              trackPath: isDonut ? buildArcSectorPath(cx, cy, holeR, bandInnerR - 1, a0, a1, false) : null,
              bandPath: isDonut ? buildArcSectorPath(cx, cy, bandInnerR, outerR, a0, a1, false) : null,
              wedgePath: !isDonut ? buildArcSectorPath(cx, cy, 0, outerR, a0, a1, false) : null,
            });
          }
          return out;
        });

        for (const sec of sectors) {
          const color = palette[sec.origIdx % palette.length];
          const isHovered = hoveredIdx === sec.origIdx;
          const isDimmed = hoveredIdx >= 0 && !isHovered;
          const canPop = isHovered && !compact && sec.a1 - sec.a0 < Math.PI * 2 - 1e-4;
          let trackPath = sec.trackPath;
          let bandPath = sec.bandPath;
          let wedgePath = sec.wedgePath;
          if (canPop) {
            const midA = (sec.a0 + sec.a1) / 2;
            const popCx = cx + Math.cos(midA) * 8;
            const popCy = cy + Math.sin(midA) * 8;
            if (isDonut) {
              trackPath = buildArcSectorPath(popCx, popCy, holeR, bandInnerR - 1, sec.a0, sec.a1, false);
              bandPath = buildArcSectorPath(popCx, popCy, bandInnerR, outerR, sec.a0, sec.a1, false);
            } else {
              wedgePath = buildArcSectorPath(popCx, popCy, 0, outerR, sec.a0, sec.a1, false);
            }
          }
          if (isDonut) {
            if (trackPath) {
              graphic.child(
                paintPathEl(trackPath, Background.solid(t.raised).opacity(isDimmed ? 0.35 : 0.92))
              );
            }
            if (bandPath) {
              graphic.child(
                paintPathEl(bandPath, Background.solid(color).opacity(isDimmed ? 0.3 : 1))
              );
            }
          } else if (wedgePath) {
            graphic.child(
              paintPathEl(wedgePath, Background.solid(color).opacity(isDimmed ? 0.3 : 1))
            );
          }

          if (interactive && !compact) {
            const midA = (sec.a0 + sec.a1) / 2;
            const hitR = isDonut ? (holeR + outerR) / 2 : outerR * 0.62;
            const hitSize = Math.max(22, Math.min(48, Math.round(outerR * Math.sin(Math.min(Math.PI / 2, (sec.a1 - sec.a0) / 2)))));
            const hx = Math.round(cx + hitR * Math.cos(midA) - hitSize / 2);
            const hy = Math.round(cy + hitR * Math.sin(midA) - hitSize / 2);
            graphic.child(
              div()
                .id(`${keyId}-phit-${sec.origIdx}`)
                .absolute()
                .left(hx)
                .top(hy)
                .w(hitSize)
                .h(hitSize)
                .rounded(RADIUS.full)
                .cursor_pointer()
                .on_hover(makeHoverSetter(hoverKey, sec.origIdx, getUiState, setUiState))
            );
          }
        }
      }

      const legendItems = slices.map((s, i) => {
        const pct = total > 0 && !hiddenSet.has(i) ? `${((s.value / total) * 100).toFixed(1)}%` : "0.0%";
        return {
          label: s.label,
          rightText: pct,
          color: palette[i % palette.length],
        };
      });

      if (compact) {
        return div().w_full().min_w(0).flex().justify_center().child(graphic);
      }

      return div()
        .relative()
        .w_full()
        .min_w(0)
        .flex()
        .flex_row()
        .items_center()
        .gap(20)
        .child(div().flex_1().min_w(0).flex().items_center().justify_center().child(graphic))
        .when(legendItems.length > 0, (el) =>
          el.child(
            div()
              .flex_1()
              .min_w(0)
              .flex()
              .flex_col()
              .justify_center()
              .child(
                renderStackedLegend(legendItems, {
                  t,
                  compact,
                  interactive,
                  keyId,
                  hiddenSet,
                  hoveredIdx,
                  onToggle: (idx) => toggleHiddenIndex(hiddenKey, idx, slices.length, getUiState, setUiState),
                  onHover: (idx, hovered) => makeHoverSetter(hoverKey, idx, getUiState, setUiState)(hovered),
                })
              )
          )
        );
    }

    case "RadialChart": {
      const slices = [...normalizeSlices(p.labels, p.values)].sort((a, b) => b.value - a.value);
      if (slices.length === 0 || slices.every((s) => s.value <= 0)) return div();
      const stateBase = chartStateBaseKey(keyId, node, slices.map((s) => s.label));
      const hiddenKey = `${stateBase}-hidden`;
      const hoverKey = `${stateBase}-hover`;
      const hiddenSet = interactive ? getHiddenSet(hiddenKey, getUiState) : new Set();
      const hoveredIdx = interactive ? Number(getUiState(hoverKey, -1)) : -1;

      const visibleEntries = slices
        .map((s, i) => ({ ...s, origIdx: i, color: palette[i % palette.length] }))
        .filter((s) => !hiddenSet.has(s.origIdx));
      const maxVal = Math.max(...visibleEntries.map((s) => s.value), 1);
      const total = visibleEntries.reduce((acc, s) => acc + s.value, 0);

      const size = compact ? 96 : 296;
      const cx = size / 2;
      const cy = size / 2;
      const maxR = size * 0.45;
      const minR = maxR * 0.25;
      const n = Math.max(1, visibleEntries.length);
      const bandStep = (maxR - minR) / n;
      const barGap = 2;

      const graphic = div().relative().w(size).h(size).flex_none();

      if (canPaintPath() && visibleEntries.length > 0) {
        const radSig = `rad:${compact ? 1 : 0}:${hiddenSignature(hiddenSet)}`;
        const rings = getCachedPaths(node, radSig, () =>
          visibleEntries.map((entry, idx) => {
            // Largest item sits on the innermost ring, matching React's RadialBars.
            const innerR = minR + idx * bandStep + barGap;
            const outerR = minR + (idx + 1) * bandStep;
            const sweep = (entry.value / maxVal) * Math.PI * 2;
            const arcPath =
              sweep > 0.01
                ? buildArcSectorPath(cx, cy, innerR, outerR, -Math.PI / 2, -Math.PI / 2 + sweep, true)
                : null;
            return { origIdx: entry.origIdx, innerR, outerR, sweep, arcPath };
          })
        );
        for (const ring of rings) {
          const color = palette[ring.origIdx % palette.length];
          const isDimmed = hoveredIdx >= 0 && hoveredIdx !== ring.origIdx;
          if (ring.arcPath) {
            graphic.child(paintPathEl(ring.arcPath, Background.solid(color).opacity(isDimmed ? 0.3 : 1)));
          }
          if (interactive && !compact && ring.sweep > 0.01) {
            const midA = -Math.PI / 2 + Math.min(ring.sweep / 2, Math.PI * 0.75);
            const midR = (ring.innerR + ring.outerR) / 2;
            const hitSize = Math.max(12, Math.round(ring.outerR - ring.innerR));
            const hx = Math.round(cx + midR * Math.cos(midA) - hitSize / 2);
            const hy = Math.round(cy + midR * Math.sin(midA) - hitSize / 2);
            graphic.child(
              div()
                .id(`${keyId}-rhit-${ring.origIdx}`)
                .absolute()
                .left(hx)
                .top(hy)
                .w(hitSize)
                .h(hitSize)
                .rounded(RADIUS.full)
                .cursor_pointer()
                .on_hover(makeHoverSetter(hoverKey, ring.origIdx, getUiState, setUiState))
            );
          }
        }
      }

      const legendItems = slices.map((s, i) => {
        const pct = total > 0 && !hiddenSet.has(i) ? `${((s.value / total) * 100).toFixed(1)}%` : "0.0%";
        return {
          label: s.label,
          rightText: pct,
          color: palette[i % palette.length],
        };
      });

      if (compact) {
        return div().w_full().min_w(0).flex().justify_center().child(graphic);
      }

      return div()
        .relative()
        .w_full()
        .min_w(0)
        .flex()
        .flex_row()
        .items_center()
        .gap(20)
        .child(div().flex_1().min_w(0).flex().items_center().justify_center().child(graphic))
        .when(legendItems.length > 0, (el) =>
          el.child(
            div()
              .flex_1()
              .min_w(0)
              .flex()
              .flex_col()
              .justify_center()
              .child(
                renderStackedLegend(legendItems, {
                  t,
                  compact,
                  interactive,
                  keyId,
                  hiddenSet,
                  hoveredIdx,
                  onToggle: (idx) => toggleHiddenIndex(hiddenKey, idx, slices.length, getUiState, setUiState),
                  onHover: (idx, hovered) => makeHoverSetter(hoverKey, idx, getUiState, setUiState)(hovered),
                })
              )
          )
        );
    }

    case "BarChart": {
      const labels = Array.isArray(p.labels) ? p.labels : [];
      const seriesList = normalizeSeries(p.series, true);
      if (labels.length === 0 || seriesList.length === 0) return div();
      const stateBase = chartStateBaseKey(keyId, node, seriesList.map((s) => s.category));
      const hiddenKey = `${stateBase}-hidden`;
      const hoverKey = `${stateBase}-hover`;
      const hiddenSet = interactive ? getHiddenSet(hiddenKey, getUiState) : new Set();
      const hoveredCol = interactive ? Number(getUiState(hoverKey, -1)) : -1;

      const visibleSeries = seriesList
        .map((s, si) => ({ ...s, origIdx: si, color: palette[si % palette.length] }))
        .filter((s) => !hiddenSet.has(s.origIdx));
      const isStacked = p.variant === "stacked" && visibleSeries.length > 1;

      let rawMax = 0;
      if (isStacked) {
        for (let li = 0; li < labels.length; li++) {
          const sum = visibleSeries.reduce((acc, s) => acc + (s.values[li] ?? 0), 0);
          if (sum > rawMax) rawMax = sum;
        }
      } else {
        for (const s of visibleSeries) {
          for (const v of s.values) if (v > rawMax) rawMax = v;
        }
      }
      const chartH = compact ? 64 : Math.max(80, Number(p.height) ? Number(p.height) - 36 : 260);
      const yTickTarget = Math.max(2, Math.floor(chartH / 40));
      const { max: yMax, ticks } = computeTightTicks(0, rawMax <= 0 ? 1 : rawMax, yTickTarget);
      const toYPct = (v) => ((yMax - v) / Math.max(1e-6, yMax)) * 100;

      const gridYPcts = ticks.filter((tk) => tk > 0).map((tk) => toYPct(tk));
      const denseCols = labels.length > 12;
      const maxBarW = compact ? 10 : 16;

      const cols = labels.map((lbl, li) => {
        const isColHovered = hoveredCol === li;
        let barGroup;
        if (isStacked) {
          const segs = [];
          for (let i = visibleSeries.length - 1; i >= 0; i--) {
            const s = visibleSeries[i];
            const v = s.values[li] ?? 0;
            if (v <= 0) continue;
            const hPx = Math.max(3, Math.round((v / yMax) * chartH));
            segs.push(
              div()
                .relative()
                .w_full()
                .max_w(maxBarW)
                .h(hPx)
                .when(segs.length === 0, (el) => el.rounded_t(RADIUS.sm))
                .bg(s.color)
                .when(hPx >= 12, (el) =>
                  el.child(
                    div()
                      .absolute()
                      .top(4)
                      .bottom(4)
                      .left("50%")
                      .w(1)
                      .bg("#ffffff")
                      .opacity(0.22)
                  )
                )
            );
          }
          barGroup = div()
            .w_full()
            .px(denseCols ? 1 : 4)
            .flex()
            .flex_col()
            .items_center()
            .justify_end()
            .children(segs);
        } else {
          barGroup = div()
            .w_full()
            .px(denseCols ? 1 : 4)
            .flex()
            .flex_row()
            .items_end()
            .justify_center()
            .children(
              visibleSeries.map((s) => {
                const v = s.values[li] ?? 0;
                const hPx = v > 0 ? Math.max(3, Math.round((v / yMax) * chartH)) : 0;
                return div()
                  .flex_1()
                  .min_w(0)
                  .px(denseCols ? 0.5 : 1)
                  .flex()
                  .justify_center()
                  .items_end()
                  .child(
                    div()
                      .relative()
                      .w_full()
                      .max_w(maxBarW)
                      .h(hPx)
                      .rounded_t(RADIUS.sm)
                      .bg(s.color)
                      .when(hPx >= 12, (el) =>
                        el.child(
                          div()
                            .absolute()
                            .top(4)
                            .bottom(4)
                            .left("50%")
                            .w(1)
                            .bg("#ffffff")
                            .opacity(0.22)
                        )
                      )
                  );
              })
            );
        }

        let col = div()
          .flex_1()
          .min_w(0)
          .h(chartH)
          .flex()
          .items_end()
          .justify_center()
          .rounded_t(RADIUS.sm)
          .when(isColHovered, (el) => el.bg(t.raised).opacity(0.95))
          .child(barGroup);

        if (interactive && !compact) {
          col = col
            .id(`${keyId}-bcol-${li}`)
            .cursor_pointer()
            .on_hover(makeHoverSetter(hoverKey, li, getUiState, setUiState));
        }
        return col;
      });

      const yAxis = compact ? null : renderPositionedYAxis(ticks, toYPct, chartH, t);

      const plotArea = div()
        .relative()
        .w_full()
        .min_w(0)
        .h(chartH)
        .flex_none()
        .flex()
        .flex_row()
        .items_end()
        .gap(denseCols ? 2 : 6)
        .px(4)
        .border_b_1()
        .border_color(t.border);

      if (canPaintPath()) {
        plotArea.child(buildDashedHGrid(gridYPcts, t.border));
      }
      plotArea.children(cols);

      const thinX = labels.length > (compact ? 8 : 12);
      const xLabelsRow = div()
        .w_full()
        .flex()
        .flex_row()
        .gap(denseCols ? 2 : 6)
        .px(4)
        .pt(5)
        .children(
          labels.map((lbl, i) => {
            const text = div().text_size(compact ? COMPACT_TYPE.xs : TYPE.xs).text_color(t.muted);
            const cell = div().flex_1().min_w(0).flex().justify_center();
            if (!thinX) return cell.overflow_hidden().child(text.truncate().child(String(lbl)));
            if (!showXLabel(i, labels.length, compact)) return cell;
            // Thinned: the cell is a sliver, so the label spills over its
            // neighbours, centred on the cell's start (a few px off at this density).
            return cell.relative().h(14).child(
              div()
                .absolute()
                .top_0()
                .left(-36)
                .w(72)
                .flex()
                .justify_center()
                .child(text.whitespace_nowrap().child(String(lbl)))
            );
          })
        );

      const chartWithX = div()
        .relative()
        .flex_1()
        .min_w(0)
        .flex()
        .flex_col()
        .child(plotArea)
        .child(xLabelsRow);

      if (hoveredCol >= 0 && hoveredCol < labels.length && !compact) {
        chartWithX.child(
          renderChartTooltip(
            labels[hoveredCol],
            visibleSeries.map((s) => ({
              color: s.color,
              label: s.category,
              value: formatCompactNum(s.values[hoveredCol] ?? 0),
            })),
            { t, popoverBg, x: ((hoveredCol + 0.5) / labels.length) * 100 }
          )
        );
      }

      const box = div()
        .relative()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(8)
        .when(!compact && Boolean(p.yLabel), (el) =>
          el.child(div().text_size(TYPE.xs).text_color(t.muted).child(String(p.yLabel)))
        )
        .child(
          div()
            .w_full()
            .min_w(0)
            .flex()
            .flex_row()
            .items_start()
            .when(Boolean(yAxis), (el) => el.child(yAxis))
            .child(chartWithX)
        )
        .when(!compact && Boolean(p.xLabel), (el) =>
          el.child(
            div()
              .w_full()
              .flex()
              .justify_center()
              .text_size(TYPE.xs)
              .text_color(t.muted)
              .child(String(p.xLabel))
          )
        );

      if (seriesList.length > 0 && !compact) {
        box.child(
          renderInlineLegend(
            seriesList.map((s, si) => ({ label: s.category, color: palette[si % palette.length] })),
            {
              t,
              compact,
              interactive,
              keyId,
              stateBase,
              getUiState,
              setUiState,
              focusable,
              hiddenSet,
              onToggle: (idx) => toggleHiddenIndex(hiddenKey, idx, seriesList.length, getUiState, setUiState),
            }
          )
        );
      }

      return box;
    }

    case "HorizontalBarChart": {
      const labels = Array.isArray(p.labels) ? p.labels : [];
      const seriesList = normalizeSeries(p.series, false);
      if (labels.length === 0 || seriesList.length === 0) return div();
      const stateBase = chartStateBaseKey(keyId, node, seriesList.map((s) => s.category));
      const hiddenKey = `${stateBase}-hidden`;
      const hoverKey = `${stateBase}-hover`;
      const hiddenSet = interactive ? getHiddenSet(hiddenKey, getUiState) : new Set();
      const hoveredRow = interactive ? Number(getUiState(hoverKey, -1)) : -1;

      const visibleSeries = seriesList
        .map((s, si) => ({ ...s, origIdx: si, color: palette[si % palette.length] }))
        .filter((s) => !hiddenSet.has(s.origIdx));
      const isStacked = p.variant === "stacked" && visibleSeries.length > 1;

      let rawMin = 0;
      let rawMax = 0;
      if (isStacked) {
        for (let li = 0; li < labels.length; li++) {
          let posSum = 0;
          let negSum = 0;
          for (const s of visibleSeries) {
            const v = s.values[li] ?? 0;
            if (v >= 0) posSum += v;
            else negSum += v;
          }
          if (posSum > rawMax) rawMax = posSum;
          if (negSum < rawMin) rawMin = negSum;
        }
      } else {
        for (const s of visibleSeries) {
          for (const v of s.values) {
            if (v > rawMax) rawMax = v;
            if (v < rawMin) rawMin = v;
          }
        }
      }
      const { min: xMin, max: xMax, ticks } = computeTightTicks(rawMin, rawMax === rawMin ? 1 : rawMax, 10);
      const xSpan = Math.max(1e-6, xMax - xMin);
      const toXPct = (v) => ((v - xMin) / xSpan) * 100;
      const zeroPct = toXPct(0);
      const gridXPcts = ticks.map((tk) => toXPct(tk));

      const barH = compact ? 7 : 16;

      const rowsEl = div()
        .relative()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(compact ? 6 : 16)
        .pb(6)
        .border_b_1()
        .border_color(t.border);

      if (canPaintPath()) {
        rowsEl.child(buildDashedVGrid(gridXPcts, t.border));
      }

      for (let li = 0; li < labels.length; li++) {
        const isRowHovered = hoveredRow === li;
        const isDimmed = hoveredRow >= 0 && !isRowHovered;
        let row = div()
          .w_full()
          .min_w(0)
          .flex()
          .flex_col()
          .gap(compact ? 3 : 10)
          .py(2)
          .rounded(RADIUS.sm)
          .when(isRowHovered, (el) => el.bg(t.raised).opacity(0.95))
          .when(isDimmed, (el) => el.opacity(0.55))
          .child(
            div()
              .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
              .text_color(t.muted)
              .child(selectablePlain(`${keyId}-hbl-${li}`, labels[li], sel, t.muted))
          );

        if (isStacked) {
          const lane = div().relative().w_full().h(barH);
          let posCursor = zeroPct;
          let negCursor = zeroPct;
          const posSegs = visibleSeries.filter((s) => (s.values[li] ?? 0) > 0);
          const negSegs = visibleSeries.filter((s) => (s.values[li] ?? 0) < 0);

          posSegs.forEach((s, idx) => {
            const v = s.values[li] ?? 0;
            const wPct = (v / xSpan) * 100;
            lane.child(
              div()
                .absolute()
                .top(0)
                .bottom(0)
                .left(pctStr(posCursor))
                .w(pctStr(Math.max(0.8, wPct)))
                .bg(s.color)
                .when(idx === posSegs.length - 1, (el) => el.rounded_r(RADIUS.sm))
                .child(
                  div()
                    .absolute()
                    .left(3)
                    .right(3)
                    .top("50%")
                    .h(1)
                    .bg("#ffffff")
                    .opacity(0.24)
                )
            );
            posCursor += wPct;
          });

          negSegs.forEach((s, idx) => {
            const v = Math.abs(s.values[li] ?? 0);
            const wPct = (v / xSpan) * 100;
            negCursor -= wPct;
            lane.child(
              div()
                .absolute()
                .top(0)
                .bottom(0)
                .left(pctStr(negCursor))
                .w(pctStr(Math.max(0.8, wPct)))
                .bg(s.color)
                .when(idx === negSegs.length - 1, (el) => el.rounded_l(RADIUS.sm))
                .child(
                  div()
                    .absolute()
                    .left(3)
                    .right(3)
                    .top("50%")
                    .h(1)
                    .bg("#ffffff")
                    .opacity(0.24)
                )
            );
          });
          row = row.child(lane);
        } else {
          for (const s of visibleSeries) {
            const val = s.values[li] ?? 0;
            const lane = div().relative().w_full().h(barH);
            if (val > 0) {
              const wPct = Math.max(0.8, (val / xSpan) * 100);
              lane.child(
                div()
                  .absolute()
                  .top(0)
                  .bottom(0)
                  .left(pctStr(zeroPct))
                  .w(pctStr(wPct))
                  .rounded_r(RADIUS.sm)
                  .bg(s.color)
                  .child(
                    div()
                      .absolute()
                      .left(4)
                      .right(4)
                      .top("50%")
                      .h(1)
                      .bg("#ffffff")
                      .opacity(0.24)
                  )
              );
            } else if (val < 0) {
              const wPct = Math.max(0.8, (Math.abs(val) / xSpan) * 100);
              lane.child(
                div()
                  .absolute()
                  .top(0)
                  .bottom(0)
                  .left(pctStr(zeroPct - wPct))
                  .w(pctStr(wPct))
                  .rounded_l(RADIUS.sm)
                  .bg(s.color)
                  .child(
                    div()
                      .absolute()
                      .left(4)
                      .right(4)
                      .top("50%")
                      .h(1)
                      .bg("#ffffff")
                      .opacity(0.24)
                  )
              );
            }
            row = row.child(lane);
          }
        }

        if (interactive && !compact) {
          row = row
            .id(`${keyId}-hrow-${li}`)
            .cursor_pointer()
            .on_hover(makeHoverSetter(hoverKey, li, getUiState, setUiState));
        }
        rowsEl.child(row);
      }

      if (hoveredRow >= 0 && hoveredRow < labels.length && !compact) {
        const estRowH = isStacked ? 48 : 24 + visibleSeries.length * 26;
        const rowStride = estRowH + 16;
        const totalEstH = labels.length * rowStride;
        const estTooltipH = 38 + visibleSeries.length * 22;
        const rawTop = hoveredRow * rowStride + 8;
        const rowTopPx = Math.max(4, Math.min(rawTop, Math.max(4, totalEstH - estTooltipH)));
        rowsEl.child(
          renderChartTooltip(
            labels[hoveredRow],
            visibleSeries.map((s) => ({
              color: s.color,
              label: s.category,
              value: formatCompactNum(s.values[hoveredRow] ?? 0),
            })),
            { t, popoverBg, alignRight: true, top: rowTopPx }
          )
        );
      }

      const xAxisRow = compact ? null : renderPositionedXAxis(ticks, toXPct, t);
      const explicitH = !compact && Number(p.height) > 0 ? Math.max(120, Number(p.height) - 40) : null;
      const rowsBody = explicitH != null ? div().w_full().h(explicitH).overflow_y_scrollbar().child(rowsEl) : rowsEl;

      const box = div()
        .relative()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(6)
        .child(rowsBody)
        .when(Boolean(xAxisRow), (el) => el.child(xAxisRow));

      const axisCap = renderAxisCaption(p.xLabel, p.yLabel, t, compact);
      if (axisCap) box.child(axisCap);

      if (seriesList.length > 0 && !compact) {
        box.child(
          renderInlineLegend(
            seriesList.map((s, si) => ({ label: s.category, color: palette[si % palette.length] })),
            {
              t,
              compact,
              interactive,
              keyId,
              stateBase,
              getUiState,
              setUiState,
              focusable,
              hiddenSet,
              onToggle: (idx) => toggleHiddenIndex(hiddenKey, idx, seriesList.length, getUiState, setUiState),
            }
          )
        );
      }
      return box;
    }

    case "LineChart":
    case "AreaChart": {
      const isArea = node.typeName === "AreaChart";
      const variant = p.variant ?? "natural";
      const labels = Array.isArray(p.labels) ? p.labels : [];
      const seriesList = normalizeSeries(p.series, false);
      if (labels.length === 0 || seriesList.length === 0) return div();
      const stateBase = chartStateBaseKey(keyId, node, seriesList.map((s) => s.category));
      const hiddenKey = `${stateBase}-hidden`;
      const hoverKey = `${stateBase}-hover`;
      const hiddenSet = interactive ? getHiddenSet(hiddenKey, getUiState) : new Set();
      const hoveredCol = interactive ? Number(getUiState(hoverKey, -1)) : -1;

      const visibleSeries = seriesList
        .map((s, si) => ({ ...s, origIdx: si, color: palette[si % palette.length] }))
        .filter((s) => !hiddenSet.has(s.origIdx));

      // AreaChart stacks series cumulatively, matching React's AreaChart.
      const nPts = labels.length;
      const stackedUpper = [];
      const stackedLower = [];
      let rawMin = 0;
      let rawMax = 0;

      if (isArea && visibleSeries.length > 0) {
        const running = new Array(nPts).fill(0);
        for (const s of visibleSeries) {
          const lo = [...running];
          const hi = running.map((base, i) => base + (s.values[i] ?? 0));
          stackedLower.push(lo);
          stackedUpper.push(hi);
          for (let i = 0; i < nPts; i++) {
            running[i] = hi[i];
            if (hi[i] > rawMax) rawMax = hi[i];
            if (hi[i] < rawMin) rawMin = hi[i];
          }
        }
      } else {
        for (const s of visibleSeries) {
          for (const v of s.values) {
            if (v > rawMax) rawMax = v;
            if (v < rawMin) rawMin = v;
          }
        }
      }

      const chartH = compact ? 64 : Math.max(80, Number(p.height) ? Number(p.height) - 36 : 260);
      const yTickTarget = Math.max(2, Math.floor(chartH / 40));
      const { min: yMin, max: yMax, ticks } = computeTightTicks(rawMin, rawMax === rawMin ? 1 : rawMax, yTickTarget);
      const ySpan = Math.max(1e-6, yMax - yMin);

      const padTop = 5;
      const padBot = 3;
      const usableY = 100 - padTop - padBot;
      const toYPct = (v) => padTop + ((yMax - v) / ySpan) * usableY;
      const toXPct = (i) => (nPts <= 1 ? 50 : ((i + 0.5) / nPts) * 100);

      const gridYPcts = ticks.map((tk) => toYPct(tk));

      const plotArea = div()
        .relative()
        .w_full()
        .min_w(0)
        .h(chartH)
        .flex_none()
        .border_b_1()
        .border_color(t.border);

      if (canPaintPath()) {
        const lineSig = `la:${isArea ? 1 : 0}:${compact ? 1 : 0}:${variant}:${hiddenSignature(hiddenSet)}`;
        const cached = getCachedPaths(node, lineSig, () => {
          const gridBuilder = PathBuilder.stroke(1).dash_array([3, 3]);
          for (const yp of gridYPcts) {
            gridBuilder.move_to("0%", pctStr(yp)).line_to("100%", pctStr(yp));
          }
          const seriesPaths = [];
          if (nPts >= 2) {
            visibleSeries.forEach((s, si) => {
              const topVals = isArea ? stackedUpper[si] : s.values;
              const botVals = isArea ? stackedLower[si] : null;
              const topPts = [];
              const botPts = [];
              for (let i = 0; i < nPts; i++) {
                const x = toXPct(i);
                topPts.push({ x, y: toYPct(topVals[i] ?? 0) });
                if (botVals) botPts.push({ x, y: toYPct(botVals[i] ?? 0) });
              }
              let fillPath = null;
              let gradStart = 0;
              let gradEnd = 1;
              if (isArea) {
                const fillBuilder = PathBuilder.fill();
                fillBuilder.move_to(pctStr(topPts[0].x), pctStr(topPts[0].y));
                appendSeriesCurve(fillBuilder, topPts, variant, false);
                fillBuilder.line_to(pctStr(botPts[botPts.length - 1].x), pctStr(botPts[botPts.length - 1].y));
                appendSeriesCurve(fillBuilder, botPts, variant, true);
                fillBuilder.close();
                fillPath = fillBuilder.build();
                gradStart = Math.min(...topPts.map((pt) => pt.y)) / 100;
                gradEnd = Math.max(...botPts.map((pt) => pt.y)) / 100;
              }
              const strokeBuilder = PathBuilder.stroke(2);
              strokeBuilder.move_to(pctStr(topPts[0].x), pctStr(topPts[0].y));
              appendSeriesCurve(strokeBuilder, topPts, variant, false);
              seriesPaths.push({
                origIdx: s.origIdx,
                fillPath,
                gradStart,
                gradEnd,
                strokePath: strokeBuilder.build(),
              });
            });
          }
          return { gridPath: gridBuilder.build(), seriesPaths };
        });

        plotArea.child(paintPathEl(cached.gridPath, Background.solid(t.border).opacity(0.45)));
        for (const sp of cached.seriesPaths) {
          const color = palette[sp.origIdx % palette.length];
          if (sp.fillPath) {
            plotArea.child(paintPathEl(sp.fillPath, hexGradientFill(color, "99", "08", sp.gradStart, sp.gradEnd)));
          }
          plotArea.child(paintPathEl(sp.strokePath, color));
        }
      }

      // Active dots on hover (or when single point)
      if ((hoveredCol >= 0 && hoveredCol < nPts && !compact) || nPts === 1) {
        const dotIdx = nPts === 1 ? 0 : hoveredCol;
        const xPct = toXPct(dotIdx);
        visibleSeries.forEach((s, si) => {
          const v = isArea ? stackedUpper[si][dotIdx] : (s.values[dotIdx] ?? 0);
          const yPct = toYPct(v);
          plotArea.child(
            div()
              .absolute()
              .left(pctStr(xPct))
              .top(pctStr(yPct))
              .ml(-4)
              .mt(-4)
              .w(8)
              .h(8)
              .rounded(RADIUS.full)
              .bg(s.color)
              .border_2()
              .border_color(canvasBg)
          );
        });
      }

      // Invisible interactive hover strips per category column
      if (interactive && !compact && nPts > 0) {
        plotArea.child(
          div()
            .absolute()
            .inset_0()
            .flex()
            .flex_row()
            .children(
              labels.map((_lbl, li) =>
                div()
                  .id(`${keyId}-lcol-${li}`)
                  .flex_1()
                  .h_full()
                  .cursor_pointer()
                  .on_hover(makeHoverSetter(hoverKey, li, getUiState, setUiState))
              )
            )
        );
      }

      const yAxis = compact ? null : renderPositionedYAxis(ticks, toYPct, chartH, t);

      const thinX = labels.length > (compact ? 8 : 12);
      const xLabelsRow = div()
        .w_full()
        .flex()
        .flex_row()
        .pt(5)
        .children(
          labels.map((lbl, i) => {
            const text = div().text_size(compact ? COMPACT_TYPE.xs : TYPE.xs).text_color(t.muted);
            const cell = div().flex_1().min_w(0).flex().justify_center();
            if (!thinX) return cell.overflow_hidden().child(text.truncate().child(String(lbl)));
            if (!showXLabel(i, labels.length, compact)) return cell;
            // Thinned: the cell is a sliver, so the label spills over its
            // neighbours, centred on the cell's start (a few px off at this density).
            return cell.relative().h(14).child(
              div()
                .absolute()
                .top_0()
                .left(-36)
                .w(72)
                .flex()
                .justify_center()
                .child(text.whitespace_nowrap().child(String(lbl)))
            );
          })
        );

      const plotCol = div()
        .relative()
        .flex_1()
        .min_w(0)
        .flex()
        .flex_col()
        .child(plotArea)
        .child(xLabelsRow);

      if (hoveredCol >= 0 && hoveredCol < nPts && !compact) {
        plotCol.child(
          renderChartTooltip(
            labels[hoveredCol],
            visibleSeries.map((s) => ({
              color: s.color,
              label: s.category,
              value: formatCompactNum(s.values[hoveredCol] ?? 0),
            })),
            { t, popoverBg, x: toXPct(hoveredCol) }
          )
        );
      }

      const box = div()
        .relative()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(8)
        .when(!compact && Boolean(p.yLabel), (el) =>
          el.child(div().text_size(TYPE.xs).text_color(t.muted).child(String(p.yLabel)))
        )
        .child(
          div()
            .w_full()
            .min_w(0)
            .flex()
            .flex_row()
            .items_start()
            .when(Boolean(yAxis), (el) => el.child(yAxis))
            .child(plotCol)
        )
        .when(!compact && Boolean(p.xLabel), (el) =>
          el.child(
            div()
              .w_full()
              .flex()
              .justify_center()
              .text_size(TYPE.xs)
              .text_color(t.muted)
              .child(String(p.xLabel))
          )
        );

      if (seriesList.length > 0 && !compact) {
        box.child(
          renderInlineLegend(
            seriesList.map((s, si) => ({ label: s.category, color: palette[si % palette.length] })),
            {
              t,
              compact,
              interactive,
              keyId,
              stateBase,
              getUiState,
              setUiState,
              focusable,
              hiddenSet,
              onToggle: (idx) => toggleHiddenIndex(hiddenKey, idx, seriesList.length, getUiState, setUiState),
            }
          )
        );
      }

      return box;
    }

    case "RadarChart": {
      const labels = Array.isArray(p.labels) ? p.labels : [];
      const seriesList = normalizeSeries(p.series, true);
      if (labels.length === 0 || seriesList.length === 0) return div();
      const stateBase = chartStateBaseKey(keyId, node, seriesList.map((s) => s.category));
      const hiddenKey = `${stateBase}-hidden`;
      const hoverKey = `${stateBase}-hover`;
      const hiddenSet = interactive ? getHiddenSet(hiddenKey, getUiState) : new Set();
      const hoveredAxis = interactive ? Number(getUiState(hoverKey, -1)) : -1;

      const visibleSeries = seriesList
        .map((s, si) => ({ ...s, origIdx: si, color: palette[si % palette.length] }))
        .filter((s) => !hiddenSet.has(s.origIdx));

      let maxVal = 0;
      for (const s of visibleSeries) {
        for (const v of s.values) if (v > maxVal) maxVal = v;
      }
      if (maxVal <= 0) maxVal = 1;

      const nAxes = labels.length;
      const graphicW = compact ? 180 : 480;
      const graphicH = compact ? 148 : 300;
      const cx = graphicW / 2;
      const cy = graphicH / 2;
      const maxR = compact ? 50 : 108;
      const axisAngle = (i) => -Math.PI / 2 + (i * Math.PI * 2) / Math.max(1, nAxes);
      const isAreaRadar = p.variant === "area";

      const graphic = div().relative().w(graphicW).h(graphicH).flex_none();

      if (canPaintPath() && nAxes >= 3) {
        const radarSig = `radar:${compact ? 1 : 0}:${isAreaRadar ? 1 : 0}:${hiddenSignature(hiddenSet)}`;
        const cached = getCachedPaths(node, radarSig, () => {
          const gridRings = [];
          const gridLevels = 5;
          for (let lv = 1; lv <= gridLevels; lv++) {
            const r = (lv / gridLevels) * maxR;
            const pts = [];
            for (let i = 0; i < nAxes; i++) {
              const a = axisAngle(i);
              pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
            }
            gridRings.push(PathBuilder.stroke(1).add_polygon(pts, true).build());
          }
          const spokes = PathBuilder.stroke(1);
          for (let i = 0; i < nAxes; i++) {
            const a = axisAngle(i);
            spokes.move_to(cx, cy).line_to(cx + maxR * Math.cos(a), cy + maxR * Math.sin(a));
          }
          const seriesPolys = visibleSeries.map((s) => {
            const pts = [];
            for (let i = 0; i < nAxes; i++) {
              const v = s.values[i] ?? 0;
              const r = (v / maxVal) * maxR;
              const a = axisAngle(i);
              pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
            }
            return {
              origIdx: s.origIdx,
              fillPath: isAreaRadar ? PathBuilder.fill().add_polygon(pts, true).build() : null,
              strokePath: PathBuilder.stroke(2).add_polygon(pts, true).build(),
            };
          });
          return { gridRings, spokesPath: spokes.build(), seriesPolys };
        });

        for (const ringPath of cached.gridRings) {
          graphic.child(paintPathEl(ringPath, Background.solid(t.border).opacity(0.45)));
        }
        graphic.child(paintPathEl(cached.spokesPath, Background.solid(t.border).opacity(0.4)));
        for (const poly of cached.seriesPolys) {
          const color = palette[poly.origIdx % palette.length];
          if (poly.fillPath) {
            graphic.child(paintPathEl(poly.fillPath, Background.solid(color).opacity(0.2)));
          }
          graphic.child(paintPathEl(poly.strokePath, color));
        }
      }

      // Active dots along hovered axis
      if (hoveredAxis >= 0 && hoveredAxis < nAxes && !compact) {
        const a = axisAngle(hoveredAxis);
        for (const s of visibleSeries) {
          const r = ((s.values[hoveredAxis] ?? 0) / maxVal) * maxR;
          const dx = Math.round(cx + r * Math.cos(a) - 4);
          const dy = Math.round(cy + r * Math.sin(a) - 4);
          graphic.child(
            div()
              .absolute()
              .left(dx)
              .top(dy)
              .w(8)
              .h(8)
              .rounded(RADIUS.full)
              .bg(s.color)
              .border_2()
              .border_color(canvasBg)
          );
        }
      }

      // Axis labels positioned radially outside each vertex without artificial truncation
      const labelR = maxR + (compact ? 12 : 16);
      for (let i = 0; i < nAxes; i++) {
        const a = axisAngle(i);
        const cosA = Math.cos(a);
        const sinA = Math.sin(a);
        const px = cx + labelR * cosA;
        const py = cy + labelR * sinA;
        const isAxHovered = hoveredAxis === i;
        let lblEl = div().absolute().flex();
        if (Math.abs(cosA) < 0.2) {
          const w = compact ? 72 : 180;
          lblEl = lblEl
            .left(Math.round(px - w / 2))
            .top(Math.round(sinA < 0 ? py - 14 : py - 2))
            .w(w)
            .justify_center();
        } else if (cosA > 0) {
          lblEl = lblEl
            .left(Math.round(px))
            .top(Math.round(py - 8))
            .justify_start();
        } else {
          lblEl = lblEl
            .right(Math.round(graphicW - px))
            .top(Math.round(py - 8))
            .justify_end();
        }
        lblEl = lblEl.child(
          div()
            .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
            .text_color(isAxHovered ? t.foreground : t.muted)
            .when(isAxHovered, (el) => el.font_semibold())
            .whitespace_nowrap()
            .child(String(labels[i]))
        );
        if (interactive && !compact) {
          lblEl = lblEl
            .id(`${keyId}-rax-${i}`)
            .cursor_pointer()
            .on_hover(makeHoverSetter(hoverKey, i, getUiState, setUiState));
        }
        graphic.child(lblEl);
      }

      if (hoveredAxis >= 0 && hoveredAxis < nAxes && !compact) {
        const a = axisAngle(hoveredAxis);
        const vxPct = ((cx + maxR * 0.65 * Math.cos(a)) / graphicW) * 100;
        const vyPx = Math.max(6, Math.min(graphicH - 90, Math.round(cy + maxR * 0.5 * Math.sin(a) - 24)));
        graphic.child(
          renderChartTooltip(
            labels[hoveredAxis],
            visibleSeries.map((s) => ({
              color: s.color,
              label: s.category,
              value: formatCompactNum(s.values[hoveredAxis] ?? 0),
            })),
            { t, popoverBg, x: vxPct, top: vyPx }
          )
        );
      }

      return div()
        .relative()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .items_center()
        .gap(8)
        .child(graphic)
        .when(seriesList.length > 0 && !compact, (el) =>
          el.child(
            renderInlineLegend(
              seriesList.map((s, si) => ({ label: s.category, color: palette[si % palette.length] })),
              {
                t,
                compact,
                interactive,
                keyId,
                stateBase,
                getUiState,
                setUiState,
                focusable,
                hiddenSet,
                onToggle: (idx) => toggleHiddenIndex(hiddenKey, idx, seriesList.length, getUiState, setUiState),
              }
            )
          )
        );
    }

    case "ScatterChart": {
      const datasets = (Array.isArray(p.datasets) ? p.datasets : []).map((ds) => {
        const dp = ds?.props ?? ds ?? {};
        const pts = (Array.isArray(dp.points) ? dp.points : []).map((pt) => {
          const pp = pt?.props ?? pt ?? {};
          return {
            x: Number(pp.x) || 0,
            y: Number(pp.y) || 0,
            z: pp.z != null && Number.isFinite(Number(pp.z)) ? Number(pp.z) : null,
          };
        });
        return { name: String(dp.name ?? "Series"), points: pts };
      });

      const totalPoints = datasets.reduce((acc, ds) => acc + ds.points.length, 0);
      if (datasets.length === 0 || totalPoints === 0) return div();

      const stateBase = chartStateBaseKey(keyId, node, datasets.map((ds) => ds.name));
      const hiddenKey = `${stateBase}-hidden`;
      const hoverKey = `${stateBase}-hover`;
      const hiddenSet = interactive ? getHiddenSet(hiddenKey, getUiState) : new Set();
      const hoveredKey = interactive ? String(getUiState(hoverKey, "")) : "";
      const hoveredDsIdx = hoveredKey !== "" ? Number(hoveredKey.split(":")[0]) : -1;

      const visibleDatasets = datasets
        .map((ds, di) => ({ ...ds, origIdx: di, color: palette[di % palette.length] }))
        .filter((ds) => !hiddenSet.has(ds.origIdx));

      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      let minZ = Infinity, maxZ = -Infinity;
      for (const ds of visibleDatasets) {
        for (const pt of ds.points) {
          if (pt.x < minX) minX = pt.x;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.y > maxY) maxY = pt.y;
          if (pt.z != null) {
            if (pt.z < minZ) minZ = pt.z;
            if (pt.z > maxZ) maxZ = pt.z;
          }
        }
      }
      if (!isFinite(minX)) { minX = 0; maxX = 1; minY = 0; maxY = 1; }
      const plotH = compact ? 84 : Math.max(80, Number(p.height) || 260);
      const yTickTarget = Math.max(2, Math.floor(plotH / 40));
      const xScale = computeTightTicks(minX, maxX, 10);
      const yScale = computeTightTicks(minY, maxY, yTickTarget);
      const spanX = Math.max(1e-6, xScale.max - xScale.min);
      const spanY = Math.max(1e-6, yScale.max - yScale.min);
      const hasZ = isFinite(minZ) && isFinite(maxZ) && maxZ > minZ;
      const spanZ = hasZ ? maxZ - minZ : 1;

      const pad = 4;
      const toXPct = (x) => pad + ((x - xScale.min) / spanX) * (100 - pad * 2);
      const toYPct = (y) => pad + ((yScale.max - y) / spanY) * (100 - pad * 2);

      const plot = div()
        .relative()
        .w_full()
        .min_w(0)
        .h(plotH)
        .flex_none()
        .border_b_1()
        .border_color(t.border);

      if (canPaintPath()) {
        plot.child(buildDashedHGrid(yScale.ticks.map((tk) => toYPct(tk)), t.border));
        plot.child(buildDashedVGrid(xScale.ticks.map((tk) => toXPct(tk)), t.border));
      }

      let hoveredInfo = null;
      for (const ds of visibleDatasets) {
        ds.points.forEach((pt, pi) => {
          const ptId = `${ds.origIdx}:${pi}`;
          const isHov = hoveredKey === ptId;
          const isDim = hoveredDsIdx >= 0 && hoveredDsIdx !== ds.origIdx;
          const xPct = toXPct(pt.x);
          const yPct = toYPct(pt.y);
          const baseSize =
            pt.z != null && hasZ
              ? Math.round(7 + ((pt.z - minZ) / spanZ) * 7)
              : compact
              ? 6
              : 8;
          const dotSize = isHov ? Math.round(baseSize * 1.5) : baseSize;

          if (isHov) {
            hoveredInfo = { ds, pt, xPct };
          }

          let dot = div()
            .absolute()
            .left(pctStr(xPct))
            .top(pctStr(yPct))
            .ml(-Math.round(dotSize / 2))
            .mt(-Math.round(dotSize / 2))
            .w(dotSize)
            .h(dotSize)
            .rounded(RADIUS.full)
            .bg(ds.color)
            .border_1()
            .border_color(canvasBg)
            .when(isDim, (el) => el.opacity(0.3));

          if (interactive && !compact) {
            dot = dot
              .id(`${keyId}-spt-${ds.origIdx}-${pi}`)
              .cursor_pointer()
              .on_hover((hovered) => {
                if (hovered) setUiState(hoverKey, ptId);
                else if (getUiState(hoverKey, "") === ptId) setUiState(hoverKey, "");
              });
          }
          plot.child(dot);
        });
      }

      const yAxis = compact ? null : renderPositionedYAxis(yScale.ticks, toYPct, plotH, t);
      const xAxisRow = compact ? null : renderPositionedXAxis(xScale.ticks, toXPct, t);

      const plotCol = div()
        .relative()
        .flex_1()
        .min_w(0)
        .flex()
        .flex_col()
        .child(plot)
        .when(Boolean(xAxisRow), (el) => el.child(xAxisRow));

      if (hoveredInfo && !compact) {
        const rows = [
          { color: hoveredInfo.ds.color, label: p.xLabel || "X", value: formatCompactNum(hoveredInfo.pt.x) },
          { color: hoveredInfo.ds.color, label: p.yLabel || "Y", value: formatCompactNum(hoveredInfo.pt.y) },
        ];
        if (hoveredInfo.pt.z != null) {
          rows.push({ color: hoveredInfo.ds.color, label: "Size", value: formatCompactNum(hoveredInfo.pt.z) });
        }
        plotCol.child(renderChartTooltip(hoveredInfo.ds.name, rows, { t, popoverBg, x: hoveredInfo.xPct }));
      }

      const box = div()
        .relative()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(8)
        .child(
          div()
            .w_full()
            .min_w(0)
            .flex()
            .flex_row()
            .items_start()
            .when(Boolean(yAxis), (el) => el.child(yAxis))
            .child(plotCol)
        );

      const axisCap = renderAxisCaption(p.xLabel, p.yLabel, t, compact);
      if (axisCap) box.child(axisCap);

      if (datasets.length > 0 && !compact) {
        box.child(
          renderInlineLegend(
            datasets.map((ds, di) => ({ label: ds.name, color: palette[di % palette.length] })),
            {
              t,
              compact,
              interactive,
              keyId,
              stateBase,
              getUiState,
              setUiState,
              focusable,
              hiddenSet,
              onToggle: (idx) => toggleHiddenIndex(hiddenKey, idx, datasets.length, getUiState, setUiState),
            }
          )
        );
      }

      return box;
    }

    case "Series":
    case "Slice":
    case "Point":
    case "ScatterSeries":
      return div();

    default:
      return null;
  }
}
