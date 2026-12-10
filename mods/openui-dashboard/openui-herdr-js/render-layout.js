import { div } from "gpui-kit";
import { COMPACT_TYPE, RADIUS, TYPE } from "./ui-tokens.js";
import { applyFlexProps } from "./render-shared.js";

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
        box = box.p(6);
      } else if (variant === "sunk") {
        box = box.p(12).bg(canvasBg).border_1().border_color(t.border);
      } else {
        box = box.p(14).bg(t.surface).border_1().border_color(t.border);
      }
      return box.children(kids);
    }

    case "CardHeader": {
      const col = div().flex().flex_col().gap(compact ? 1 : 2).w_full().min_w(0);
      if (p.title) {
        col.child(
          div()
            .text_size(compact ? COMPACT_TYPE.sm : TYPE.lg)
            .font_semibold()
            .text_color(t.foreground)
            .child(String(p.title))
        );
      }
      if (p.subtitle) {
        col.child(
          div()
            .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
            .text_color(t.muted)
            .child(String(p.subtitle))
        );
      }
      return col;
    }

    case "InlineHeader": {
      const col = div().flex().flex_col().gap(compact ? 1 : 2).w_full().min_w(0);
      if (p.heading) {
        col.child(
          div()
            .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
            .font_semibold()
            .text_color(t.foreground)
            .child(String(p.heading))
        );
      }
      if (p.description) {
        col.child(
          div()
            .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
            .text_color(t.muted)
            .child(String(p.description))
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
        .flex()
        .flex_row()
        .flex_wrap()
        .gap(4)
        .border_b_1()
        .border_color(t.border)
        .pb(6)
        .children(
          items.map((it, idx) => {
            const val = String(it.props.value);
            const isActive = val === String(activeItem.props.value);
            let tabBtn = div()
              .id(`${keyId}-tab-${idx}`)
              .px(10)
              .py(4)
              .rounded(RADIUS.md)
              .bg(isActive ? t.selected : t.surface)
              .text_size(compact ? COMPACT_TYPE.sm : TYPE.sm)
              .font_medium()
              .text_color(isActive ? t.foreground : t.muted)
              .child(String(it.props.trigger ?? val));
            if (interactive) {
              tabBtn = tabBtn
                .cursor_pointer()
                .hover((s) => s.bg(isActive ? t.selected : t.hover).text_color(t.foreground))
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
      const stateKey = `acc:${node.statementId || keyId}`;
      const openVal = getUiState(stateKey, "");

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
              .px(10)
              .py(7)
              .bg(isOpen ? t.raised : t.surface)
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
                  .child(isOpen ? "▾" : "▸")
              );
            if (interactive) {
              trigger = trigger
                .cursor_pointer()
                .hover((s) => s.bg(t.hover))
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
                    .p(10)
                    .flex()
                    .flex_col()
                    .gap(6)
                    .bg(canvasBg)
                    .children(bodyKids)
                )
              );
          })
        );
    }

    case "AccordionItem": {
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
          el.child(div().text_size(TYPE.md).font_semibold().text_color(t.foreground).child(String(p.trigger)))
        )
        .children(kids);
    }

    case "Steps": {
      const items = Array.isArray(p.items) ? p.items : [];
      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(compact ? 4 : 10)
        .children(
          items.map((item, idx) => {
            const ip = item?.props ?? {};
            return div()
              .flex()
              .flex_row()
              .gap(8)
              .items_start()
              .w_full()
              .min_w(0)
              .child(
                div()
                  .w(compact ? 16 : 22)
                  .h(compact ? 16 : 22)
                  .flex_none()
                  .rounded(RADIUS.full)
                  .bg(t.raised)
                  .border_1()
                  .border_color(t.border)
                  .flex()
                  .items_center()
                  .justify_center()
                  .text_size(compact ? COMPACT_TYPE.xs : TYPE.xs)
                  .font_semibold()
                  .text_color(t.foreground)
                  .child(String(idx + 1))
              )
              .child(
                div()
                  .flex()
                  .flex_col()
                  .gap(2)
                  .flex_1()
                  .min_w(0)
                  .child(
                    div()
                      .text_size(compact ? COMPACT_TYPE.sm : TYPE.md)
                      .font_semibold()
                      .text_color(t.foreground)
                      .child(String(ip.title ?? ""))
                  )
                  .child(
                    div()
                      .text_size(compact ? COMPACT_TYPE.xs : TYPE.sm)
                      .text_color(t.muted)
                      .child(String(ip.details ?? ""))
                  )
              );
          })
        );
    }

    case "StepsItem": {
      return div()
        .flex()
        .flex_col()
        .gap(2)
        .child(div().text_size(TYPE.md).font_semibold().text_color(t.foreground).child(String(p.title ?? "")))
        .child(div().text_size(TYPE.sm).text_color(t.muted).child(String(p.details ?? "")));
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
      const rawIdx = Number(getUiState(stateKey, 0)) || 0;
      const idx = ((rawIdx % slides.length) + slides.length) % slides.length;
      const currentSlide = Array.isArray(slides[idx]) ? slides[idx] : [slides[idx]];
      const slideKids = currentSlide.map((c) => renderNode(c, activeFormKey)).filter(Boolean);
      const isSunk = p.variant === "sunk";

      const slideBox = div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(compact ? 4 : 8)
        .p(compact ? 6 : 12)
        .rounded(RADIUS.lg)
        .bg(isSunk ? canvasBg : t.surface)
        .border_1()
        .border_color(t.border)
        .children(slideKids);

      if (compact || slides.length <= 1) return slideBox;

      const makeNavBtn = (btnId, label, delta) => {
        let btn = div()
          .id(btnId)
          .w(24)
          .h(24)
          .rounded(RADIUS.full)
          .bg(t.raised)
          .border_1()
          .border_color(t.border)
          .flex()
          .items_center()
          .justify_center()
          .text_size(TYPE.sm)
          .text_color(t.foreground)
          .child(label);
        if (interactive) {
          btn = btn
            .cursor_pointer()
            .hover((s) => s.bg(t.hover).border_color(t.accent))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click(() => setUiState(stateKey, (idx + delta + slides.length) % slides.length));
        }
        return btn;
      };

      const dots = div()
        .flex()
        .flex_row()
        .items_center()
        .gap(5)
        .children(
          slides.map((_, di) => {
            const active = di === idx;
            let dot = div()
              .id(`${keyId}-dot-${di}`)
              .w(active ? 14 : 6)
              .h(6)
              .rounded(RADIUS.full)
              .bg(active ? t.accent : t.border);
            if (interactive) {
              dot = dot
                .cursor_pointer()
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click(() => setUiState(stateKey, di));
            }
            return dot;
          })
        );

      const controls = div()
        .w_full()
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
            .child(makeNavBtn(`${keyId}-prev`, "‹", -1))
            .child(makeNavBtn(`${keyId}-next`, "›", 1))
        )
        .child(dots)
        .child(
          div()
            .text_size(TYPE.xs)
            .text_color(t.muted)
            .child(`${idx + 1} / ${slides.length}`)
        );

      return div()
        .w_full()
        .min_w(0)
        .flex()
        .flex_col()
        .gap(6)
        .child(slideBox)
        .child(controls);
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

      const maxW = p.size === "sm" ? 380 : p.size === "lg" ? 680 : 520;
      const kids = (Array.isArray(p.children) ? p.children : [])
        .map((c) => renderNode(c, activeFormKey))
        .filter(Boolean);

      let closeBtn = div()
        .id(`${keyId}-close`)
        .w(24)
        .h(24)
        .rounded(RADIUS.sm)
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
        .border_color(t.accent)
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
            .bg(t.raised)
            .border_b_1()
            .border_color(t.border)
            .child(
              div()
                .text_size(compact ? COMPACT_TYPE.sm : TYPE.lg)
                .font_semibold()
                .text_color(t.foreground)
                .child(String(p.title ?? ""))
            )
            .child(closeBtn)
        )
        .child(
          div()
            .w_full()
            .min_w(0)
            .flex()
            .flex_col()
            .gap(compact ? 4 : 10)
            .p(compact ? 8 : 14)
            .children(kids)
        );
    }

    default:
      return null;
  }
}
