import { div } from "gpui-kit";
import { COMPACT_TYPE, RADIUS, TYPE } from "./ui-tokens.js";
import { applyFlexProps, selectablePlain } from "./render-shared.js";

export function renderLayoutNode(node, keyId, activeFormKey, ctx) {
  const { t, canvasBg, popoverBg, interactive, compact, renderNode, getUiState, setUiState } = ctx;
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
        box = box.p(14).bg(canvasBg).border_1().border_color(t.border);
      } else {
        box = box.p(14).bg(t.surface).border_1().border_color(t.border);
      }
      return box.children(kids);
    }

    case "CardHeader": {
      const sel = interactive && !compact;
      const col = div().flex().flex_col().gap(compact ? 1 : 2).w_full().min_w(0);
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

      const strip = div()
        .w_full()
        .flex()
        .flex_row()
        .flex_wrap()
        .gap(compact ? 10 : 16)
        .border_b_1()
        .border_color(t.border)
        .children(
          items.map((it, idx) => {
            const val = String(it.props.value);
            const isActive = val === String(activeItem.props.value);
            let tabBtn = div()
              .id(`${keyId}-tab-${idx}`)
              .py(compact ? 4 : 7)
              .border_b_2()
              .border_color(isActive ? t.foreground : "#00000000")
              .text_size(compact ? COMPACT_TYPE.sm : TYPE.sm)
              [isActive ? "font_semibold" : "font_medium"]()
              .text_color(isActive ? t.foreground : t.muted)
              .child(String(it.props.trigger ?? val));
            if (interactive) {
              tabBtn = tabBtn
                .cursor_pointer()
                .hover((s) => s.text_color(t.foreground))
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click(() => setUiState(stateKey, val));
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
        .gap(compact ? 4 : 10)
        .child(strip)
        .child(div().w_full().min_w(0).flex().flex_col().gap(compact ? 4 : 8).children(bodyKids));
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
      const defaultOpen = compact ? "" : String(items[0].props.value);
      const openVal = getUiState(stateKey, defaultOpen);

      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .children(
          items.map((it, idx) => {
            const val = String(it.props.value);
            const isOpen = openVal === val;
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
              .py(compact ? 6 : 10)
              .when(idx === 0, (el) => el.pt(0))
              .child(
                div()
                  .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
                  .font_medium()
                  .text_color(t.foreground)
                  .child(String(it.props.trigger ?? val))
              )
              .child(
                div()
                  .text_size(TYPE.xs)
                  .text_color(t.muted)
                  .child(isOpen ? "▴" : "▾")
              );
            if (interactive) {
              trigger = trigger
                .cursor_pointer()
                .hover((s) => s.opacity(0.85))
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click(() => setUiState(stateKey, isOpen ? "" : val));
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
                    .pb(compact ? 6 : 12)
                    .flex()
                    .flex_col()
                    .gap(8)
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
                      .bg(t.raised)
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
                  .gap(2)
                  .flex_1()
                  .min_w(0)
                  .pt(2)
                  .when(!isLast, (el) => el.pb(compact ? 6 : 14))
                  .child(
                    div()
                      .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
                      .font_semibold()
                      .text_color(t.foreground)
                      .child(selectablePlain(`${keyId}-st-t-${idx}`, ip.title ?? "", sel))
                  )
                  .when(Boolean(ip.details), (el) =>
                    el.child(
                      div()
                        .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                        .text_color(t.muted)
                        .child(selectablePlain(`${keyId}-st-d-${idx}`, ip.details, sel, t.muted))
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
        ? div().w(1).h_full().bg(t.border)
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

      const makeNavBtn = (btnId, label, nextIdx, disabled) => {
        let btn = div()
          .id(btnId)
          .w(28)
          .h(28)
          .flex_none()
          .rounded(RADIUS.md)
          .bg(t.surface)
          .border_1()
          .border_color(t.border)
          .shadow_sm()
          .flex()
          .items_center()
          .justify_center()
          .text_size(TYPE.md)
          .text_color(t.foreground)
          .child(label);
        if (disabled || !interactive) {
          btn = btn.opacity(0.35);
        } else {
          btn = btn
            .cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click(() => setUiState(stateKey, nextIdx));
        }
        return btn;
      };

      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_row()
        .items_center()
        .gap(8)
        .child(makeNavBtn(`${keyId}-prev`, "‹", Math.max(0, startIdx - 1), startIdx <= 0))
        .child(div().flex_1().min_w(0).child(row))
        .child(makeNavBtn(`${keyId}-next`, "›", Math.min(maxStart, startIdx + 1), startIdx >= maxStart));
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
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => setUiState(stateKey, false));
      }

      return div()
        .w_full()
        .max_w(maxW)
        .min_w(0)
        .flex()
        .flex_col()
        .rounded(RADIUS.lg)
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
            .px(12)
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
            .flex()
            .flex_col()
            .gap(compact ? 4 : 12)
            .p(compact ? 8 : 12)
            .children(kids)
        );
    }

    default:
      return null;
  }
}
