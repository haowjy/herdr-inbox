import { div } from "gpui-kit";
import { COMPACT_TYPE, RADIUS, TYPE } from "./ui-tokens.js";
import {
  extractButtonAction,
  urlOpener,
  renderIconBadge,
  renderSafeImage,
  resolveGap,
  selectablePlain,
  selectableText,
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

function attachCardBlockAction(cardEl, blockAction, itemLabel, keyId, ctx, blockNode = null, borderless = false) {
  if (!blockAction || !ctx.interactive) return cardEl;
  const act = extractButtonAction({ props: { label: itemLabel, action: blockAction } });
  const openUrl = act.kind === "open_url" ? urlOpener(act.url) : null;
  const ctrlKey = (blockNode && ctx.page?.analysis?.nodeToControlKey?.get(blockNode)) || keyId;
  const fire = (cx) => {
    if (act.kind === "open_url") openUrl?.(cx);
    else ctx.onAction?.(ctrlKey, act.label, act.message);
  };
  return ctx
    .focusable(cardEl, keyId)
    .cursor_pointer()
    .hover((s) => (borderless ? s.opacity(0.92) : s.bg(ctx.t.hover).border_color(ctx.t.accent)))
    .active((s) => s.opacity(0.88))
    .focus((s) => s.border_2().border_color(ctx.t.accent))
    .on_click((_e, cx) => fire(cx))
    .on_key_down((e, cx) => {
      if (e.key === "enter" || e.key === "space" || e.key === " ") {
        fire(cx);
        cx.stop_propagation();
      }
    });
}

function getRowConfiguration(n, maxPerRow) {
  if (n <= 0) return [];
  if (n === 1) return [1];
  if (maxPerRow === 2) {
    const fullRows = Math.floor(n / 2);
    const remainder = n % 2;
    const result = Array(fullRows).fill(2);
    if (remainder) result.push(1);
    return result;
  }
  if (n % 3 === 0) return Array(n / 3).fill(3);
  if (n % 3 === 2) {
    const threes = Math.floor(n / 3);
    const result = Array(threes).fill(3);
    result.splice(Math.ceil(result.length / 2), 0, 2);
    return result;
  }
  const threes = Math.floor((n - 4) / 3);
  const result = Array(threes).fill(3);
  return [...result, 2, 2];
}

function renderCardGrid(cards, p, compact, maxPerRow = 2) {
  const gap = compact ? 6 : resolveGap(p.gap, 10);
  const rows = getRowConfiguration(cards.length, compact ? 2 : maxPerRow);
  const rowEls = [];
  let offset = 0;
  for (const count of rows) {
    const slice = cards.slice(offset, offset + count);
    offset += count;
    rowEls.push(
      div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_row()
        .items_stretch()
        .gap(gap)
        .children(slice)
    );
  }
  return div()
    .w_full()
    .min_w(0)
    .flex()
    .flex_col()
    .gap(gap)
    .children(rowEls);
}

function renderCardContainer(cards, p, keyId, node, ctx, maxPerRow = 2) {
  const { t, interactive, compact, getUiState, setUiState } = ctx;
  if (p.layout !== "carousel" || compact || cards.length <= maxPerRow) {
    return renderCardGrid(cards, p, compact, maxPerRow);
  }
  const visibleCount = maxPerRow;
  const gap = resolveGap(p.gap, 10);
  const stateKey = `cardcar:${node.statementId || keyId}`;
  const maxStart = Math.max(0, cards.length - visibleCount);
  const rawIdx = Number(getUiState(stateKey, 0)) || 0;
  const startIdx = Math.min(maxStart, Math.max(0, rawIdx));
  const row = div()
    .w_full()
    .min_w(0)
    .flex()
    .flex_row()
    .items_stretch()
    .gap(gap)
    .children(cards.slice(startIdx, startIdx + visibleCount));

  const makeNavBtn = (btnId, label, tip, nextIdx) => {
    let btn = div()
      .id(btnId)
      .w(28)
      .h(28)
      .flex_none()
      .rounded(RADIUS.sm)
      .bg(t.surface)
      .border_1()
      .border_color(t.border)
      .shadow_md()
      .flex()
      .items_center()
      .justify_center()
      .text_size(TYPE.md)
      .text_color(t.foreground)
      .child(label);
    if (interactive) {
      btn = btn
        .cursor_pointer()
        .tooltip(tip)
        .hover((s) => s.bg(t.hover))
        .active((s) => s.opacity(0.8))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => setUiState(stateKey, nextIdx));
    }
    return btn;
  };

  return div()
    .relative()
    .w_full()
    .min_w(0)
    .child(row)
    .when(startIdx > 0, (el) =>
      el.child(
        div()
          .absolute()
          .top_0()
          .bottom_0()
          .left(-10)
          .flex()
          .items_center()
          .child(makeNavBtn(`${keyId}-cprev`, "‹", "Previous", Math.max(0, startIdx - 1)))
      )
    )
    .when(startIdx < maxStart, (el) =>
      el.child(
        div()
          .absolute()
          .top_0()
          .bottom_0()
          .right(-10)
          .flex()
          .items_center()
          .child(makeNavBtn(`${keyId}-cnext`, "›", "Next", Math.min(maxStart, startIdx + 1)))
      )
    );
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
        .child(selectablePlain(`${keyId}-tv`, p.value ?? "", sel, null, { bold: isBold }));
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
            .child(selectablePlain(`${keyId}-itt`, p.title ?? "", sel, null, { bold: Boolean(p.bold) }))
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
        .items_start()
        .gap(vertical ? 6 : 10)
        .min_w(0)
        .child(badge)
        .child(textCol);
    }

    case "ImageText": {
      const sel = interactive && !compact;
      const vertical = p.layout === "vertical";
      const imgPx = Number(p.imageSize) || (compact ? 28 : 40);
      const thumb = renderSafeImage(
        p.src,
        p.alt || p.title,
        { width: imgPx, height: imgPx, radius: RADIUS.lg, canvasBg },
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
            .child(selectablePlain(`${keyId}-imt`, p.title ?? "", sel, null, { bold: Boolean(p.bold) }))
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
        { height: compact ? 64 : 180, radius: RADIUS.lg, border: false, canvasBg },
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
                .child(selectablePlain(`${keyId}-imlt`, p.title ?? "", sel, null, { bold: p.bold !== false }))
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
            .child(selectablePlain(`${keyId}-mi-v`, p.value ?? "", sel, null, { bold: true }))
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
                .child(selectablePlain(`${keyId}-mis-v`, p.value ?? "", sel, null, { bold: true }))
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
          .min_w(0)
          .flex_1()
          .flex()
          .flex_row()
          .items_center()
          .justify_between()
          .gap(10)
          .p(compact ? 8 : 10)
          .rounded(compact ? RADIUS.lg : 14)
          .bg(clickable ? t.surface : canvasBg)
          .border_1()
          .border_color(t.border)
          .when(clickable, (el) => el.shadow_sm())
          .when(Boolean(lhs), (el) => el.child(div().flex_1().min_w(0).child(lhs)))
          .when(Boolean(rhs), (el) => el.child(div().flex_none().text_right().child(rhs)));
        return attachCardBlockAction(card, p.action, label, `${keyId}-sb-${idx}`, ctx, node);
      });
      return renderCardGrid(cards, p, compact, 2);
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
          .when(clickable, (el) => el.shadow_sm())
          .child(topRow)
          .when(Boolean(bottom), (el) => el.child(bottom));
        return attachCardBlockAction(card, p.action, label, `${keyId}-ovb-${idx}`, ctx, node);
      });
      return renderCardContainer(cards, p, keyId, node, ctx, 3);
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
        return attachCardBlockAction(card, p.action, label, `${keyId}-cb-${idx}`, ctx, node, true);
      });
      return renderCardContainer(cards, p, keyId, node, ctx, 3);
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
      return renderCardContainer(cards, p, keyId, node, ctx, 2);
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
      return renderCardContainer(cards, p, keyId, node, ctx, 3);
    }

    default:
      return null;
  }
}

function renderSingleContextCard(ip, cardId, activeFormKey, ctx, clickable = false) {
  const { t, canvasBg, interactive, compact, renderNode } = ctx;
  const hasBgImage = Boolean(ip.bgImageSrc);
  const variant = ip.bgColor;
  const hasSemanticBg = !hasBgImage && (variant === "info" || variant === "success" || variant === "warning" || variant === "danger");
  const semantic = hasSemanticBg ? variantTint(variant, t) : null;
  const bg = semantic ? semantic.bg : variant === "gray" || clickable ? t.raised : canvasBg;
  const titleColor = hasBgImage ? "#ffffffcc" : semantic ? semantic.fg : t.muted;
  const bodyColor = hasBgImage ? "#ffffff" : semantic ? semantic.fg : t.foreground;

  const isTagTitle = ip.title && typeof ip.title === "object" && ip.title.type === "element";
  const titleEl = isTagTitle
    ? hasBgImage && ip.title.typeName === "Tag"
      ? div()
          .px(8)
          .py(4)
          .rounded(RADIUS.sm)
          .bg("#00000066")
          .text_size(TYPE.xs)
          .font_medium()
          .text_color("#ffffff")
          .child(String(ip.title.props?.text ?? ""))
      : renderNode(ip.title, activeFormKey)
    : ip.title
    ? div()
        .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
        .text_color(titleColor)
        .child(selectablePlain(`${cardId}-ct`, ip.title, interactive && !compact && !clickable, titleColor))
    : null;

  const bodyText = ip.body ? String(ip.body).replace(/\\n/g, "\n") : "";
  const hasMarkdownSyntax = /\[[^\]]+\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*/.test(bodyText);
  let bodyEl = null;
  if (bodyText) {
    try {
      bodyEl = div()
        .w_full()
        .min_w(0)
        .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
        .font_semibold()
        .text_color(bodyColor)
        .child(
          interactive && !clickable && !hasBgImage && hasMarkdownSyntax
            ? selectableText(`${cardId}-md`, bodyText, true, bodyColor, { bold: true })
            : selectablePlain(`${cardId}-b`, bodyText, interactive && !compact && !clickable, bodyColor, { bold: true })
        );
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
    .relative()
    .min_w(0)
    .when(hasBgImage, (el) => el.min_h(compact ? 90 : 140))
    .flex_1()
    .flex()
    .flex_col()
    [hasBgImage ? "justify_between" : "justify_start"]()
    .gap(compact ? 6 : 18)
    .p(compact ? 8 : 12)
    .rounded(RADIUS.lg)
    .bg(bg)
    .overflow_hidden()
    .when(hasBgImage, (el) =>
      el
        .child(
          div()
            .absolute()
            .inset_0()
            .child(
              renderSafeImage(
                ip.bgImageSrc,
                ip.bgImageAlt,
                { height: compact ? 90 : 160, radius: 0, border: false, canvasBg },
                t
              )
            )
        )
        .child(div().absolute().inset_0().bg("#00000073"))
    )
    .when(Boolean(titleEl) || clickable, (el) =>
      el.child(
        div()
          .relative()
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
    .when(Boolean(bodyEl), (el) => el.child(div().relative().w_full().min_w(0).child(bodyEl)));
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
    .when(clickable, (el) => el.shadow_sm())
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
  const hasBgImage = Boolean(ip.bgImageSrc);
  const tagEl = ip.tag
    ? hasBgImage && ip.tag.typeName === "Tag"
      ? div()
          .px(8)
          .py(4)
          .rounded(RADIUS.sm)
          .bg("#00000066")
          .text_size(TYPE.xs)
          .font_medium()
          .text_color("#ffffff")
          .child(String(ip.tag.props?.text ?? ""))
      : renderNode(ip.tag, activeFormKey)
    : null;
  const bodyEl = ip.body ? renderNode(ip.body, activeFormKey) : null;
  const cardH = compact ? 110 : 280;

  return div()
    .id(cardId)
    .relative()
    .min_w(0)
    .h(cardH)
    .flex_1()
    .flex()
    .flex_col()
    .justify_between()
    .rounded(RADIUS.lg)
    .bg(t.raised)
    .border_1()
    .border_color(t.border)
    .when(clickable, (el) => el.shadow_sm())
    .overflow_hidden()
    .when(hasBgImage, (el) =>
      el
        .child(
          div()
            .absolute()
            .inset_0()
            .child(
              renderSafeImage(
                ip.bgImageSrc,
                ip.bgImageAlt,
                { height: cardH, radius: 0, border: false, canvasBg },
                t
              )
            )
        )
        .child(div().absolute().inset_0().bg("#0000004d"))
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
