import { div } from "gpui-kit";
import { COMPACT_TYPE, RADIUS, TYPE } from "./ui-tokens.js";
import { chartPalette, renderChartLegend, selectablePlain } from "./render-shared.js";

function normalizeSeries(rawSeries, clampNonNegative = false) {
  return (Array.isArray(rawSeries) ? rawSeries : []).map((s) => {
    const rawVals = s?.props?.values ?? s?.values;
    const values = Array.isArray(rawVals)
      ? rawVals.map((v) => {
          const n = Number(v) || 0;
          return clampNonNegative ? Math.max(0, n) : n;
        })
      : [];
    return {
      category: String(s?.props?.category ?? s?.category ?? ""),
      values,
    };
  });
}

function renderAxisCaption(xLabel, yLabel, t, compact) {
  if (compact || (!xLabel && !yLabel)) return null;
  const parts = [];
  if (yLabel) parts.push(`Y: ${yLabel}`);
  if (xLabel) parts.push(`X: ${xLabel}`);
  return div()
    .flex()
    .flex_row()
    .justify_between()
    .text_size(TYPE.xs)
    .text_color(t.dim)
    .child(parts.join("   "));
}

export function renderChartNode(node, keyId, _activeFormKey, ctx) {
  const { t, canvasBg, interactive, compact } = ctx;
  const sel = interactive && !compact;
  const p = node.props ?? {};
  const palette = chartPalette(t);

  switch (node.typeName) {
    case "SingleStackedBarChart": {
      const labels = Array.isArray(p.labels) ? p.labels : [];
      const values = Array.isArray(p.values)
        ? p.values.map((v) => Math.max(0, Number(v) || 0))
        : [];
      const total = values.reduce((a, b) => a + b, 0);

      const bar = div()
        .w_full()
        .h(compact ? 8 : 14)
        .flex()
        .flex_row()
        .gap(2);

      if (total > 0) {
        for (let i = 0; i < values.length; i++) {
          const v = values[i];
          if (v <= 0) continue;
          const pct = Math.max(1, (v / total) * 100);
          bar.child(
            div()
              .h_full()
              .rounded(RADIUS.sm)
              .bg(palette[i % palette.length])
              .w(`${pct.toFixed(2)}%`)
          );
        }
      } else {
        bar.child(div().w_full().h_full().rounded(RADIUS.sm).bg(t.raised));
      }

      const legendItems = labels.map((lbl, i) => ({
        label: String(lbl),
        value: values[i] ?? 0,
        color: palette[i % palette.length],
      }));

      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(6)
        .child(bar)
        .when(!compact && legendItems.length > 0, (el) =>
          el.child(renderChartLegend(legendItems, t, compact, "circle", interactive, `${keyId}-sleg`))
        );
    }

    case "PieChart": {
      const labels = Array.isArray(p.labels) ? p.labels : [];
      const values = Array.isArray(p.values)
        ? p.values.map((v) => Math.max(0, Number(v) || 0))
        : [];
      const total = values.reduce((a, b) => a + b, 0);

      const bar = div()
        .w_full()
        .h(compact ? 8 : 14)
        .flex()
        .flex_row()
        .gap(2);

      if (total > 0) {
        for (let i = 0; i < values.length; i++) {
          const v = values[i];
          if (v <= 0) continue;
          const pct = Math.max(1, (v / total) * 100);
          bar.child(
            div()
              .h_full()
              .rounded(RADIUS.sm)
              .bg(palette[i % palette.length])
              .w(`${pct.toFixed(2)}%`)
          );
        }
      } else {
        bar.child(div().w_full().h_full().rounded(RADIUS.sm).bg(t.raised));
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
              .child(
                div()
                  .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                  .text_color(t.foreground)
                  .child(selectablePlain(`${keyId}-pl-${i}`, lbl, sel))
              )
          )
          .child(
            div()
              .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
              .text_color(t.muted)
              .child(selectablePlain(`${keyId}-pv-${i}`, `${v} (${pct}%)`, sel, t.muted))
          );
      });

      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(8)
        .child(bar)
        .when(!compact, (el) => el.child(div().flex().flex_col().gap(4).children(rows)));
    }

    case "RadialChart": {
      const labels = Array.isArray(p.labels) ? p.labels : [];
      const values = Array.isArray(p.values)
        ? p.values.map((v) => Math.max(0, Number(v) || 0))
        : [];
      const maxVal = Math.max(100, ...values, 1);

      const rows = labels.map((lbl, i) => {
        const v = values[i] ?? 0;
        const pct = Math.min(100, Math.max(0, (v / maxVal) * 100));
        const color = palette[i % palette.length];
        return div()
          .w_full()
          .min_w(0)
          .flex()
          .flex_col()
          .gap(3)
          .child(
            div()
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
                  .child(div().w(8).h(8).rounded(RADIUS.full).bg(color))
                  .child(
                    div()
                      .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                      .font_medium()
                      .text_color(t.foreground)
                      .child(selectablePlain(`${keyId}-rl-${i}`, lbl, sel))
                  )
              )
              .child(
                div()
                  .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
                  .text_color(t.muted)
                  .child(selectablePlain(`${keyId}-rv-${i}`, `${v} (${pct.toFixed(0)}%)`, sel, t.muted))
              )
          )
          .child(
            div()
              .w_full()
              .h(compact ? 6 : 9)
              .rounded(RADIUS.full)
              .bg(t.raised)
              .overflow_hidden()
              .when(pct > 0, (el) =>
                el.child(
                  div()
                    .h_full()
                    .w(`${Math.max(2, pct).toFixed(1)}%`)
                    .rounded(RADIUS.full)
                    .bg(color)
                )
              )
          );
      });

      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(compact ? 4 : 8)
        .children(rows);
    }

    case "BarChart": {
      const labels = Array.isArray(p.labels) ? p.labels : [];
      const seriesList = normalizeSeries(p.series, true);
      const isStacked = p.variant === "stacked" && seriesList.length > 1;
      let maxVal = 0;
      if (isStacked) {
        for (let li = 0; li < labels.length; li++) {
          const sum = seriesList.reduce((acc, s) => acc + (s.values[li] ?? 0), 0);
          if (sum > maxVal) maxVal = sum;
        }
      } else {
        for (const s of seriesList) {
          for (const v of s.values) if (v > maxVal) maxVal = v;
        }
      }
      if (maxVal <= 0) maxVal = 1;

      const chartH = compact ? 56 : Math.min(200, Math.max(100, Number(p.height) || 140));
      const midVal = Number((maxVal / 2).toFixed(maxVal < 10 ? 1 : 0));

      const cols = labels.map((lbl, li) => {
        let barGroup;
        if (isStacked) {
          const segs = [];
          for (let si = seriesList.length - 1; si >= 0; si--) {
            const v = seriesList[si].values[li] ?? 0;
            if (v <= 0) continue;
            const hPx = Math.max(4, Math.round((v / maxVal) * (chartH - 18)));
            segs.push(
              div()
                .w(compact ? 14 : 26)
                .h(hPx)
                .when(segs.length === 0, (el) => el.rounded_t(RADIUS.sm))
                .bg(palette[si % palette.length])
            );
          }
          barGroup = div().flex().flex_col().items_center().justify_end().children(segs);
        } else {
          const barW = seriesList.length > 2 ? 12 : seriesList.length > 1 ? 18 : 28;
          barGroup = div()
            .flex()
            .flex_row()
            .items_end()
            .justify_center()
            .gap(3)
            .children(
              seriesList.map((s, si) => {
                const v = s.values[li] ?? 0;
                const hPx = v > 0 ? Math.max(4, Math.round((v / maxVal) * (chartH - 18))) : 0;
                return div()
                  .flex()
                  .flex_col()
                  .items_center()
                  .justify_end()
                  .gap(2)
                  .when(!compact && seriesList.length <= 2, (el) =>
                    el.child(div().text_size(COMPACT_TYPE.xs).text_color(t.muted).child(String(v)))
                  )
                  .child(
                    div()
                      .w(compact ? 10 : barW)
                      .h(hPx)
                      .rounded_t(RADIUS.sm)
                      .bg(palette[si % palette.length])
                  );
              })
            );
        }

        return div()
          .flex_1()
          .min_w(0)
          .flex()
          .flex_col()
          .items_center()
          .justify_end()
          .gap(4)
          .child(div().h(chartH).flex().items_end().justify_center().child(barGroup))
          .child(
            div()
              .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
              .text_color(t.muted)
              .child(String(lbl))
          );
      });

      const yAxis = compact
        ? null
        : div()
            .h(chartH)
            .pb(2)
            .pr(6)
            .flex()
            .flex_col()
            .justify_between()
            .items_end()
            .flex_none()
            .text_size(COMPACT_TYPE.xs)
            .text_color(t.dim)
            .child(String(maxVal))
            .child(String(midVal))
            .child("0");

      const plotArea = div()
        .relative()
        .flex_1()
        .min_w(0)
        .flex()
        .flex_row()
        .items_end()
        .gap(6)
        .border_b_1()
        .border_color(t.border)
        .child(div().absolute().left(0).right(0).top(0).h(1).bg(t.border).opacity(0.35))
        .child(div().absolute().left(0).right(0).top("50%").h(1).bg(t.border).opacity(0.35))
        .children(cols);

      const box = div().w_full().min_w(0).flex().flex_col().gap(8);
      if (seriesList.length > 1 && !compact) {
        box.child(
          renderChartLegend(
            seriesList.map((s, si) => ({ label: s.category, color: palette[si % palette.length] })),
            t,
            compact,
            "square",
            interactive,
            `${keyId}-bleg`
          )
        );
      }
      box.child(
        div()
          .w_full()
          .min_w(0)
          .flex()
          .flex_row()
          .items_start()
          .when(Boolean(yAxis), (el) => el.child(yAxis))
          .child(plotArea)
      );
      const axisCap = renderAxisCaption(p.xLabel, p.yLabel, t, compact);
      if (axisCap) box.child(axisCap);
      return box;
    }

    case "HorizontalBarChart": {
      const labels = Array.isArray(p.labels) ? p.labels : [];
      const seriesList = normalizeSeries(p.series, true);
      const isStacked = p.variant === "stacked" && seriesList.length > 1;
      let maxVal = 0;
      if (isStacked) {
        for (let li = 0; li < labels.length; li++) {
          const sum = seriesList.reduce((acc, s) => acc + (s.values[li] ?? 0), 0);
          if (sum > maxVal) maxVal = sum;
        }
      } else {
        for (const s of seriesList) {
          for (const v of s.values) if (v > maxVal) maxVal = v;
        }
      }
      if (maxVal <= 0) maxVal = 1;

      const box = div().w_full().min_w(0).flex().flex_col().gap(compact ? 4 : 8);
      if (seriesList.length > 1 && !compact) {
        box.child(
          renderChartLegend(
            seriesList.map((s, si) => ({ label: s.category, color: palette[si % palette.length] })),
            t,
            compact,
            "square",
            interactive,
            `${keyId}-bleg`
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
            .child(selectablePlain(`${keyId}-hbl-${li}`, labels[li], sel))
        );

        if (isStacked) {
          const rowSum = seriesList.reduce((acc, s) => acc + (s.values[li] ?? 0), 0);
          const track = div()
            .flex_1()
            .min_w(0)
            .h(compact ? 7 : 10)
            .rounded(RADIUS.full)
            .bg(t.raised)
            .overflow_hidden()
            .flex()
            .flex_row();
          for (let si = 0; si < seriesList.length; si++) {
            const val = seriesList[si].values[li] ?? 0;
            if (val <= 0) continue;
            const pct = Math.max(1, (val / maxVal) * 100);
            track.child(div().h_full().w(`${pct.toFixed(1)}%`).bg(palette[si % palette.length]));
          }
          row.child(
            div()
              .flex()
              .flex_row()
              .items_center()
              .gap(8)
              .w_full()
              .min_w(0)
              .child(track)
              .child(div().flex_none().text_size(TYPE.xs).text_color(t.muted).child(String(rowSum)))
          );
        } else {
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
        }
        box.child(row);
      }

      const axisCap = renderAxisCaption(p.xLabel, p.yLabel, t, compact);
      if (axisCap) box.child(axisCap);
      return box;
    }

    case "LineChart":
    case "AreaChart": {
      const isArea = node.typeName === "AreaChart";
      const labels = Array.isArray(p.labels) ? p.labels : [];
      const seriesList = normalizeSeries(p.series, false);
      let minVal = Infinity;
      let maxVal = -Infinity;
      for (const s of seriesList) {
        for (const v of s.values) {
          if (v < minVal) minVal = v;
          if (v > maxVal) maxVal = v;
        }
      }
      if (!isFinite(minVal)) {
        minVal = 0;
        maxVal = 1;
      }
      const baseline = Math.min(0, minVal);
      const span = Math.max(1e-6, maxVal - baseline);
      const chartH = compact ? 52 : Math.min(180, Math.max(90, Number(p.height) || 120));

      const cols = labels.map((lbl, li) => {
        const bars = seriesList.map((s, si) => {
          const v = s.values[li] ?? 0;
          const hPx = Math.max(6, Math.round(((v - baseline) / span) * (chartH - 22)));
          const color = palette[si % palette.length];
          const barEl = isArea
            ? div()
                .w(seriesList.length > 1 ? 10 : 18)
                .h(hPx)
                .rounded(RADIUS.sm)
                .bg(color + "33")
                .overflow_hidden()
                .flex()
                .flex_col()
                .child(div().w_full().h(3).bg(color))
            : div()
                .w(seriesList.length > 1 ? 8 : 12)
                .h(hPx)
                .rounded(RADIUS.sm)
                .bg(color);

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
            .child(barEl);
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

      const midVal = Number(((maxVal + baseline) / 2).toFixed(maxVal < 10 ? 2 : 0));
      const yAxis = compact
        ? null
        : div()
            .h(chartH)
            .pb(2)
            .pr(6)
            .flex()
            .flex_col()
            .justify_between()
            .items_end()
            .flex_none()
            .text_size(COMPACT_TYPE.xs)
            .text_color(t.dim)
            .child(String(Number(maxVal.toFixed(2))))
            .child(String(midVal))
            .child(String(Number(baseline.toFixed(2))));

      const axisCap = renderAxisCaption(p.xLabel, p.yLabel, t, compact);
      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(8)
        .when(seriesList.length > 1 && !compact, (el) =>
          el.child(
            renderChartLegend(
              seriesList.map((s, si) => ({ label: s.category, color: palette[si % palette.length] })),
              t,
              compact,
              "circle",
              interactive,
              `${keyId}-lleg`
            )
          )
        )
        .child(
          div()
            .w_full()
            .min_w(0)
            .flex()
            .flex_row()
            .items_start()
            .when(Boolean(yAxis), (el) => el.child(yAxis))
            .child(
              div()
                .relative()
                .flex_1()
                .min_w(0)
                .flex()
                .flex_row()
                .items_end()
                .gap(6)
                .px(4)
                .border_b_1()
                .border_color(t.border)
                .child(div().absolute().left(0).right(0).top(0).h(1).bg(t.border).opacity(0.35))
                .child(div().absolute().left(0).right(0).top("50%").h(1).bg(t.border).opacity(0.35))
                .children(cols)
            )
        )
        .when(Boolean(axisCap), (el) => el.child(axisCap));
    }

    case "RadarChart": {
      const labels = Array.isArray(p.labels) ? p.labels : [];
      const seriesList = normalizeSeries(p.series, true);
      let maxVal = 0;
      for (const s of seriesList) {
        for (const v of s.values) if (v > maxVal) maxVal = v;
      }
      if (maxVal <= 0) maxVal = 1;

      const axisRows = labels.map((axis, ai) =>
        div()
          .w_full()
          .min_w(0)
          .flex()
          .flex_col()
          .gap(3)
          .child(
            div()
              .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
              .font_medium()
              .text_color(t.foreground)
              .child(String(axis))
          )
          .children(
            seriesList.map((s, si) => {
              const v = s.values[ai] ?? 0;
              const pct = v > 0 ? Math.max(2, (v / maxVal) * 100) : 0;
              const color = palette[si % palette.length];
              return div()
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
                    .h(compact ? 6 : 8)
                    .rounded(RADIUS.full)
                    .bg(t.raised)
                    .overflow_hidden()
                    .when(pct > 0, (el) =>
                      el.child(
                        div()
                          .h_full()
                          .w(`${pct.toFixed(1)}%`)
                          .rounded(RADIUS.full)
                          .bg(color)
                      )
                    )
                )
                .child(
                  div()
                    .w(44)
                    .flex_none()
                    .text_right()
                    .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
                    .text_color(t.muted)
                    .child(String(v))
                );
            })
          )
      );

      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(8)
        .when(seriesList.length > 0 && !compact, (el) =>
          el.child(
            renderChartLegend(
              seriesList.map((s, si) => ({ label: s.category, color: palette[si % palette.length] })),
              t,
              compact,
              "circle",
              interactive,
              `${keyId}-lleg`
            )
          )
        )
        .child(
          div()
            .w_full()
            .min_w(0)
            .flex()
            .flex_col()
            .gap(compact ? 4 : 8)
            .children(axisRows)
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
            z: pp.z != null ? Number(pp.z) : null,
          };
        });
        return { name: String(dp.name ?? "Series"), points: pts };
      });

      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      let minZ = Infinity, maxZ = -Infinity;
      for (const ds of datasets) {
        for (const pt of ds.points) {
          if (pt.x < minX) minX = pt.x;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.y > maxY) maxY = pt.y;
          if (pt.z != null && Number.isFinite(pt.z)) {
            if (pt.z < minZ) minZ = pt.z;
            if (pt.z > maxZ) maxZ = pt.z;
          }
        }
      }
      if (!isFinite(minX)) { minX = 0; maxX = 1; minY = 0; maxY = 1; }
      const spanX = Math.max(1e-6, maxX - minX);
      const spanY = Math.max(1e-6, maxY - minY);
      const hasZ = isFinite(minZ) && isFinite(maxZ);
      const spanZ = hasZ ? Math.max(1e-6, maxZ - minZ) : 1;
      const plotH = compact ? 80 : 150;

      const plot = div()
        .relative()
        .w_full()
        .h(plotH)
        .rounded(RADIUS.md)
        .bg(canvasBg)
        .border_1()
        .border_color(t.border)
        .overflow_hidden()
        // Subtle midline crosshairs
        .child(div().absolute().left(0).right(0).top("50%").h(1).bg(t.border).opacity(0.4))
        .child(div().absolute().top(0).bottom(0).left("50%").w(1).bg(t.border).opacity(0.4));

      datasets.forEach((ds, di) => {
        const color = palette[di % palette.length];
        for (const pt of ds.points) {
          const xPct = 6 + ((pt.x - minX) / spanX) * 88;
          const yPct = 92 - ((pt.y - minY) / spanY) * 84;
          const dotSize =
            pt.z != null && hasZ
              ? Math.round(6 + ((pt.z - minZ) / spanZ) * 8)
              : compact
              ? 6
              : 8;
          plot.child(
            div()
              .absolute()
              .left(`${xPct.toFixed(1)}%`)
              .top(`${yPct.toFixed(1)}%`)
              .w(dotSize)
              .h(dotSize)
              .rounded(RADIUS.full)
              .bg(color)
          );
        }
      });

      const rangeRow = div()
        .w_full()
        .flex()
        .flex_row()
        .justify_between()
        .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
        .text_color(t.dim)
        .child(`${p.xLabel ? `${p.xLabel}: ` : "X: "}${minX} – ${maxX}`)
        .child(`${p.yLabel ? `${p.yLabel}: ` : "Y: "}${minY} – ${maxY}`);

      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(6)
        .when(datasets.length > 0 && !compact, (el) =>
          el.child(
            renderChartLegend(
              datasets.map((ds, di) => ({ label: ds.name, color: palette[di % palette.length] })),
              t,
              compact,
              "circle",
              interactive,
              `${keyId}-scleg`
            )
          )
        )
        .child(plot)
        .child(rangeRow);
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
