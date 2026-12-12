#!/usr/bin/env python3
"""Draw the checkout header preview PNG from the JSON screenshot.js pipes in."""
import json
import sys

from PIL import Image, ImageDraw, ImageFont

W, H = 720, 340
SCALE = 2  # draw at 2x and downsample for smooth edges
FONT_DIR = "/usr/share/fonts/truetype/dejavu/"

BG = (15, 17, 21)
PANEL = (24, 27, 33)
BORDER = (42, 46, 55)
TEXT = (232, 234, 238)
MUTED = (145, 151, 163)
TONES = {
    "warning": {"fill": (66, 42, 12), "edge": (245, 158, 11), "ink": (253, 205, 120)},
    "ok": {"fill": (14, 52, 36), "edge": (34, 197, 94), "ink": (134, 239, 172)},
}


def font(size, bold=False):
    name = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
    return ImageFont.truetype(FONT_DIR + name, size * SCALE)


def s(*vals):
    return [v * SCALE for v in vals]


def main():
    out = sys.argv[1]
    data = json.load(sys.stdin)
    banner = data["banner"]
    tone = TONES[banner["tone"]]
    budget = data["budgetMs"]

    img = Image.new("RGB", (W * SCALE, H * SCALE), BG)
    d = ImageDraw.Draw(img)

    # App chrome
    d.rectangle(s(0, 0, W, 44), fill=PANEL)
    d.line(s(0, 44, W, 44), fill=BORDER, width=SCALE)
    d.ellipse(s(18, 15, 32, 29), fill=(99, 102, 241))
    d.text(s(42, 13), "Acme Shop", font=font(15, True), fill=TEXT)
    d.text(s(146, 15), "Checkout", font=font(13), fill=MUTED)
    d.rounded_rectangle(s(W - 112, 11, W - 18, 33), radius=11 * SCALE, outline=BORDER, width=SCALE)
    d.text(s(W - 98, 15), "usr_42 · admin", font=font(11), fill=MUTED)

    # Status banner
    d.rounded_rectangle(s(18, 60, W - 18, 112), radius=8 * SCALE, fill=tone["fill"], outline=tone["edge"], width=SCALE)
    d.ellipse(s(34, 78, 50, 94), fill=tone["edge"])
    d.text(s(62, 68), banner["title"], font=font(17, True), fill=tone["ink"])
    d.text(s(62, 91), banner["detail"], font=font(13), fill=TEXT)
    label = "Degraded" if banner["tone"] == "warning" else "Healthy"
    lw = d.textlength(label, font=font(12, True)) / SCALE
    d.rounded_rectangle(s(W - 40 - lw, 75, W - 30, 97), radius=11 * SCALE, fill=tone["edge"])
    d.text(s(W - 35 - lw, 79), label, font=font(12, True), fill=BG)

    # Route latency bars (p95), scaled to a fixed 450 ms axis so before/after compare
    d.text(s(18, 128), f"Route latency · p95 · {data['backend']} session store", font=font(12, True), fill=MUTED)
    axis_ms = 450
    x0, x1 = 120, W - 90
    for i, r in enumerate(data["routes"]):
        y = 152 + i * 30
        p95 = r["p95"]
        color = (239, 68, 68) if p95 > budget * 2 else (245, 158, 11) if p95 > budget else (34, 197, 94)
        if r["route"] == "/health":
            color = (56, 189, 248)
        d.text(s(18, y), r["route"], font=font(13), fill=TEXT)
        d.rounded_rectangle(s(x0, y + 2, x1, y + 16), radius=7 * SCALE, fill=PANEL)
        bar = x0 + max(10, (x1 - x0) * min(p95, axis_ms) / axis_ms)
        d.rounded_rectangle(s(x0, y + 2, bar, y + 16), radius=7 * SCALE, fill=color)
        d.text(s(x1 + 12, y), f"{p95} ms", font=font(13, True), fill=TEXT)
    bx = x0 + (x1 - x0) * budget / axis_ms
    d.line(s(bx, 148, bx, 268), fill=(148, 163, 184), width=SCALE)
    d.text(s(bx + 4, 270), f"{budget} ms budget", font=font(10), fill=MUTED)

    # Order summary strip
    d.rounded_rectangle(s(18, 290, W - 18, 328), radius=8 * SCALE, fill=PANEL, outline=BORDER, width=SCALE)
    d.text(s(32, 300), "Order total  $128.40", font=font(14, True), fill=TEXT)
    slow = banner["tone"] == "warning"
    btn_fill = (55, 60, 72) if slow else (99, 102, 241)
    d.rounded_rectangle(s(W - 190, 296, W - 28, 322), radius=6 * SCALE, fill=btn_fill)
    btn = "Verifying session…" if slow else "Place order"
    bw = d.textlength(btn, font=font(12, True)) / SCALE
    d.text(s(W - 109 - bw / 2, 301), btn, font=font(12, True), fill=MUTED if slow else (255, 255, 255))

    img.resize((W, H), Image.LANCZOS).save(out, optimize=True)


if __name__ == "__main__":
    main()
