import { div } from "gpui-kit";
import { TextView } from "gpui-base";
import { COMPACT_TYPE, RADIUS, TYPE } from "./ui-tokens.js";
import {
  extractButtonAction,
  iconGlyph,
  urlOpener,
  renderSafeImage,
  renderTag,
  selectableText,
  variantColor,
} from "./render-shared.js";

export function renderContentNode(node, keyId, _activeFormKey, ctx) {
  const { t, canvasBg, interactive, compact, getUiState, setUiState, onAction } = ctx;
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
        .text_color(size === "small" ? t.muted : t.foreground)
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

    case "Callout": {
      const variant = p.variant ?? "info";
      const stripeColor = variant === "neutral" ? t.border : variantColor(variant, t);
      return div()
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
    }

    case "TextCallout": {
      const fg = variantColor(p.variant ?? "neutral", t);
      return div()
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
    }

    case "CodeBlock": {
      const lang = String(p.language ?? "");
      const code = String(p.codeString ?? "").replace(/\\n/g, "\n");
      // Interactive: the markdown view draws the code box (selectable), so the
      // language and Copy sit in one slim row above it instead of a second frame.
      if (interactive) {
        const copiedKey = `${keyId}-copied`;
        const copied = getUiState(copiedKey, false);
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
              .child(selectableText(`${keyId}-code`, "```\n" + code + "\n```", true))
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
      const imgEl = renderSafeImage(
        p.src,
        p.alt,
        { height: compact ? 72 : 160, radius: RADIUS.md, canvasBg },
        t
      );
      if (!p.alt || !p.src || compact) return imgEl;
      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(4)
        .child(imgEl)
        .child(div().text_size(TYPE.xs).text_color(t.muted).child(String(p.alt)));
    }

    case "ImageBlock": {
      const imgEl = renderSafeImage(
        p.src,
        p.alt,
        { height: compact ? 84 : 200, radius: RADIUS.lg, canvasBg },
        t
      );
      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(5)
        .child(imgEl)
        .when(Boolean(p.alt) && !compact, (el) =>
          el.child(div().text_size(TYPE.xs).text_color(t.muted).child(String(p.alt)))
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
                b.child(div().text_size(TYPE.sm).font_semibold().text_color(t.foreground).child(String(active.alt)))
              )
              .when(Boolean(active.details), (b) =>
                b.child(div().text_size(TYPE.xs).text_color(t.muted).child(String(active.details)))
              )
          )
        );
    }

    case "TagBlock": {
      const tags = Array.isArray(p.tags) ? p.tags : [];
      const sz = p.size ?? (compact ? "sm" : "md");
      return div()
        .flex()
        .flex_row()
        .flex_wrap()
        .gap(compact ? 4 : 6)
        .children(tags.map((txt) => renderTag(String(txt), "neutral", sz, t)));
    }

    case "Tag": {
      return renderTag(
        String(p.text ?? ""),
        p.variant ?? "neutral",
        p.size ?? (compact ? "sm" : "md"),
        t,
        p.icon ?? null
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
        .rounded(RADIUS.md)
        .border_1()
        .border_color(t.border)
        .bg(t.surface)
        .overflow_hidden()
        .children(
          items.map((item, idx) => {
            const ip = item?.props ?? {};
            const leading =
              isImage && ip.image?.src
                ? renderSafeImage(
                    ip.image.src,
                    ip.image.alt,
                    { width: isSmall ? 24 : 32, height: isSmall ? 24 : 32, radius: RADIUS.sm, canvasBg },
                    t
                  )
                : div()
                    .text_size(isSmall ? COMPACT_TYPE.xs : TYPE.xs)
                    .font_semibold()
                    .text_color(t.dim)
                    .child(`${idx + 1}.`);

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
              let actEl = div()
                .id(`${keyId}-li-act-${idx}`)
                .text_size(TYPE.xs)
                .font_medium()
                .text_color(t.accent)
                .child(String(ip.actionLabel));
              if (interactive && ip.action) {
                const act = extractButtonAction({ props: { label: ip.actionLabel, action: ip.action } });
                const openUrl = act.kind === "open_url" ? urlOpener(act.url) : null;
                const itemCtrlKey = page.analysis?.nodeToControlKey?.get(it) ?? `${keyId}-li-${idx}`;
                actEl = actEl
                  .cursor_pointer()
                  .hover((s) => s.opacity(0.8))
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
      return div()
        .flex()
        .flex_col()
        .gap(1)
        .child(div().text_size(TYPE.md).font_medium().text_color(t.foreground).child(String(p.title ?? "")))
        .when(Boolean(p.subtitle), (el) =>
          el.child(div().text_size(TYPE.sm).text_color(t.muted).child(String(p.subtitle)))
        );
    }

    case "EntityList": {
      const rows = Array.isArray(p.rows) ? p.rows : [];
      const isSmall = p.size === "small" || compact;
      const padX = isSmall ? 8 : 12;
      const padY = isSmall ? 4 : 7;
      const textSz = isSmall ? COMPACT_TYPE.xs : TYPE.sm;

      const box = div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .rounded(RADIUS.md)
        .border_1()
        .border_color(t.border)
        .bg(t.surface)
        .overflow_hidden();

      if (!isSmall && p.header) {
        box.child(
          div()
            .w_full()
            .flex()
            .flex_row()
            .items_center()
            .justify_between()
            .gap(12)
            .px(padX)
            .py(padY)
            .bg(t.raised)
            .border_b_1()
            .border_color(t.border)
            .child(div().text_size(TYPE.xs).font_semibold().text_color(t.muted).child(String(p.header.left ?? "")))
            .child(div().text_size(TYPE.xs).font_semibold().text_color(t.muted).text_right().child(String(p.header.right ?? "")))
        );
      }

      if (rows.length === 0) {
        box.child(div().px(padX).py(padY).text_size(TYPE.xs).text_color(t.dim).child("No entries"));
      } else {
        rows.forEach((r, idx) => {
          const isNum = r?.rightVariant === "number";
          box.child(
            div()
              .w_full()
              .flex()
              .flex_row()
              .items_center()
              .justify_between()
              .gap(12)
              .px(padX)
              .py(padY)
              .when(idx < rows.length - 1, (el) => el.border_b_1().border_color(t.border))
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .text_size(textSz)
                  .text_color(t.muted)
                  .child(String(r?.left ?? ""))
              )
              .child(
                div()
                  .flex_none()
                  .text_size(textSz)
                  .when(isNum, (el) => el.font_medium())
                  .text_color(t.foreground)
                  .text_right()
                  .child(String(r?.right ?? ""))
              )
          );
        });
      }

      if (!isSmall && p.footer) {
        box.child(
          div()
            .w_full()
            .flex()
            .flex_row()
            .items_center()
            .justify_between()
            .gap(12)
            .px(padX)
            .py(padY)
            .bg(t.raised)
            .border_t_1()
            .border_color(t.border)
            .child(div().text_size(TYPE.sm).font_semibold().text_color(t.foreground).child(String(p.footer.left ?? "")))
            .child(div().text_size(TYPE.sm).font_semibold().text_color(t.foreground).text_right().child(String(p.footer.right ?? "")))
        );
      }

      return box;
    }

    default:
      return null;
  }
}
