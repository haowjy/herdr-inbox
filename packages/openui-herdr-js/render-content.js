import { div, image, svg } from "gpui-kit";
import { TextView } from "gpui-base";
import { COMPACT_TYPE, RADIUS, TYPE } from "./ui-tokens.js";
import {
  extractButtonAction,
  galleryModalOpener,
  getRenderHooks,
  renderLucideIcon,
  urlOpener,
  renderSafeImage,
  renderTag,
  selectablePlain,
  selectableText,
  variantColor,
} from "./render-shared.js";

function renderCodeBlock(lang, code, keyId, ctx) {
  const { t, canvasBg, interactive, compact, getUiState, setUiState } = ctx;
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
                .tooltip(copied ? "Copied to clipboard" : "Copy code")
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .active((s) => s.opacity(0.75))
                .cursor_pointer()
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click((_e, cx) => {
                  cx.write_to_clipboard(code);
                  setUiState(copiedKey, true);
                  cx.timer.after(1500, () => setUiState(copiedKey, false));
                })
                .child(copied ? "✓ Copied" : "Copy")
            )
        )
      )
      .child(
        div()
          .w_full()
          .min_w(0)
          .overflow_x_scroll()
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

export function renderContentNode(node, keyId, _activeFormKey, ctx) {
  const { t, canvasBg, page, interactive, compact, getUiState, setUiState, onAction } = ctx;
  const p = node.props ?? {};

  switch (node.typeName) {
    case "TextContent": {
      const size = p.size ?? "default";
      const variant = p.variant ?? "clear";
      const text = String(p.text ?? "").replace(/\\n/g, "\n");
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
        .child(selectableText(`${keyId}-txt`, text, interactive));
      if (size === "small-heavy" || size === "large-heavy") {
        el = el.font_semibold();
      }
      if (!compact && variant === "card") {
        el = el.p(12).rounded(RADIUS.md).bg(t.surface).border_1().border_color(t.border);
      } else if (!compact && variant === "sunk") {
        el = el.p(12).rounded(RADIUS.md).bg(canvasBg).border_1().border_color(t.border);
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
        wrap = wrap.p(14).rounded(RADIUS.lg).bg(t.surface);
      } else if (!compact && variant === "sunk") {
        wrap = wrap.p(14).rounded(RADIUS.lg).bg(canvasBg);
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
              .child(selectablePlain(`${keyId}-ctitle`, p.title, sel, accentColor, { bold: true }))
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
      return renderCodeBlock(lang, code, keyId, ctx);
    }

    case "MermaidDiagram": {
      const code = String(p.code ?? "").replace(/\\n/g, "\n").trim();
      const title = String(p.title ?? "").trim();
      const { resolveMermaid, onImageClick } = getRenderHooks();
      const state = resolveMermaid ? resolveMermaid(code) : null;

      let body;
      if (state?.status === "ready" && state.src) {
        const displayH = compact ? 72 : Math.max(120, Math.min(480, Math.round(state.h || 280)));
        let frame = div()
          .w_full()
          .min_w(0)
          .h(displayH)
          .rounded(RADIUS.lg)
          .bg(t.surface)
          .border_1()
          .border_color(t.border)
          .overflow_hidden()
          .flex()
          .items_center()
          .justify_center();
        if (interactive && onImageClick) {
          const src = state.src;
          const alt = title || "Mermaid diagram";
          frame = frame
            .id(`${keyId}-mmd`)
            .cursor_pointer()
            .tooltip("Click to zoom and pan")
            .hover((s) => s.border_color(t.accent))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => {
              cx.stop_propagation();
              onImageClick(src, alt);
            });
        }
        body = frame.child(image(state.src).w_full().h_full());
      } else if (state?.status === "loading") {
        body = div()
          .w_full()
          .min_w(0)
          .h(compact ? 48 : 120)
          .rounded(RADIUS.lg)
          .bg(t.surface)
          .border_1()
          .border_color(t.border)
          .flex()
          .flex_row()
          .items_center()
          .justify_center()
          .gap(8)
          .child(svg("mods/workspace-chrome/spinner.svg").size(14).text_color(t.muted).spin(900))
          .child(
            div()
              .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
              .text_color(t.muted)
              .child(compact ? "Diagram…" : "Rendering diagram…")
          );
      } else {
        const errMsg = state?.error || "Mermaid renderer unavailable";
        body = div()
          .w_full()
          .min_w(0)
          .flex()
          .flex_col()
          .gap(6)
          .child(
            div()
              .w_full()
              .min_w(0)
              .px(10)
              .py(6)
              .rounded(RADIUS.md)
              .bg(t.blocked + "14")
              .border_1()
              .border_color(t.blocked + "44")
              .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
              .text_color(t.blocked)
              .child(`Mermaid render failed: ${errMsg}`)
          )
          .when(!compact && Boolean(code), (el) =>
            el.child(renderCodeBlock("mermaid", code, `${keyId}-mmd-src`, ctx))
          );
      }

      if (compact || !title) return body;
      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(4)
        .child(
          div()
            .text_size(TYPE.xs)
            .font_medium()
            .text_color(t.muted)
            .child(title)
        )
        .child(body);
    }

    case "Image": {
      return renderSafeImage(
        p.src,
        p.alt,
        { height: compact ? 72 : 320, radius: RADIUS.lg, canvasBg },
        t
      );
    }

    case "ImageBlock": {
      if (compact) {
        return renderSafeImage(
          p.src,
          p.alt,
          { height: 84, radius: RADIUS.lg, canvasBg },
          t
        );
      }
      return div()
        .w_full()
        .h(240)
        .rounded(14)
        .bg(t.raised)
        .p(14)
        .overflow_hidden()
        .flex()
        .items_center()
        .justify_center()
        .child(
          div()
            .w_full()
            .h(208)
            .rounded(RADIUS.lg)
            .border_2()
            .border_color(t.border)
            .overflow_hidden()
            .child(
              renderSafeImage(
                p.src,
                p.alt,
                { height: 204, radius: RADIUS.md, border: false, canvasBg },
                t
              )
            )
        );
    }

    case "ImageGallery": {
      const images = Array.isArray(p.images) ? p.images : [];
      if (images.length === 0) return div();
      const stateKey = `imggal:${node.statementId || keyId}`;
      const showAllKey = `imggal-all:${node.statementId || keyId}`;
      const selectedIdx = getUiState(stateKey, -1);
      const showAll = Boolean(getUiState(showAllKey, false));
      const gap = compact ? 4 : 8;
      const totalH = compact ? 116 : images.length === 1 ? 420 : 376;
      const halfH = Math.floor((totalH - gap) / 2);

      const renderTile = (item, idx, h) => {
        const isSel = selectedIdx === idx;
        const openModal = interactive ? galleryModalOpener(images, idx) : null;
        let tile = div()
          .id(`${keyId}-ig-${idx}`)
          .flex_1()
          .min_w(0)
          .h(h)
          .overflow_hidden()
          .when(isSel, (el) => el.border_2().border_color(t.accent))
          .child(
            renderSafeImage(
              item?.src,
              item?.alt,
              {
                height: h,
                radius: 0,
                border: false,
                canvasBg,
                skipLightbox: Boolean(openModal),
                onClick: () => setUiState(stateKey, idx),
              },
              t
            )
          );
        if (interactive) {
          tile = tile
            .cursor_pointer()
            .hover((s) => s.opacity(0.92))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click(() => {
              setUiState(stateKey, idx);
              openModal?.();
            });
        }
        return tile;
      };

      let collage;
      if (showAll && images.length > 5) {
        collage = div()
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
              .flex_wrap()
              .gap(gap)
              .rounded(RADIUS.md)
              .overflow_hidden()
              .children(
                images.map((item, idx) =>
                  div()
                    .min_w(compact ? 80 : 150)
                    .flex_1()
                    .rounded(RADIUS.sm)
                    .overflow_hidden()
                    .child(renderTile(item, idx, halfH))
                )
              )
          )
          .when(interactive && !compact, (el) =>
            el.child(
              div()
                .flex()
                .justify_end()
                .child(
                  div()
                    .id(`${keyId}-ig-less`)
                    .px(10)
                    .py(4)
                    .rounded(RADIUS.md)
                    .bg(t.raised)
                    .border_1()
                    .border_color(t.border)
                    .text_size(TYPE.xs)
                    .font_medium()
                    .text_color(t.foreground)
                    .cursor_pointer()
                    .hover((s) => s.bg(t.hover))
                    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                    .on_click(() => setUiState(showAllKey, false))
                    .child("Show Less")
                )
            )
          );
      } else {
        const count = images.length;
        let gridBody;
        if (count === 1) {
          gridBody = renderTile(images[0], 0, totalH);
        } else if (count === 2) {
          gridBody = div()
            .w_full()
            .flex()
            .flex_row()
            .gap(gap)
            .child(renderTile(images[0], 0, totalH))
            .child(renderTile(images[1], 1, totalH));
        } else if (count === 3) {
          gridBody = div()
            .w_full()
            .flex()
            .flex_row()
            .gap(gap)
            .child(renderTile(images[0], 0, totalH))
            .child(
              div()
                .flex_1()
                .min_w(0)
                .flex()
                .flex_col()
                .gap(gap)
                .child(renderTile(images[1], 1, halfH))
                .child(renderTile(images[2], 2, halfH))
            );
        } else if (count === 4) {
          gridBody = div()
            .w_full()
            .flex()
            .flex_row()
            .gap(gap)
            .child(renderTile(images[0], 0, totalH))
            .child(
              div()
                .flex_1()
                .min_w(0)
                .flex()
                .flex_col()
                .gap(gap)
                .child(renderTile(images[1], 1, halfH))
                .child(
                  div()
                    .w_full()
                    .flex()
                    .flex_row()
                    .gap(gap)
                    .child(renderTile(images[2], 2, halfH))
                    .child(renderTile(images[3], 3, halfH))
                )
            );
        } else {
          // 5+ images: 2fr hero left + 1fr middle (2 stacked) + 1fr right (2 stacked)
          gridBody = div()
            .w_full()
            .flex()
            .flex_row()
            .gap(gap)
            .child(div().flex_1().min_w(0).child(renderTile(images[0], 0, totalH)))
            .child(
              div()
                .flex_1()
                .min_w(0)
                .flex()
                .flex_row()
                .gap(gap)
                .child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .flex()
                    .flex_col()
                    .gap(gap)
                    .child(renderTile(images[1], 1, halfH))
                    .child(renderTile(images[2], 2, halfH))
                )
                .child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .flex()
                    .flex_col()
                    .gap(gap)
                    .child(renderTile(images[3], 3, halfH))
                    .child(renderTile(images[4], 4, halfH))
                )
            );
        }

        const openShowAll = interactive ? galleryModalOpener(images, 0) : null;
        collage = div()
          .relative()
          .w_full()
          .min_w(0)
          .rounded(RADIUS.lg)
          .overflow_hidden()
          .child(gridBody)
          .when(count > 5 && interactive && !compact, (el) =>
            el.child(
              div()
                .id(`${keyId}-ig-all`)
                .absolute()
                .bottom(8)
                .right(8)
                .px(12)
                .py(6)
                .rounded(RADIUS.md)
                .bg(t.accent)
                .text_size(TYPE.xs)
                .font_medium()
                .text_color(t.solid_foreground)
                .shadow_md()
                .cursor_pointer()
                .hover((s) => s.opacity(0.9))
                .active((s) => s.opacity(0.8))
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click(() => {
                  if (openShowAll) openShowAll();
                  else setUiState(showAllKey, true);
                })
                .child("Show All")
            )
          );
      }

      const active = selectedIdx >= 0 ? images[selectedIdx] : null;
      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(8)
        .child(collage)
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
                b.child(div().text_size(TYPE.sm).font_semibold().text_color(t.foreground).child(selectablePlain(`${keyId}-ig-alt`, active.alt, interactive, null, { bold: true })))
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
      return renderLucideIcon(p, { size: compact ? 13 : 16, color: t.foreground });
    }

    case "ListBlock": {
      const items = Array.isArray(p.items) ? p.items : [];
      const isSmall = p.size === "small" || compact;
      const isImage = p.variant === "image";
      const listHasSub = items.some((it) => Boolean(it?.props?.subtitle));
      const boxPx = listHasSub ? (isSmall ? 34 : 40) : (isSmall ? 20 : 24);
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
            const clickableRow = Boolean(interactive && ip.action);
            const leading =
              isImage && ip.image?.src
                ? renderSafeImage(
                    ip.image.src,
                    ip.image.alt,
                    { width: boxPx, height: boxPx, radius: RADIUS.lg, border: false, canvasBg },
                    t
                  )
                : div()
                    .w(boxPx)
                    .h(boxPx)
                    .flex_none()
                    .rounded(listHasSub ? RADIUS.lg : RADIUS.md)
                    .bg(t.raised)
                    .flex()
                    .items_center()
                    .justify_center()
                    .text_size(isSmall ? COMPACT_TYPE.xs : TYPE.sm)
                    .font_medium()
                    .text_color(t.muted)
                    .child(String(idx + 1));

            let row = div()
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
                          .child(selectablePlain(`${keyId}-li-t-${idx}`, ip.title ?? "", interactive && !compact && !clickableRow))
                      )
                      .when(hasSub, (el) =>
                        el.child(
                          div()
                            .text_size(isSmall ? COMPACT_TYPE.xs : TYPE.sm)
                            .text_color(t.muted)
                            .child(selectablePlain(`${keyId}-li-s-${idx}`, ip.subtitle, interactive && !compact && !clickableRow, t.muted))
                        )
                      )
                  )
              );

            if (hasAct) {
              row.child(
                div()
                  .flex()
                  .flex_row()
                  .items_center()
                  .gap(4)
                  .flex_none()
                  .text_size(isSmall ? COMPACT_TYPE.xs : TYPE.sm)
                  .text_color(t.muted)
                  .child(String(ip.actionLabel))
                  .child("›")
              );
            }

            if (clickableRow) {
              const act = extractButtonAction({ props: { label: ip.actionLabel || ip.title, action: ip.action } });
              const openUrl = act.kind === "open_url" ? urlOpener(act.url) : null;
              const itemCtrlKey = page?.analysis?.nodeToControlKey?.get(item) ?? `${keyId}-li-${idx}`;
              const fire = (cx) => {
                if (act.kind === "open_url") openUrl?.(cx);
                else onAction?.(itemCtrlKey, act.label, act.message);
              };
              row = ctx
                .focusable(row, `${keyId}-li-${idx}`)
                .rounded(RADIUS.sm)
                .cursor_pointer()
                .hover((s) => s.bg(t.hover))
                .active((s) => s.opacity(0.85))
                .focus((s) => s.border_2().border_color(t.accent))
                .on_click((_e, cx) => fire(cx))
                .on_key_down((e, cx) => {
                  if (e.key === "enter" || e.key === "space" || e.key === " ") {
                    fire(cx);
                    cx.stop_propagation();
                  }
                });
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
            .child(div().flex_1().min_w(0).text_size(textSz).font_semibold().text_color(t.muted).text_right().child(selectablePlain(`${keyId}-ehr`, p.header.right ?? "", sel, t.muted, { bold: true })))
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
                  .child(selectablePlain(`${keyId}-el-${idx}-r`, r?.right ?? "", sel, null, { bold: true }))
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
            .child(div().flex_1().min_w(0).text_size(TYPE.lg).font_semibold().text_color(t.foreground).text_right().child(selectablePlain(`${keyId}-efr`, p.footer.right ?? "", sel, null, { bold: true })))
        );
      }

      return box;
    }

    default:
      return null;
  }
}
