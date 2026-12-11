import { div } from "gpui-kit";
import { COMPACT_TYPE, RADIUS, TYPE } from "./ui-tokens.js";
import { applyFlexProps, renderLucideIcon, selectablePlain, selectableText } from "./render-shared.js";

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
  const { t, canvasBg, popoverBg, interactive, compact, renderNode, getUiState, setUiState, focusable, getFocusHandle } =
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
      const visibleCount = compact ? 1 : Math.min(slides.length, 2);
      const maxStart = Math.max(0, slides.length - visibleCount);
      const rawIdx = Number(getUiState(stateKey, 0)) || 0;
      const startIdx = Math.min(maxStart, Math.max(0, rawIdx));
      const isSunk = p.variant === "sunk";

      const visibleSlides = slides.slice(startIdx, startIdx + visibleCount).map((rawSlide) => {
        const currentSlide = Array.isArray(rawSlide) ? rawSlide : [rawSlide];
        const slideKids = currentSlide.map((c) => renderNode(c, activeFormKey)).filter(Boolean);
        return div()
          .flex_1()
          .min_w(0)
          .flex()
          .flex_col()
          .gap(compact ? 4 : 10)
          .p(compact ? 6 : 12)
          .rounded(RADIUS.lg)
          .bg(isSunk ? canvasBg : t.surface)
          .border_1()
          .border_color(t.border)
          .children(slideKids);
      });

      const row = div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_row()
        .items_stretch()
        .gap(compact ? 6 : 12)
        .children(visibleSlides);

      if (compact || maxStart === 0) return row;

      const canPrev = startIdx > 0;
      const canNext = startIdx < maxStart;
      // Arrows sit in a row under the slides, never over slide text; both
      // stay put and dim at the ends so repeated clicks land on the same spot.
      const navBtn = (btnId, label, tip, enabled, nextIdx) =>
        div()
          .id(btnId)
          .size(26)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(RADIUS.md)
          .border_1()
          .border_color(t.border)
          .bg(t.surface)
          .text_size(TYPE.md)
          .text_color(enabled ? t.foreground : t.dim)
          .opacity(enabled ? 1 : 0.5)
          .when(interactive && enabled, (btn) =>
            btn
              .cursor_pointer()
              .tooltip(tip)
              .hover((st) => st.bg(t.hover))
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click(() => setUiState(stateKey, nextIdx))
          )
          .child(label);
      const first = startIdx + 1;
      const last = startIdx + visibleCount;
      const nav = div()
        .w_full()
        .flex()
        .flex_row()
        .items_center()
        .justify_end()
        .gap(6)
        .child(
          div()
            .mr(4)
            .text_size(TYPE.xs)
            .text_color(t.dim)
            .child(`${first === last ? first : `${first}–${last}`} of ${slides.length}`)
        )
        .child(navBtn(`${keyId}-prev`, "‹", "Previous", canPrev, startIdx - 1))
        .child(navBtn(`${keyId}-next`, "›", "Next", canNext, startIdx + 1));

      return div()
        .id(`${keyId}-carousel`)
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(8)
        .when(interactive, (el) =>
          focusable(el, `${keyId}-carousel`)
            .rounded(RADIUS.lg)
            .focus((st) => st.border_1().border_color(t.accent))
            .on_key_down((e, cx) => {
              const next = navIndex(e.key, startIdx, maxStart + 1, false);
              if (next == null) return;
              cx.stop_propagation();
              setUiState(stateKey, next);
            })
        )
        .child(row)
        .child(nav);
    }

    case "Modal": {
      if (p.open === false) return div();
      const stateKey = `modal:${node.statementId || keyId}`;
      const isOpen = getUiState(stateKey, true);
      if (!isOpen) {
        if (!interactive) return div();
        return div()
          .id(`${keyId}-reopen`)
          .px(10)
          .py(5)
          .rounded(RADIUS.md)
          .bg(t.raised)
          .border_1()
          .border_color(t.border)
          .text_size(TYPE.xs)
          .text_color(t.accent)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => setUiState(stateKey, true))
          .child(`Open "${String(p.title ?? "Dialog")}"`);
      }

      const maxW = p.size === "sm" ? 400 : p.size === "lg" ? 720 : 560;
      const kids = (Array.isArray(p.children) ? p.children : [])
        .map((c) => renderNode(c, activeFormKey))
        .filter(Boolean);

      let closeBtn = div()
        .id(`${keyId}-close`)
        .w(28)
        .h(28)
        .rounded(RADIUS.md)
        .flex()
        .items_center()
        .justify_center()
        .text_size(TYPE.md)
        .text_color(t.muted)
        .child("×");
      if (interactive) {
        closeBtn = closeBtn
          .cursor_pointer()
          .tooltip("Close")
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .active((s) => s.opacity(0.75))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => setUiState(stateKey, false));
      }

      return div()
        .id(`${keyId}-modal`)
        .w_full()
        .max_w(maxW)
        .min_w(0)
        .when(interactive, (el) =>
          focusable(el, `${keyId}-modal`)
            .focus((s) => s.border_color(t.accent))
            .on_key_down((e, cx) => {
              if (e.key !== "escape") return;
              cx.stop_propagation();
              setUiState(stateKey, false);
            })
        )
        .flex()
        .flex_col()
        .rounded(12)
        .bg(popoverBg)
        .border_1()
        .border_color(t.border)
        .shadow_lg()
        .overflow_hidden()
        .child(
          div()
            .w_full()
            .flex()
            .flex_row()
            .items_center()
            .justify_between()
            .gap(8)
            .px(14)
            .py(10)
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
            .p(compact ? 8 : 14)
            .children(kids)
        );
    }

    default:
      return null;
  }
}
