import { div } from "gpui-kit";
import { TextView } from "gpui-base";
import { COMPACT_TYPE, RADIUS, TYPE } from "./ui-tokens.js";
import {
  extractButtonAction,
  iconGlyph,
  urlOpener,
  renderSafeImage,
  renderTag,
  selectablePlain,
  selectableText,
  variantColor,
} from "./render-shared.js";

export function renderContentNode(node, keyId, _activeFormKey, ctx) {
  const { t, canvasBg, page, interactive, compact, getUiState, setUiState, onAction } = ctx;
  const p = node.props ?? {};

  switch (node.typeName) {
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
        .text_color(t.foreground)
        .child(selectableText(`${keyId}-txt`, p.text ?? "", interactive));
      if (size === "small-heavy" || size === "large-heavy") {
        el = el.font_semibold();
      }
      return el;
    }

    case "MarkDownRenderer": {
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
        return wrap.child(TextView.markdown(keyId, md).selectable(interactive));
      } catch {
        return wrap.child(md);
      }
    }

    case "Callout":
    case "TextCallout": {
      const sel = interactive && !compact;
      const variant = p.variant ?? (node.typeName === "Callout" ? "info" : "neutral");
      const accentColor = variant === "neutral" ? t.foreground : variantColor(variant, t);
      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(2)
        .border_l_2()
        .border_color(accentColor)
        .pl(compact ? 8 : 14)
        .when(Boolean(p.title), (el) =>
          el.child(
            div()
              .w_full()
              .min_w(0)
              .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
              .font_semibold()
              .text_color(accentColor)
              .child(selectablePlain(`${keyId}-ctitle`, p.title, sel, accentColor))
          )
        )
        .when(Boolean(p.description), (el) =>
          el.child(
            div()
              .w_full()
              .min_w(0)
              .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
              .text_color(t.foreground)
              .child(selectableText(`${keyId}-cdesc`, p.description, interactive))
          )
        );
    }

    case "CodeBlock": {
      const lang = String(p.language ?? "");
      const code = String(p.codeString ?? "").replace(/\\n/g, "\n");
      // Interactive: the markdown view draws the code box (selectable), so the
      // language and Copy sit in one slim row above it instead of a second frame.
      if (interactive) {
        const copiedKey = `${keyId}-copied`;
        const copied = getUiState(copiedKey, false);
        const maxTicks = Math.max(2, ...Array.from(code.matchAll(/`+/g), (m) => m[0].length));
        const fence = "`".repeat(maxTicks + 1);
        return div()
          .w_full()
          .min_w(0)
          .flex()
          .flex_col()
          .gap(2)
          .when(!compact, (el) =>
            el.child(
              div()
                .h(20)
                .flex()
                .flex_row()
                .items_center()
                .justify_between()
                .text_size(TYPE.xs)
                .text_color(t.muted)
                .child(lang)
                .child(
                  div()
                    .id(`${keyId}-copy`)
                    .h(20)
                    .px(6)
                    .flex()
                    .items_center()
                    .rounded(RADIUS.sm)
                    .text_color(copied ? t.done : t.muted)
                    .hover((s) => s.bg(t.hover).text_color(t.foreground))
                    .cursor_pointer()
                    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                    .on_click((_e, cx) => {
                      cx.write_to_clipboard(code);
                      setUiState(copiedKey, true);
                      cx.timer.after(1500, () => setUiState(copiedKey, false));
                    })
                    .child(copied ? "Copied" : "Copy")
                )
            )
          )
          .child(
            div()
              .text_size(compact ? COMPACT_TYPE.sm : TYPE.sm)
              .text_color(t.foreground)
              .child(selectableText(`${keyId}-code`, `${fence}\n${code}\n${fence}`, true))
          );
      }
      return div()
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
            .child(code)
        );
    }

    case "Image": {
      return renderSafeImage(
        p.src,
        p.alt,
        { height: compact ? 72 : 160, radius: RADIUS.md, canvasBg },
        t
      );
    }

    case "ImageBlock": {
      return renderSafeImage(
        p.src,
        p.alt,
        { height: compact ? 84 : 200, radius: RADIUS.lg, canvasBg },
        t
      );
    }

    case "ImageGallery": {
      const images = Array.isArray(p.images) ? p.images : [];
      if (images.length === 0) return div();
      const stateKey = `imggal:${node.statementId || keyId}`;
      const selectedIdx = getUiState(stateKey, -1);

      const grid = div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_row()
        .flex_wrap()
        .gap(compact ? 4 : 8)
        .children(
          images.map((item, idx) => {
            const isSel = selectedIdx === idx;
            let tile = div()
              .id(`${keyId}-ig-${idx}`)
              .min_w(compact ? 80 : 150)
              .flex_1()
              .flex()
              .flex_col()
              .gap(4)
              .p(4)
              .rounded(RADIUS.md)
              .bg(t.surface)
              .border_1()
              .border_color(isSel ? t.accent : t.border)
              .child(
                renderSafeImage(
                  item?.src,
                  item?.alt,
                  {
                    height: compact ? 56 : 112,
                    radius: RADIUS.sm,
                    canvasBg,
                    // Opening the image also selects its tile, so its details show beneath.
                    onClick: () => setUiState(stateKey, idx),
                  },
                  t
                )
              )
              .when(Boolean(item?.alt) && !compact, (el) =>
                el.child(
                  div()
                    .text_size(TYPE.xs)
                    .text_color(t.muted)
                    .truncate()
                    .child(String(item.alt))
                )
              );
            if (interactive) {
              tile = tile
                .cursor_pointer()
                .hover((s) => s.border_color(t.accent))
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click(() => setUiState(stateKey, isSel ? -1 : idx));
            }
            return tile;
          })
        );

      const active = selectedIdx >= 0 ? images[selectedIdx] : null;
      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(8)
        .child(grid)
        .when(Boolean(active && (active.details || active.alt)) && !compact, (el) =>
          el.child(
            div()
              .w_full()
              .px(10)
              .py(7)
              .rounded(RADIUS.md)
              .bg(t.raised)
              .border_1()
              .border_color(t.border)
              .flex()
              .flex_col()
              .gap(2)
              .when(Boolean(active.alt), (b) =>
                b.child(div().text_size(TYPE.sm).font_semibold().text_color(t.foreground).child(selectablePlain(`${keyId}-ig-alt`, active.alt, interactive)))
              )
              .when(Boolean(active.details), (b) =>
                b.child(div().text_size(TYPE.xs).text_color(t.muted).child(selectablePlain(`${keyId}-ig-det`, active.details, interactive, t.muted)))
              )
          )
        );
    }

    case "TagBlock": {
      const tags = Array.isArray(p.tags) ? p.tags : [];
      const sz = p.size ?? (compact ? "sm" : "md");
      const sel = interactive && !compact;
      return div()
        .flex()
        .flex_row()
        .flex_wrap()
        .gap(compact ? 4 : 6)
        .children(tags.map((txt, idx) => renderTag(String(txt), "neutral", sz, t, null, sel, `${keyId}-tb-${idx}`)));
    }

    case "Tag": {
      return renderTag(
        String(p.text ?? ""),
        p.variant ?? "neutral",
        p.size ?? (compact ? "sm" : "md"),
        t,
        p.icon ?? null,
        interactive && !compact,
        keyId
      );
    }

    case "Icon": {
      const glyph = iconGlyph(p.name, p.category);
      return div()
        .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
        .text_color(t.foreground)
        .child(glyph);
    }

    case "ListBlock": {
      const items = Array.isArray(p.items) ? p.items : [];
      const isSmall = p.size === "small" || compact;
      const isImage = p.variant === "image";
      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(isSmall ? 8 : 14)
        .children(
          items.map((item, idx) => {
            const ip = item?.props ?? {};
            const hasSub = Boolean(ip.subtitle);
            const hasAct = Boolean(ip.actionLabel);
            const boxPx = hasSub ? (isSmall ? 30 : 36) : (isSmall ? 20 : 24);
            const leading =
              isImage && ip.image?.src
                ? renderSafeImage(
                    ip.image.src,
                    ip.image.alt,
                    { width: boxPx, height: boxPx, radius: RADIUS.md, canvasBg },
                    t
                  )
                : div()
                    .w(boxPx)
                    .h(boxPx)
                    .flex_none()
                    .rounded(hasSub ? RADIUS.md : RADIUS.sm)
                    .bg(t.raised)
                    .flex()
                    .items_center()
                    .justify_center()
                    .text_size(isSmall ? COMPACT_TYPE.xs : TYPE.sm)
                    .font_medium()
                    .text_color(t.muted)
                    .child(String(idx + 1));

            const row = div()
              .id(`${keyId}-li-${idx}`)
              .w_full()
              .flex()
              .flex_row()
              [hasSub ? "items_start" : "items_center"]()
              .justify_between()
              .gap(isSmall ? 8 : 12)
              .when(hasAct && idx < items.length - 1, (el) =>
                el.pb(isSmall ? 8 : 12).border_b_1().border_color(t.border)
              )
              .child(
                div()
                  .flex()
                  .flex_row()
                  [hasSub ? "items_start" : "items_center"]()
                  .gap(isSmall ? 8 : 12)
                  .flex_1()
                  .min_w(0)
                  .child(leading)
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
                          .text_color(t.foreground)
                          .child(selectablePlain(`${keyId}-li-t-${idx}`, ip.title ?? "", interactive && !compact))
                      )
                      .when(hasSub, (el) =>
                        el.child(
                          div()
                            .text_size(isSmall ? COMPACT_TYPE.xs : TYPE.sm)
                            .text_color(t.muted)
                            .child(selectablePlain(`${keyId}-li-s-${idx}`, ip.subtitle, interactive && !compact, t.muted))
                        )
                      )
                  )
              );

            if (hasAct) {
              let actEl = div()
                .id(`${keyId}-li-act-${idx}`)
                .flex()
                .flex_row()
                .items_center()
                .gap(4)
                .flex_none()
                .text_size(isSmall ? COMPACT_TYPE.xs : TYPE.sm)
                .text_color(t.muted)
                .child(String(ip.actionLabel))
                .child("›");
              if (interactive && ip.action) {
                const act = extractButtonAction({ props: { label: ip.actionLabel, action: ip.action } });
                const openUrl = act.kind === "open_url" ? urlOpener(act.url) : null;
                const itemCtrlKey = page?.analysis?.nodeToControlKey?.get(item) ?? `${keyId}-li-${idx}`;
                actEl = actEl
                  .cursor_pointer()
                  .hover((s) => s.text_color(t.foreground))
                  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                  .on_click((_e, cx) => {
                    if (act.kind === "open_url") openUrl?.(cx);
                    else onAction?.(itemCtrlKey, act.label, act.message);
                  });
              }
              row.child(actEl);
            }
            return row;
          })
        );
    }

    case "ListItem": {
      const sel = interactive && !compact;
      return div()
        .flex()
        .flex_col()
        .gap(1)
        .child(div().text_size(TYPE.md).font_medium().text_color(t.foreground).child(selectablePlain(`${keyId}-lit`, p.title ?? "", sel)))
        .when(Boolean(p.subtitle), (el) =>
          el.child(div().text_size(TYPE.sm).text_color(t.muted).child(selectablePlain(`${keyId}-lis`, p.subtitle, sel, t.muted)))
        );
    }

    case "EntityList": {
      const sel = interactive && !compact;
      const rows = Array.isArray(p.rows) ? p.rows : [];
      const isSmall = p.size === "small" || compact;
      const padY = isSmall ? 5 : 9;
      const textSz = isSmall ? COMPACT_TYPE.xs : TYPE.sm;
      const hasFooter = !isSmall && Boolean(p.footer);

      const box = div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col();

      if (!isSmall && p.header) {
        box.child(
          div()
            .w_full()
            .flex()
            .flex_row()
            .items_start()
            .justify_between()
            .gap(12)
            .py(padY)
            .border_b_1()
            .border_color(t.border)
            .child(div().flex_1().min_w(0).text_size(textSz).text_color(t.muted).child(selectablePlain(`${keyId}-ehl`, p.header.left ?? "", sel, t.muted)))
            .child(div().flex_1().min_w(0).text_size(textSz).font_semibold().text_color(t.muted).text_right().child(selectablePlain(`${keyId}-ehr`, p.header.right ?? "", sel, t.muted)))
        );
      }

      if (rows.length === 0) {
        box.child(div().py(padY).text_size(TYPE.xs).text_color(t.dim).child("No entries"));
      } else {
        rows.forEach((r, idx) => {
          const isLast = idx === rows.length - 1 && !hasFooter;
          box.child(
            div()
              .w_full()
              .flex()
              .flex_row()
              .items_start()
              .justify_between()
              .gap(12)
              .py(padY)
              .when(!isLast, (el) => el.border_b_1().border_color(t.border))
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .text_size(textSz)
                  .text_color(t.foreground)
                  .child(selectablePlain(`${keyId}-el-${idx}-l`, r?.left ?? "", sel))
              )
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .text_size(textSz)
                  .font_semibold()
                  .text_color(t.foreground)
                  .text_right()
                  .child(selectablePlain(`${keyId}-el-${idx}-r`, r?.right ?? "", sel))
              )
          );
        });
      }

      if (hasFooter) {
        box.child(
          div()
            .w_full()
            .flex()
            .flex_row()
            .items_start()
            .justify_between()
            .gap(12)
            .py(padY)
            .child(div().flex_1().min_w(0).text_size(TYPE.sm).text_color(t.foreground).child(selectablePlain(`${keyId}-efl`, p.footer.left ?? "", sel)))
            .child(div().flex_1().min_w(0).text_size(TYPE.lg).font_semibold().text_color(t.foreground).text_right().child(selectablePlain(`${keyId}-efr`, p.footer.right ?? "", sel)))
        );
      }

      return box;
    }

    default:
      return null;
  }
}
