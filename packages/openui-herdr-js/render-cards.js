import { div } from "gpui-kit";
import { TextView } from "gpui-base";
import { COMPACT_TYPE, RADIUS, TYPE } from "./ui-tokens.js";
import {
  extractButtonAction,
  urlOpener,
  renderIconBadge,
  renderSafeImage,
  resolveGap,
  selectablePlain,
  variantTint,
} from "./render-shared.js";

function textSizePx(size, compact) {
  if (compact) return size === "lg" ? TYPE.sm : COMPACT_TYPE.sm;
  switch (size) {
    case "xs": return TYPE.xs;
    case "md": return TYPE.md;
    case "lg": return TYPE.lg;
    case "sm":
    default:
      return TYPE.sm;
  }
}

function metricSubtextColor(subtext, subtextVariant, t) {
  if (subtextVariant === "metric") {
    const s = String(subtext ?? "").trim();
    if (s.startsWith("+")) return t.ansi2 || t.done;
    if (s.startsWith("-") || s.startsWith("−")) return t.blocked;
  }
  return t.muted;
}

function renderTrendText(trend, t, compact, sel = false, id = "tr") {
  if (!trend || typeof trend !== "object") return null;
  const up = trend.direction === "up";
  const fg = up ? (t.ansi2 || t.done) : t.blocked;
  const val = Number(trend.value);
  const formatted = Number.isFinite(val)
    ? `${up ? "+" : "-"}${Math.abs(val)}%`
    : up
    ? "+"
    : "-";
  return div()
    .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
    .font_medium()
    .text_color(fg)
    .whitespace_nowrap()
    .child(selectablePlain(id, formatted, sel, fg));
}

function attachCardBlockAction(cardEl, blockAction, itemLabel, keyId, ctx, blockNode = null) {
  if (!blockAction || !ctx.interactive) return cardEl;
  const act = extractButtonAction({ props: { label: itemLabel, action: blockAction } });
  const openUrl = act.kind === "open_url" ? urlOpener(act.url) : null;
  const ctrlKey = (blockNode && ctx.page?.analysis?.nodeToControlKey?.get(blockNode)) || keyId;
  return cardEl
    .cursor_pointer()
    .hover((s) => s.bg(ctx.t.hover).border_color(ctx.t.accent))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      if (act.kind === "open_url") openUrl?.(cx);
      else ctx.onAction?.(ctrlKey, act.label, act.message);
    });
}

function renderCardGrid(cards, p, compact) {
  const gap = compact ? 6 : resolveGap(p.gap, 10);
  return div()
    .w_full()
    .min_w(0)
    .flex()
    .flex_row()
    .flex_wrap()
    .gap(gap)
    .children(cards);
}

export function renderCardNode(node, keyId, activeFormKey, ctx) {
  const { t, canvasBg, interactive, compact, renderNode } = ctx;
  const p = node.props ?? {};

  switch (node.typeName) {
    case "Text":
    case "BoldText": {
      const sel = interactive && !compact;
      const isBold = node.typeName === "BoldText";
      const valPx = textSizePx(p.size ?? "sm", compact);
      const subPx = compact ? COMPACT_TYPE.xs : TYPE.xs;
      const subColor = metricSubtextColor(p.subtext, p.subtextVariant, t);

      let valEl = div()
        .text_size(valPx)
        .text_color(t.foreground)
        .child(selectablePlain(`${keyId}-tv`, p.value ?? "", sel));
      if (isBold) valEl = valEl.font_semibold();
      else if (p.variant === "number") valEl = valEl.font_medium();

      const col = div().flex().flex_col().gap(2).min_w(0).child(valEl);
      if (p.subtext) {
        col.child(
          div()
            .text_size(subPx)
            .text_color(subColor)
            .when(p.subtextVariant === "metric", (el) => el.font_medium())
            .child(selectablePlain(`${keyId}-ts`, p.subtext, sel, subColor))
        );
      }
      return col;
    }

    case "IconText": {
      const sel = interactive && !compact;
      const vertical = p.layout === "vertical";
      const badge = renderIconBadge(
        p.icon,
        { variant: p.iconVariant ?? "neutral", size: p.iconSize ?? (compact ? "s" : "m") },
        t
      );
      const textCol = div()
        .flex()
        .flex_col()
        .gap(1)
        .flex_1()
        .min_w(0)
        .child(
          div()
            .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
            [p.bold ? "font_semibold" : "font_medium"]()
            .text_color(t.foreground)
            .child(selectablePlain(`${keyId}-itt`, p.title ?? "", sel))
        )
        .when(Boolean(p.subtitle), (el) =>
          el.child(
            div()
              .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
              .text_color(t.muted)
              .child(selectablePlain(`${keyId}-its`, p.subtitle, sel, t.muted))
          )
        );

      return div()
        .flex()
        [vertical ? "flex_col" : "flex_row"]()
        [vertical ? "items_start" : "items_center"]()
        .gap(vertical ? 6 : 8)
        .min_w(0)
        .child(badge)
        .child(textCol);
    }

    case "ImageText": {
      const sel = interactive && !compact;
      const vertical = p.layout === "vertical";
      const imgPx = Number(p.imageSize) || (compact ? 28 : 36);
      const thumb = renderSafeImage(
        p.src,
        p.alt || p.title,
        { width: imgPx, height: imgPx, radius: RADIUS.md, canvasBg },
        t
      );
      const textCol = div()
        .flex()
        .flex_col()
        .gap(1)
        .flex_1()
        .min_w(0)
        .child(
          div()
            .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
            [p.bold ? "font_semibold" : "font_medium"]()
            .text_color(t.foreground)
            .child(selectablePlain(`${keyId}-imt`, p.title ?? "", sel))
        )
        .when(Boolean(p.subtitle), (el) =>
          el.child(
            div()
              .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
              .text_color(t.muted)
              .child(selectablePlain(`${keyId}-ims`, p.subtitle, sel, t.muted))
          )
        );

      return div()
        .flex()
        [vertical ? "flex_col" : "flex_row"]()
        [vertical ? "items_start" : "items_center"]()
        .gap(vertical ? 6 : 8)
        .min_w(0)
        .child(thumb)
        .child(textCol);
    }

    case "ImageTextLarge": {
      const sel = interactive && !compact;
      const banner = renderSafeImage(
        p.src,
        p.alt || p.title,
        { height: compact ? 64 : 120, radius: RADIUS.md, canvasBg },
        t
      );
      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(6)
        .child(banner)
        .child(
          div()
            .flex()
            .flex_col()
            .gap(2)
            .child(
              div()
                .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
                [p.bold === false ? "font_medium" : "font_semibold"]()
                .text_color(t.foreground)
                .child(selectablePlain(`${keyId}-imlt`, p.title ?? "", sel))
            )
            .when(Boolean(p.subtitle), (el) =>
              el.child(
                div()
                  .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
                  .text_color(t.muted)
                  .child(selectablePlain(`${keyId}-imls`, p.subtitle, sel, t.muted))
              )
            )
        );
    }

    case "MetricIndicatorInline": {
      const sel = interactive && !compact;
      const trendEl = renderTrendText(p.trend, t, compact, sel, `${keyId}-mi-tr`);
      return div()
        .flex()
        .flex_row()
        .flex_wrap()
        .items_baseline()
        .gap(5)
        .min_w(0)
        .child(
          div()
            .text_size(compact ? TYPE.sm : TYPE.lg)
            .font_semibold()
            .text_color(t.foreground)
            .child(selectablePlain(`${keyId}-mi-v`, p.value ?? "", sel))
        )
        .when(Boolean(trendEl), (el) => el.child(trendEl))
        .when(Boolean(p.subtext), (el) =>
          el.child(
            div()
              .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
              .text_color(t.muted)
              .child(selectablePlain(`${keyId}-mi-s`, p.subtext, sel, t.muted))
          )
        );
    }

    case "MetricIndicatorWithStrikethrough": {
      const sel = interactive && !compact;
      const trendEl = renderTrendText(p.trend, t, compact, sel, `${keyId}-mis-tr`);
      return div()
        .flex()
        .flex_col()
        .gap(2)
        .min_w(0)
        .child(
          div()
            .flex()
            .flex_row()
            .flex_wrap()
            .items_baseline()
            .gap(6)
            .child(
              div()
                .text_size(compact ? TYPE.sm : TYPE.lg)
                .font_semibold()
                .text_color(t.foreground)
                .child(selectablePlain(`${keyId}-mis-v`, p.value ?? "", sel))
            )
            .when(Boolean(p.previousValue), (el) =>
              el.child(
                div()
                  .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                  .text_color(t.muted)
                  .line_through()
                  .child(selectablePlain(`${keyId}-mis-p`, p.previousValue, sel, t.muted))
              )
            )
            .when(Boolean(trendEl), (el) => el.child(trendEl))
        )
        .when(Boolean(p.subtext), (el) =>
          el.child(
            div()
              .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
              .text_color(t.muted)
              .child(selectablePlain(`${keyId}-mis-s`, p.subtext, sel, t.muted))
          )
        );
    }

    case "SnippetCardItem": {
      const lhs = p.lhs ? renderNode(p.lhs, activeFormKey) : null;
      const rhs = p.rhs ? renderNode(p.rhs, activeFormKey) : null;
      return div()
        .id(`${keyId}-snip`)
        .min_w(compact ? 140 : 200)
        .flex_1()
        .flex()
        .flex_row()
        .items_center()
        .justify_between()
        .gap(10)
        .p(compact ? 8 : 10)
        .rounded(RADIUS.lg)
        .bg(canvasBg)
        .border_1()
        .border_color(t.border)
        .when(Boolean(lhs), (el) => el.child(div().flex_1().min_w(0).child(lhs)))
        .when(Boolean(rhs), (el) => el.child(div().flex_none().text_right().child(rhs)));
    }

    case "SnippetCardBlock": {
      const items = Array.isArray(p.items) ? p.items : [];
      const clickable = Boolean(p.action && interactive);
      const cards = items.map((item, idx) => {
        const ip = item?.props ?? {};
        const lhs = ip.lhs ? renderNode(ip.lhs, activeFormKey) : null;
        const rhs = ip.rhs ? renderNode(ip.rhs, activeFormKey) : null;
        const label = String(ip.lhs?.props?.title ?? ip.id ?? `Item ${idx + 1}`);
        const card = div()
          .id(`${keyId}-sb-${idx}`)
          .min_w(compact ? 140 : 200)
          .flex_1()
          .flex()
          .flex_row()
          .items_center()
          .justify_between()
          .gap(10)
          .p(compact ? 8 : 10)
          .rounded(RADIUS.lg)
          .bg(clickable ? t.surface : canvasBg)
          .border_1()
          .border_color(t.border)
          .when(Boolean(lhs), (el) => el.child(div().flex_1().min_w(0).child(lhs)))
          .when(Boolean(rhs), (el) => el.child(div().flex_none().text_right().child(rhs)))
          .when(clickable, (el) =>
            el.child(div().flex_none().text_size(TYPE.sm).text_color(t.muted).child("›"))
          );
        return attachCardBlockAction(card, p.action, label, `${keyId}-sb-${idx}`, ctx, node);
      });
      return renderCardGrid(cards, p, compact);
    }

    case "OverviewCardItem": {
      const top = p.top ? renderNode(p.top, activeFormKey) : null;
      const bottom = p.bottom ? renderNode(p.bottom, activeFormKey) : null;
      return div()
        .id(`${keyId}-ov`)
        .min_w(compact ? 140 : 180)
        .flex_1()
        .flex()
        .flex_col()
        .justify_between()
        .gap(compact ? 6 : 14)
        .p(compact ? 8 : 12)
        .rounded(RADIUS.lg)
        .bg(canvasBg)
        .border_1()
        .border_color(t.border)
        .when(Boolean(top), (el) => el.child(top))
        .when(Boolean(bottom), (el) => el.child(bottom));
    }

    case "OverviewCardBlock": {
      const items = Array.isArray(p.items) ? p.items : [];
      const clickable = Boolean(p.action && interactive);
      const cards = items.map((item, idx) => {
        const ip = item?.props ?? {};
        const top = ip.top ? renderNode(ip.top, activeFormKey) : null;
        const bottom = ip.bottom ? renderNode(ip.bottom, activeFormKey) : null;
        const label = String(ip.top?.props?.title ?? ip.top?.props?.value ?? ip.id ?? `Metric ${idx + 1}`);
        const topRow = div()
          .w_full()
          .flex()
          .flex_row()
          .items_start()
          .justify_between()
          .gap(8)
          .when(Boolean(top), (el) => el.child(div().flex_1().min_w(0).child(top)))
          .when(clickable, (el) =>
            el.child(div().flex_none().text_size(TYPE.sm).text_color(t.muted).child("›"))
          );
        const card = div()
          .id(`${keyId}-ovb-${idx}`)
          .min_w(compact ? 140 : 180)
          .flex_1()
          .flex()
          .flex_col()
          .justify_between()
          .gap(compact ? 6 : 14)
          .p(compact ? 8 : 12)
          .rounded(RADIUS.lg)
          .bg(clickable ? t.surface : canvasBg)
          .border_1()
          .border_color(t.border)
          .child(topRow)
          .when(Boolean(bottom), (el) => el.child(bottom));
        return attachCardBlockAction(card, p.action, label, `${keyId}-ovb-${idx}`, ctx, node);
      });
      return renderCardGrid(cards, p, compact);
    }

    case "ContextCardItem": {
      return renderSingleContextCard(p, `${keyId}-ctx`, activeFormKey, ctx, false);
    }

    case "ContextCardBlock": {
      const items = Array.isArray(p.items) ? p.items : [];
      const clickable = Boolean(p.action && interactive);
      const cards = items.map((item, idx) => {
        const ip = item?.props ?? {};
        const label =
          typeof ip.title === "string"
            ? ip.title
            : String(ip.title?.props?.text ?? ip.id ?? `Card ${idx + 1}`);
        const card = renderSingleContextCard(ip, `${keyId}-cb-${idx}`, activeFormKey, ctx, clickable);
        return attachCardBlockAction(card, p.action, label, `${keyId}-cb-${idx}`, ctx, node);
      });
      return renderCardGrid(cards, p, compact);
    }

    case "CompositeCardItem": {
      return renderSingleCompositeCard(p, `${keyId}-comp`, activeFormKey, ctx, false);
    }

    case "CompositeCardBlock": {
      const items = Array.isArray(p.items) ? p.items : [];
      const clickable = Boolean(p.action && interactive);
      const cards = items.map((item, idx) => {
        const ip = item?.props ?? {};
        const label = String(ip.header?.props?.title ?? ip.header?.props?.value ?? ip.id ?? `Card ${idx + 1}`);
        const card = renderSingleCompositeCard(ip, `${keyId}-ccb-${idx}`, activeFormKey, ctx, clickable);
        return attachCardBlockAction(card, p.action, label, `${keyId}-ccb-${idx}`, ctx, node);
      });
      return renderCardGrid(cards, p, compact);
    }

    case "VisualCardItem": {
      return renderSingleVisualCard(p, `${keyId}-vis`, activeFormKey, ctx, false);
    }

    case "VisualCardBlock": {
      const items = Array.isArray(p.items) ? p.items : [];
      const clickable = Boolean(p.action && interactive);
      const cards = items.map((item, idx) => {
        const ip = item?.props ?? {};
        const label = String(ip.body?.props?.value ?? ip.id ?? `Card ${idx + 1}`);
        const card = renderSingleVisualCard(ip, `${keyId}-vcb-${idx}`, activeFormKey, ctx, clickable);
        return attachCardBlockAction(card, p.action, label, `${keyId}-vcb-${idx}`, ctx, node);
      });
      return renderCardGrid(cards, p, compact);
    }

    default:
      return null;
  }
}

function renderSingleContextCard(ip, cardId, activeFormKey, ctx, clickable = false) {
  const { t, canvasBg, interactive, compact, renderNode } = ctx;
  const variant = ip.bgColor;
  const hasSemanticBg = variant === "info" || variant === "success" || variant === "warning" || variant === "danger";
  const semantic = hasSemanticBg ? variantTint(variant, t) : null;
  const bg = semantic ? semantic.bg : variant === "gray" || clickable ? t.raised : canvasBg;
  const titleColor = semantic ? semantic.fg : t.muted;
  const bodyColor = semantic ? semantic.fg : t.foreground;

  const titleEl =
    ip.title && typeof ip.title === "object" && ip.title.type === "element"
      ? renderNode(ip.title, activeFormKey)
      : ip.title
      ? div()
          .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
          .text_color(titleColor)
          .child(selectablePlain(`${cardId}-ct`, ip.title, interactive && !compact, titleColor))
      : null;

  const bodyText = ip.body ? String(ip.body).replace(/\\n/g, "\n") : "";
  let bodyEl = null;
  if (bodyText) {
    try {
      bodyEl = div()
        .w_full()
        .min_w(0)
        .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
        .font_semibold()
        .text_color(bodyColor)
        .child(interactive ? TextView.markdown(`${cardId}-md`, bodyText).selectable(true) : bodyText);
    } catch {
      bodyEl = div()
        .w_full()
        .min_w(0)
        .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
        .font_semibold()
        .text_color(bodyColor)
        .child(bodyText);
    }
  }

  return div()
    .id(cardId)
    .min_w(compact ? 150 : 200)
    .flex_1()
    .flex()
    .flex_col()
    .justify_between()
    .gap(compact ? 6 : 14)
    .p(compact ? 8 : 12)
    .rounded(RADIUS.lg)
    .bg(bg)
    .when(Boolean(ip.bgImageSrc), (el) =>
      el.child(
        renderSafeImage(
          ip.bgImageSrc,
          ip.bgImageAlt,
          { height: compact ? 52 : 96, radius: RADIUS.md, canvasBg },
          t
        )
      )
    )
    .when(Boolean(titleEl) || clickable, (el) =>
      el.child(
        div()
          .w_full()
          .flex()
          .flex_row()
          .items_start()
          .justify_between()
          .gap(8)
          .when(Boolean(titleEl), (r) =>
            r.child(div().flex_1().min_w(0).flex().flex_row().items_center().child(titleEl))
          )
          .when(clickable, (r) =>
            r.child(div().flex_none().text_size(TYPE.sm).text_color(titleColor).child("›"))
          )
      )
    )
    .when(Boolean(bodyEl), (el) => el.child(bodyEl));
}

function renderSingleCompositeCard(ip, cardId, activeFormKey, ctx, clickable = false) {
  const { t, canvasBg, compact, renderNode } = ctx;
  const headerEl = ip.header ? renderNode(ip.header, activeFormKey) : null;
  const bodyKids = (Array.isArray(ip.body) ? ip.body : [])
    .map((c) => renderNode(c, activeFormKey))
    .filter(Boolean);
  const priceEl = ip.footer?.price ? renderNode(ip.footer.price, activeFormKey) : null;
  const btnEl = ip.footer?.button ? renderNode(ip.footer.button, activeFormKey) : null;
  const hasFooter = Boolean(priceEl || btnEl);

  return div()
    .id(cardId)
    .min_w(compact ? 160 : 220)
    .flex_1()
    .flex()
    .flex_col()
    .justify_between()
    .gap(compact ? 6 : 12)
    .p(compact ? 8 : 12)
    .rounded(RADIUS.lg)
    .bg(clickable ? t.surface : canvasBg)
    .border_1()
    .border_color(t.border)
    .child(
      div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(compact ? 5 : 10)
        .when(Boolean(headerEl), (el) => el.child(headerEl))
        .children(bodyKids)
    )
    .when(hasFooter, (el) =>
      el.child(
        div()
          .w_full()
          .flex()
          .flex_col()
          .gap(8)
          .when(Boolean(priceEl), (f) => f.child(priceEl))
          .when(Boolean(btnEl), (f) => f.child(btnEl))
      )
    );
}

function renderSingleVisualCard(ip, cardId, activeFormKey, ctx, clickable = false) {
  const { t, canvasBg, compact, renderNode } = ctx;
  const tagEl = ip.tag ? renderNode(ip.tag, activeFormKey) : null;
  const bodyEl = ip.body ? renderNode(ip.body, activeFormKey) : null;
  const cardH = compact ? 110 : 210;

  return div()
    .id(cardId)
    .relative()
    .min_w(compact ? 150 : 200)
    .h(cardH)
    .flex_1()
    .flex()
    .flex_col()
    .justify_between()
    .rounded(RADIUS.lg)
    .bg(t.raised)
    .border_1()
    .border_color(t.border)
    .overflow_hidden()
    .when(Boolean(ip.bgImageSrc), (el) =>
      el.child(
        div()
          .absolute()
          .inset_0()
          .child(
            renderSafeImage(
              ip.bgImageSrc,
              ip.bgImageAlt,
              { height: cardH, radius: 0, canvasBg },
              t
            )
          )
      )
    )
    .child(
      div()
        .relative()
        .w_full()
        .flex()
        .flex_row()
        .items_start()
        .justify_between()
        .p(compact ? 6 : 10)
        .when(Boolean(tagEl), (el) => el.child(tagEl))
        .when(!tagEl, (el) => el.child(div()))
        .when(clickable, (el) =>
          el.child(
            div()
              .px(5)
              .py(2)
              .rounded(RADIUS.sm)
              .bg("#00000066")
              .text_size(TYPE.xs)
              .text_color("#ffffff")
              .child("›")
          )
        )
    )
    .when(Boolean(bodyEl), (el) =>
      el.child(
        div()
          .relative()
          .mx(compact ? 6 : 10)
          .mb(compact ? 6 : 10)
          .px(compact ? 8 : 10)
          .py(compact ? 6 : 8)
          .rounded(RADIUS.md)
          .bg(t.surface)
          .border_1()
          .border_color(t.border)
          .child(bodyEl)
      )
    );
}
