// Floating windows (openOverlay kind "window"): Herdr drags them by any press the mod
// doesn't stop, but never resizes them; they follow their content. So the mod sizes the
// frame and draws a bottom-right grip, remembering the size per window key. Only that
// corner resizes: a mod can't move a window's top left, so top/left edges can't work.
// Mirrors herdr-file-viewer's popout.js.
import { div } from "gpui-kit";
import { setShared, shared, theme } from "herdr";

const CORNER = 18;
const sizeKey = (key) => `openui-dashboard.window-size.${key}`;

/** The size this window was last left at, else `fallback` ({ w, h }). */
export function windowSize(key, fallback, min) {
  const s = shared(sizeKey(key));
  const w = Number(s?.w);
  const h = Number(s?.h);
  return w >= min.w && h >= min.h ? { w, h } : { ...fallback };
}

/**
 * Wraps `content` in a frame of `host.frame` ({ w, h }) with a resize grip. `host` holds
 * `frame`, `resize` (drag state) and `key`; `min` bounds the size.
 */
export function windowFrame(content, host, min) {
  const t = theme();
  const sizeFor = (e) => {
    const d = host.resize;
    return {
      w: Math.max(min.w, Math.round(d.w + e.position.x - d.x)),
      h: Math.max(min.h, Math.round(d.h + e.position.y - d.y)),
    };
  };
  return div()
    .id("window-frame")
    .relative()
    .w(host.frame.w)
    .h(host.frame.h)
    .overflow_hidden()
    .flex()
    .flex_col()
    .child(content.size_full().min_w(0).min_h(0))
    .child(
      div()
        .id("window-resize-grip")
        .absolute()
        .right(0)
        .bottom(0)
        .size(CORNER)
        .cursor_nwse_resize()
        .tooltip("Drag to resize")
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          host.resize = { x: e.position.x, y: e.position.y, w: host.frame.w, h: host.frame.h };
        })
        .child(
          div().absolute().right(4).bottom(4).w(8).h(8).border_r(2).border_b(2).border_color(t.muted)
        )
    )
    .on_window_mouse_move((e, cx) => {
      if (!host.resize) return;
      // Released outside the window: its mouse up never came here, so keep
      // the size reached by the last drag move.
      if (e.pressed_button !== "left") {
        host.resize = null;
        setShared(sizeKey(host.key), host.frame);
        return;
      }
      host.frame = sizeFor(e);
      cx.notify();
    })
    .on_window_mouse_up("left", (e, cx) => {
      if (!host.resize) return;
      host.frame = sizeFor(e);
      host.resize = null;
      setShared(sizeKey(host.key), host.frame);
      cx.notify();
    });
}
