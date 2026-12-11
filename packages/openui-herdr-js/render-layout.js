import { Background, PathBuilder, div } from "gpui-kit";
import { Button as BaseButton } from "gpui-base";
import { COMPACT_TYPE, RADIUS, TYPE } from "./ui-tokens.js";
import { applyFlexProps, renderLucideIcon, selectablePlain, selectableText } from "./render-shared.js";

let cachedFadeRectPath = null;
function getFadeRectPath() {
  if (cachedFadeRectPath) return cachedFadeRectPath;
  if (typeof PathBuilder === "undefined") return null;
  cachedFadeRectPath = PathBuilder.fill()
    .move_to("0%", "0%")
    .line_to("100%", "0%")
    .line_to("100%", "100%")
    .line_to("0%", "100%")
    .close()
    .build();
  return cachedFadeRectPath;
}

function edgeFadeOverlay(side, bgHex) {
  if (typeof window === "undefined" || typeof window.paint_path !== "function") return null;
  if (typeof bgHex !== "string" || !/^#[0-9a-fA-F]{6}$/.test(bgHex)) return null;
  const path = getFadeRectPath();
  if (!path) return null;
  const angle = side === "left" ? 90 : 270;
  const grad = Background.linear_gradient(
    angle,
    Background.stop(bgHex + "ff", 0),
    Background.stop(bgHex + "00", 1)
  );
  let el = div().absolute().top(0).bottom(0).w(40);
  el = side === "left" ? el.left(0) : el.right(0);
  return el.child(window.paint_path(path, grad).absolute().inset_0());
}

// Arrow-key movement shared by Tabs and Carousel: left/right step, home/end
// jump; wrap only where React wraps (Radix tabs loop, the carousel doesn't).
function navIndex(key, idx, count, wrap) {
  let next = null;
  if (key === "right") next = idx + 1;
  else if (key === "left") next = idx - 1;
  else if (key === "home") next = 0;
  else if (key === "end") next = count - 1;
  if (next == null) return null;
  if (wrap) return (next + count) % count;
  return Math.max(0, Math.min(count - 1, next));
}

export function renderLayoutNode(node, keyId, activeFormKey, ctx) {
  const { t, canvasBg, popoverBg, interactive, compact, renderNode, getUiState, setUiState, focusable, getFocusHandle, getScrollHandle } =
    ctx;
  const p = node.props ?? {};

  switch (node.typeName) {
    case "Stack": {
      const kids = (Array.isArray(p.children) ? p.children : [])
        .map((c) => renderNode(c, activeFormKey))
        .filter(Boolean);
      return applyFlexProps(
        div().w_full().min_w(0),
        p,
        "column",
        compact ? "xs" : "m"
      ).children(kids);
    }

    case "Card": {
      const kids = (Array.isArray(p.children) ? p.children : [])
        .map((c) => renderNode(c, activeFormKey))
        .filter(Boolean);
      if (compact) {
        return applyFlexProps(div().w_full().min_w(0), p, "column", "xs").children(kids);
      }
      const variant = p.variant ?? "card";
      let box = applyFlexProps(div().w_full().min_w(0).rounded(RADIUS.lg), p, "column", "m");
      if (variant === "clear") {
        box = box.px(12);
      } else if (variant === "sunk") {
        box = box.p(14).bg(canvasBg).border_1().border_color(t.border).shadow_sm();
      } else {
        box = box.p(14).bg(t.surface).border_1().border_color(t.border);
      }
      return box.children(kids);
    }

    case "CardHeader": {
      const sel = interactive && !compact;
      const col = div().flex().flex_col().gap(compact ? 1 : 4).w_full().min_w(0);
      if (p.title) {
        col.child(
          div()
            .text_size(compact ? COMPACT_TYPE.sm : TYPE.lg)
            .font_semibold()
            .text_color(t.foreground)
            .child(selectablePlain(`${keyId}-title`, p.title, sel))
        );
      }
      if (p.subtitle) {
        col.child(
          div()
            .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
            .text_color(t.muted)
            .child(selectablePlain(`${keyId}-sub`, p.subtitle, sel, t.muted))
        );
      }
      return col;
    }

    case "InlineHeader": {
      const sel = interactive && !compact;
      const col = div().flex().flex_col().gap(compact ? 1 : 2).w_full().min_w(0);
      if (p.heading) {
        col.child(
          div()
            .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
            .font_semibold()
            .text_color(t.foreground)
            .child(selectablePlain(`${keyId}-ih`, p.heading, sel))
        );
      }
      if (p.description) {
        col.child(
          div()
            .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
            .text_color(t.muted)
            .child(selectablePlain(`${keyId}-idesc`, p.description, sel, t.muted))
        );
      }
      return col;
    }

    case "Tabs": {
      const items = (Array.isArray(p.items) ? p.items : []).filter((it) => it?.props?.value != null);
      if (items.length === 0) return div();
      const stateKey = `tabs:${node.statementId || keyId}`;
      const activeVal = getUiState(stateKey, String(items[0].props.value));
      const activeItem =
        items.find((it) => String(it.props.value) === activeVal) ?? items[0];

      const activeIdx = items.indexOf(activeItem);
      // Roving focus as in Radix: one handle for the tab list, tracked by the
      // active tab, so arrows move both the selection and the focus.
      const focusId = `${keyId}-tablist`;
      const strip = div()
        .w_full()
        .min_w(0)
        .overflow_x_scroll()
        .flex()
        .flex_row()
        .gap(compact ? 10 : 16)
        .border_b_1()
        .border_color(t.border)
        .children(
          items.map((it, idx) => {
            const val = String(it.props.value);
            const isActive = val === String(activeItem.props.value);
            let tabBtn = div()
              .id(`${keyId}-tab-${idx}`)
              .flex_none()
              .max_w(232)
              .py(compact ? 4 : 8)
              .border_b_2()
              .border_color(isActive ? t.foreground : "#00000000")
              .text_size(compact ? COMPACT_TYPE.sm : TYPE.sm)
              [isActive ? "font_semibold" : "font_medium"]()
              .text_color(isActive ? t.foreground : t.muted)
              .whitespace_nowrap()
              .truncate()
              .child(String(it.props.trigger ?? val));
            if (interactive) {
              tabBtn = tabBtn
                .cursor_pointer()
                .hover((s) => s.text_color(t.foreground))
                .active((s) => s.opacity(0.8))
                .on_click(() => {
                  getFocusHandle(focusId)?.focus();
                  setUiState(stateKey, val);
                });
              if (isActive) {
                tabBtn = focusable(tabBtn, focusId)
                  .focus((s) => s.text_color(t.accent))
                  .on_key_down((e, cx) => {
                    const next = navIndex(e.key, activeIdx, items.length, true);
                    if (next == null) return;
                    cx.stop_propagation();
                    setUiState(stateKey, String(items[next].props.value));
                  });
              } else {
                tabBtn = tabBtn.on_mouse_down("left", (_e, cx) => cx.stop_propagation());
              }
            }
            return tabBtn;
          })
        );

      const bodyKids = (Array.isArray(activeItem.props.content) ? activeItem.props.content : [])
        .map((c) => renderNode(c, activeFormKey))
        .filter(Boolean);

      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(compact ? 4 : 12)
        .child(strip)
        .child(div().w_full().min_w(0).flex().flex_col().gap(compact ? 4 : 10).children(bodyKids));
    }

    case "TabItem": {
      const kids = (Array.isArray(p.content) ? p.content : [])
        .map((c) => renderNode(c, activeFormKey))
        .filter(Boolean);
      return div().w_full().min_w(0).flex().flex_col().gap(6).children(kids);
    }

    case "Accordion": {
      const items = (Array.isArray(p.items) ? p.items : []).filter((it) => it?.props?.value != null);
      if (items.length === 0) return div();
      const stateKey = `acc:${node.statementId || keyId}`;
      const isMultiple = p.type === "multiple";
      const variant = p.variant ?? "clear";
      const defaultOpen = compact ? (isMultiple ? [] : "") : isMultiple ? [String(items[0].props.value)] : String(items[0].props.value);
      const rawOpen = getUiState(stateKey, defaultOpen);
      const openSet = new Set(
        Array.isArray(rawOpen) ? rawOpen.map(String) : rawOpen ? [String(rawOpen)] : []
      );

      let container = div().w_full().min_w(0).flex().flex_col();
      if (!compact && variant === "card") {
        container = container.rounded(RADIUS.lg).bg(t.surface).border_1().border_color(t.border).px(14).pt(12);
      } else if (!compact && variant === "sunk") {
        container = container.rounded(RADIUS.lg).bg(canvasBg).border_1().border_color(t.border).px(14).pt(12);
      }

      return container.children(
        items.map((it, idx) => {
          const val = String(it.props.value);
          const isOpen = openSet.has(val);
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
            .gap(8)
            .py(compact ? 6 : 12)
            .when(idx === 0, (el) => el.pt(0))
            .child(
              div()
                .flex_1()
                .min_w(0)
                .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
                .text_color(t.foreground)
                .child(String(it.props.trigger ?? val))
            )
            .child(
              renderLucideIcon(isOpen ? "chevron-up" : "chevron-down", {
                size: 16,
                color: t.foreground,
              })
            );
          if (interactive) {
            const toggle = () => {
              if (isMultiple) {
                const next = new Set(openSet);
                if (isOpen) next.delete(val);
                else next.add(val);
                setUiState(stateKey, Array.from(next));
              } else {
                setUiState(stateKey, isOpen ? "" : val);
              }
            };
            trigger = focusable(trigger, `${keyId}-acc-${idx}`)
              .cursor_pointer()
              .rounded(RADIUS.sm)
              .hover((s) => s.opacity(0.8))
              .active((s) => s.opacity(0.65))
              .focus((s) => s.bg(t.hover))
              .on_key_down((e, cx) => {
                const k = e.key;
                let next = null;
                if (k === "down") next = (idx + 1) % items.length;
                else if (k === "up") next = (idx - 1 + items.length) % items.length;
                else if (k === "home") next = 0;
                else if (k === "end") next = items.length - 1;
                if (next == null) return;
                cx.stop_propagation();
                getFocusHandle(`${keyId}-acc-${next}`)?.focus();
              })
              // GPUI turns Enter and Space on a focused element into a click.
              .on_click(toggle);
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
                  .pb(compact ? 6 : 14)
                  .flex()
                  .flex_col()
                  .gap(10)
                  .children(bodyKids)
              )
            );
        })
      );
    }

    case "AccordionItem": {
      const sel = interactive && !compact;
      const kids = (Array.isArray(p.content) ? p.content : [])
        .map((c) => renderNode(c, activeFormKey))
        .filter(Boolean);
      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(4)
        .when(Boolean(p.trigger), (el) =>
          el.child(div().text_size(TYPE.md).font_semibold().text_color(t.foreground).child(selectablePlain(`${keyId}-atrig`, p.trigger, sel)))
        )
        .children(kids);
    }

    case "Steps": {
      const sel = interactive && !compact;
      const items = Array.isArray(p.items) ? p.items : [];
      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .children(
          items.map((item, idx) => {
            const ip = item?.props ?? {};
            const isLast = idx === items.length - 1;
            return div()
              .flex()
              .flex_row()
              .gap(compact ? 8 : 12)
              .items_stretch()
              .w_full()
              .min_w(0)
              .child(
                div()
                  .flex()
                  .flex_col()
                  .items_center()
                  .flex_none()
                  .child(
                    div()
                      .w(compact ? 18 : 24)
                      .h(compact ? 18 : 24)
                      .flex_none()
                      .rounded(RADIUS.full)
                      .bg(t.surface)
                      .border_1()
                      .border_color(t.border)
                      .flex()
                      .items_center()
                      .justify_center()
                      .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
                      .font_medium()
                      .text_color(t.muted)
                      .child(String(idx + 1))
                  )
                  .when(!isLast, (el) =>
                    el.child(div().w(1).flex_1().min_h(10).bg(t.border))
                  )
              )
              .child(
                div()
                  .flex()
                  .flex_col()
                  .gap(3)
                  .flex_1()
                  .min_w(0)
                  .pt(2)
                  .when(!isLast, (el) => el.pb(compact ? 6 : 14))
                  .child(
                    div()
                      .text_size(compact ? COMPACT_TYPE.sm : TYPE.sm)
                      .font_medium()
                      .text_color(t.muted)
                      .child(selectablePlain(`${keyId}-st-t-${idx}`, ip.title ?? "", sel, t.muted))
                  )
                  .when(Boolean(ip.details), (el) =>
                    el.child(
                      div()
                        .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                        .text_color(t.foreground)
                        .child(selectableText(`${keyId}-st-d-${idx}`, ip.details, sel))
                    )
                  )
              );
          })
        );
    }

    case "StepsItem": {
      const sel = interactive && !compact;
      return div()
        .flex()
        .flex_col()
        .gap(2)
        .child(div().text_size(TYPE.md).font_semibold().text_color(t.foreground).child(selectablePlain(`${keyId}-sti-t`, p.title ?? "", sel)))
        .child(div().text_size(TYPE.sm).text_color(t.muted).child(selectablePlain(`${keyId}-sti-d`, p.details ?? "", sel, t.muted)));
    }

    case "Separator": {
      const vertical = p.orientation === "vertical";
      return vertical
        ? div().w(1).h_full().min_h(16).bg(t.border)
        : div().w_full().h(1).bg(t.border);
    }

    case "Carousel": {
      const slides = Array.isArray(p.children) ? p.children : [];
      if (slides.length === 0) return div();
      const stateKey = `carousel:${node.statementId || keyId}`;
      const widthKey = `carw:${node.statementId || keyId}`;
      const isSunk = p.variant === "sunk";
      const slideW = compact ? 200 : 280;
      const slideGap = compact ? 6 : 12;
      const slideStride = slideW + slideGap;
      const viewW = Number(getUiState(widthKey, 640)) || 640;
      const totalW = slides.length * slideW + Math.max(0, slides.length - 1) * slideGap;
      const visibleFit = Math.max(1, Math.floor((viewW + slideGap) / slideStride));
      const maxStart = Math.max(0, slides.length - visibleFit);
      const rawIdx = Number(getUiState(stateKey, 0)) || 0;
      const startIdx = Math.min(maxStart, Math.max(0, rawIdx));
      const scrollHandle = getScrollHandle?.(`${keyId}-car-scroll`) ?? null;

      const slideEls = slides.map((rawSlide) => {
        const currentSlide = Array.isArray(rawSlide) ? rawSlide : [rawSlide];
        const slideKids = currentSlide.map((c) => renderNode(c, activeFormKey)).filter(Boolean);
        return div()
          .w(slideW)
          .flex_none()
          .flex()
          .flex_col()
          .gap(compact ? 4 : 10)
          .p(compact ? 6 : 12)
          .rounded(14)
          .bg(isSunk ? canvasBg : t.surface)
          .border_1()
          .border_color(t.border)
          .children(slideKids);
      });

      let track = div()
        .id(`${keyId}-car-track`)
        .w_full()
        .min_w(0)
        .overflow_x_scroll()
        .flex()
        .flex_row()
        .items_stretch()
        .gap(slideGap)
        .on_size_change((sz) => {
          if (sz?.width && Math.abs(sz.width - viewW) > 4) {
            setUiState(widthKey, Math.round(sz.width));
          }
        })
        .children(slideEls);

      if (scrollHandle) {
        track = track.track_scroll(scrollHandle);
      }

      if (compact || slides.length <= 1) return track;

      let canPrev = startIdx > 0;
      let canNext = totalW > viewW + 2 && startIdx < maxStart;
      if (scrollHandle) {
        try {
          const vpW = scrollHandle.viewport_size()?.width ?? 0;
          const contentW = scrollHandle.content_size()?.width ?? 0;
          const offX = scrollHandle.offset()?.x ?? 0;
          if (vpW > 0 && contentW > 0) {
            canPrev = offX > 2 || startIdx > 0;
            canNext = offX + vpW < contentW - 2;
          }
        } catch {}
      }

      const goTo = (nextIdx, dir) => {
        const clamped = Math.min(maxStart, Math.max(0, nextIdx));
        setUiState(stateKey, clamped);
        if (scrollHandle) {
          const revealIdx =
            dir === "next"
              ? Math.min(slides.length - 1, clamped + visibleFit - 1)
              : clamped;
          try {
            scrollHandle.scroll_to_item(revealIdx);
          } catch {}
        }
      };

      const makeArrow = (btnId, iconName, tip, dir, targetIdx) =>
        BaseButton.new(btnId)
          .size(32)
          .flex_none()
          .rounded(RADIUS.full)
          .bg(t.surface)
          .border_1()
          .border_color(t.border)
          .shadow_sm()
          .flex()
          .items_center()
          .justify_center()
          .map((el) => focusable(el, btnId))
          .cursor_pointer()
          .tooltip(tip)
          .hover((st) => st.bg(t.hover).border_color(t.muted))
          .active((st) => st.bg(t.selected))
          .focus((st) => st.border_color(t.accent))
          .on_click(() => goTo(targetIdx, dir))
          .on_key_down((e, cx) => {
            if (e.key === "left" && canPrev) {
              goTo(startIdx - 1, "prev");
              cx.stop_propagation();
            } else if (e.key === "right" && canNext) {
              goTo(startIdx + 1, "next");
              cx.stop_propagation();
            }
          })
          .child(renderLucideIcon(iconName, { size: 16, color: t.foreground }));

      const fadeBg = t.background || canvasBg;
      const leftFade = canPrev ? edgeFadeOverlay("left", fadeBg) : null;
      const rightFade = canNext ? edgeFadeOverlay("right", fadeBg) : null;

      return div()
        .id(`${keyId}-carousel`)
        .relative()
        .w_full()
        .min_w(0)
        .child(track)
        .when(Boolean(leftFade), (el) => el.child(leftFade))
        .when(Boolean(rightFade), (el) => el.child(rightFade))
        .when(interactive && canPrev, (el) =>
          el.child(
            div()
              .absolute()
              .top(0)
              .bottom(0)
              .left(8)
              .flex()
              .items_center()
              .child(makeArrow(`${keyId}-prev`, "chevron-left", "Previous", "prev", startIdx - 1))
          )
        )
        .when(interactive && canNext, (el) =>
          el.child(
            div()
              .absolute()
              .top(0)
              .bottom(0)
              .right(8)
              .flex()
              .items_center()
              .child(makeArrow(`${keyId}-next`, "chevron-right", "Next", "next", startIdx + 1))
          )
        );
    }

    case "Modal": {
      if (p.open === false) return div();
      const stateKey = `modal:${node.statementId || keyId}`;
      const isOpen = getUiState(stateKey, true);
      if (!isOpen) return div();

      const modalW = p.size === "sm" ? 400 : p.size === "lg" ? 720 : 560;
      const closeModal = () => setUiState(stateKey, false);
      const modalFocusId = `${keyId}-modal`;
      const closeBtnId = `${keyId}-close`;

      const buildDialog = () => {
        const { result: kids, focusIds: childFocusIds } = ctx.withFocusCollector
          ? ctx.withFocusCollector(() =>
              (Array.isArray(p.children) ? p.children : [])
                .map((c) => renderNode(c, activeFormKey))
                .filter(Boolean)
            )
          : {
              result: (Array.isArray(p.children) ? p.children : [])
                .map((c) => renderNode(c, activeFormKey))
                .filter(Boolean),
              focusIds: [],
            };

        const trapIds = [closeBtnId, ...childFocusIds];

        let closeBtn = BaseButton.new(closeBtnId)
          .w(28)
          .h(28)
          .flex_none()
          .rounded(RADIUS.md)
          .border_1()
          .border_color("#00000000")
          .flex()
          .items_center()
          .justify_center()
          .text_color(t.muted)
          .child(renderLucideIcon("x", { size: 18, color: t.muted }));
        if (interactive) {
          closeBtn = focusable(closeBtn, closeBtnId)
            .cursor_pointer()
            .tooltip("Close")
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .active((s) => s.opacity(0.75))
            .focus((s) => s.border_color(t.accent))
            .on_click(closeModal);
        }

        const dialog = div()
          .id(modalFocusId)
          .w(modalW)
          .max_w("90%")
          .max_h("85%")
          .min_w(0)
          .flex()
          .flex_col()
          .rounded(12)
          .bg(popoverBg)
          .border_1()
          .border_color(t.border)
          .shadow_lg()
          .overflow_hidden()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => cx.stop_propagation())
          .when(interactive, (el) => {
            const handle = getFocusHandle(modalFocusId);
            let out = handle ? el.track_focus(handle) : el;
            return out.on_key_down((e, cx) => {
              if (e.key === "escape") {
                cx.stop_propagation();
                closeModal();
                return;
              }
              if (e.key === "tab" && trapIds.length > 0) {
                cx.stop_propagation();
                const curIdx = trapIds.findIndex((id) => getFocusHandle(id)?.is_focused());
                const reverse = Boolean(e.modifiers?.shift);
                let nextIdx;
                if (curIdx < 0) nextIdx = reverse ? trapIds.length - 1 : 0;
                else nextIdx = (curIdx + (reverse ? -1 : 1) + trapIds.length) % trapIds.length;
                getFocusHandle(trapIds[nextIdx])?.focus();
              }
            });
          })
          .child(
            div()
              .w_full()
              .flex()
              .flex_row()
              .items_center()
              .justify_between()
              .gap(8)
              .px(16)
              .py(12)
              .border_b_1()
              .border_color(t.border)
              .child(
                div()
                  .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
                  .font_semibold()
                  .text_color(t.foreground)
                  .child(selectablePlain(`${keyId}-mtitle`, p.title ?? "", interactive && !compact))
              )
              .child(closeBtn)
          )
          .child(
            div()
              .w_full()
              .min_w(0)
              .max_h(520)
              .overflow_y_scroll()
              .flex()
              .flex_col()
              .gap(compact ? 4 : 12)
              .p(compact ? 8 : 16)
              .children(kids)
          );

        return dialog;
      };

      const dialog = buildDialog();

      if (interactive && !compact && ctx.pushOverlay) {
        const overlay = div()
          .id(`${keyId}-modal-overlay`)
          .absolute()
          .inset_0()
          .bg("#00000066")
          .flex()
          .items_center()
          .justify_center()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(closeModal)
          .child(dialog);
        ctx.pushOverlay(overlay, modalFocusId);
        return div();
      }

      return dialog;
    }

    default:
      return null;
  }
}
