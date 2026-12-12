#!/usr/bin/env python3
"""Persistent X11 input helper for the demo video recorder.

Maintains one Xlib connection across the entire take so pointer hover state
never resets, resizes the Herdr window to fill the virtual display, and
publishes cursor + click state to a JSON file read by cairooverlay.

Protocol (JSON lines on stdin -> JSON line "ok" on stdout):
  {"op": "resize", "width": 1600, "height": 900}
  {"op": "move", "x": 120, "y": 240, "duration": 0.45}
  {"op": "click", "x": 120, "y": 240, "button": 1, "duration": 0.4}
  {"op": "type", "text": "keep the old store read-only", "char_delay": 0.045}
  {"op": "key", "keysym": "Return", "mods": []}
  {"op": "scroll", "x": 900, "y": 400, "clicks": 3, "direction": "down", "interval": 0.05}
  {"op": "hide_cursor"}
  {"op": "quit"}
"""

import json
import math
import os
from pathlib import Path
import sys
import time

from Xlib import X, XK, display
from Xlib.ext import xtest


class InputController:
    def __init__(self, pointer_file: str) -> None:
        self.d = display.Display()
        self.root = self.d.screen().root
        self.win = self._find_herdr()
        if self.win is None:
            raise SystemExit("no Herdr window on this display")
        self.pointer_file = Path(pointer_file) if pointer_file else None
        self.x = 800.0
        self.y = 450.0
        self.visible = True
        self.clicking = False
        self.click_x = 0.0
        self.click_y = 0.0
        self.click_time = 0.0
        self._refresh_origin()
        self._warp(self.x, self.y)

    def _find_herdr(self):
        def walk(w):
            if w.get_wm_name() == "Herdr":
                return w
            for c in w.query_tree().children:
                r = walk(c)
                if r is not None:
                    return r
            return None

        return walk(self.root)

    def _refresh_origin(self) -> None:
        pos = self.win.translate_coords(self.root, 0, 0)
        self.ox = -pos.x
        self.oy = -pos.y

    def _publish(self) -> None:
        if not self.pointer_file:
            return
        payload = {
            "x": round(self.x, 1),
            "y": round(self.y, 1),
            "visible": self.visible,
            "clicking": self.clicking,
            "click_x": round(self.click_x, 1),
            "click_y": round(self.click_y, 1),
            "click_time": self.click_time,
        }
        tmp = self.pointer_file.with_suffix(".tmp")
        tmp.write_text(json.dumps(payload), encoding="utf-8")
        tmp.replace(self.pointer_file)

    def _warp(self, x: float, y: float) -> None:
        self.x = float(x)
        self.y = float(y)
        xtest.fake_input(
            self.d, X.MotionNotify, x=int(self.ox + self.x), y=int(self.oy + self.y)
        )
        self.d.sync()
        self._publish()

    def resize(self, width: int, height: int) -> None:
        self.win.configure(x=0, y=0, width=int(width), height=int(height))
        self.d.sync()
        time.sleep(0.25)
        self._refresh_origin()
        self._warp(self.x, self.y)

    def move(self, tx: float, ty: float, duration: float = 0.42) -> None:
        self.visible = True
        x0, y0 = self.x, self.y
        steps = max(8, int(duration * 60))
        for i in range(1, steps + 1):
            t = i / steps
            # Smooth cubic ease-in-out
            e = 3 * t * t - 2 * t * t * t
            self._warp(x0 + (tx - x0) * e, y0 + (ty - y0) * e)
            time.sleep(duration / steps)

    def click(self, tx: float, ty: float, button: int = 1, duration: float = 0.38) -> None:
        if math.hypot(tx - self.x, ty - self.y) > 2:
            self.move(tx, ty, duration=duration)
            time.sleep(0.08)
        else:
            self.visible = True
            self._warp(tx, ty)
        self.clicking = True
        self.click_x = self.x
        self.click_y = self.y
        self.click_time = time.monotonic()
        self._publish()
        xtest.fake_input(self.d, X.ButtonPress, int(button))
        self.d.sync()
        time.sleep(0.08)
        xtest.fake_input(self.d, X.ButtonRelease, int(button))
        self.d.sync()
        self.clicking = False
        self._publish()
        time.sleep(0.08)

    def scroll(self, tx: float, ty: float, clicks: int = 3, direction: str = "down", interval: float = 0.05) -> None:
        if math.hypot(tx - self.x, ty - self.y) > 2:
            self.move(tx, ty, duration=0.25)
        btn = 5 if direction == "down" else 4
        for _ in range(int(clicks)):
            xtest.fake_input(self.d, X.ButtonPress, btn)
            xtest.fake_input(self.d, X.ButtonRelease, btn)
            self.d.sync()
            time.sleep(interval)

    def key(self, keysym: str, mods=()) -> None:
        sym = XK.string_to_keysym(keysym)
        code = self.d.keysym_to_keycode(sym)
        if not code:
            raise ValueError(f"unknown keysym: {keysym}")
        held = []
        for m in mods:
            mc = self.d.keysym_to_keycode(XK.string_to_keysym(m))
            if not mc:
                raise ValueError(f"unknown modifier keysym: {m}")
            held.append(mc)
        for m in held:
            xtest.fake_input(self.d, X.KeyPress, m)
        xtest.fake_input(self.d, X.KeyPress, code)
        xtest.fake_input(self.d, X.KeyRelease, code)
        for m in reversed(held):
            xtest.fake_input(self.d, X.KeyRelease, m)
        self.d.sync()
        time.sleep(0.025)

    def type_text(self, text: str, char_delay: float = 0.042) -> None:
        special = {
            " ": "space",
            ".": "period",
            ",": "comma",
            "/": "slash",
            ":": "colon",
            ";": "semicolon",
            "-": "minus",
            "_": "underscore",
            "'": "apostrophe",
            '"': "quotedbl",
            "(": "parenleft",
            ")": "parenright",
            "!": "exclam",
            "?": "question",
            "\n": "Return",
        }
        for ch in text:
            name = special.get(ch, ch)
            keysym = XK.string_to_keysym(name)
            keycodes = self.d.keysym_to_keycodes(keysym)
            shifted = bool(keycodes and any(i % 2 for _, i in keycodes))
            self.key(name, ["Shift_L"] if (shifted or ch.isupper()) else [])
            time.sleep(char_delay)

    def hide_cursor(self) -> None:
        self.visible = False
        self._publish()


def main() -> None:
    pointer_file = os.environ.get("DEMO_POINTER_FILE", "")
    ctrl = InputController(pointer_file)
    print(json.dumps({"ok": True, "ready": True}), flush=True)

    for raw in sys.stdin:
        raw = raw.strip()
        if not raw:
            continue
        req = json.loads(raw)
        op = req["op"]
        if op == "quit":
            print(json.dumps({"ok": True}), flush=True)
            break
        elif op == "resize":
            ctrl.resize(req["width"], req["height"])
        elif op == "move":
            ctrl.move(req["x"], req["y"], req.get("duration", 0.42))
        elif op == "click":
            ctrl.click(
                req["x"],
                req["y"],
                req.get("button", 1),
                req.get("duration", 0.38),
            )
        elif op == "scroll":
            ctrl.scroll(
                req["x"],
                req["y"],
                req.get("clicks", 3),
                req.get("direction", "down"),
                req.get("interval", 0.05),
            )
        elif op == "type":
            ctrl.type_text(req["text"], req.get("char_delay", 0.042))
        elif op == "key":
            ctrl.key(req["keysym"], req.get("mods", []))
        elif op == "hide_cursor":
            ctrl.hide_cursor()
        else:
            raise ValueError(f"unknown op: {op}")
        print(json.dumps({"ok": True}), flush=True)


if __name__ == "__main__":
    main()
