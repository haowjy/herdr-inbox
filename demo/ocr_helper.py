#!/usr/bin/env python3
"""Persistent RapidOCR helper for dynamic UI target location in the demo runner.

Keeps the ONNX OCR model loaded across the whole take so each lookup takes ~0.2s.

Protocol (JSON lines on stdin -> JSON line on stdout):
  {"op": "ocr", "image": "/path/to/frame.png", "region": [x1, y1, x2, y2]}
  {"op": "quit"}
"""

import json
import sys

from PIL import Image
from rapidocr_onnxruntime import RapidOCR


def main() -> None:
    ocr = RapidOCR()
    print(json.dumps({"ok": True, "ready": True}), flush=True)

    for raw in sys.stdin:
        raw = raw.strip()
        if not raw:
            continue
        req = json.loads(raw)
        op = req.get("op")
        if op == "quit":
            print(json.dumps({"ok": True}), flush=True)
            break
        if op != "ocr":
            print(json.dumps({"ok": False, "error": f"unknown op: {op}"}), flush=True)
            continue

        img = Image.open(req["image"]).convert("RGB")
        region = req.get("region")
        ox, oy = 0, 0
        if region:
            x1, y1, x2, y2 = [int(v) for v in region]
            x1 = max(0, min(x1, img.width))
            y1 = max(0, min(y1, img.height))
            x2 = max(x1 + 1, min(x2, img.width))
            y2 = max(y1 + 1, min(y2, img.height))
            img = img.crop((x1, y1, x2, y2))
            ox, oy = x1, y1

        res, _ = ocr(img)
        boxes = []
        for pts, text, score in res or []:
            xs = [p[0] + ox for p in pts]
            ys = [p[1] + oy for p in pts]
            boxes.append(
                {
                    "text": text,
                    "score": round(float(score), 4),
                    "cx": round(sum(xs) / 4.0, 1),
                    "cy": round(sum(ys) / 4.0, 1),
                    "x1": round(min(xs), 1),
                    "y1": round(min(ys), 1),
                    "x2": round(max(xs), 1),
                    "y2": round(max(ys), 1),
                }
            )
        print(json.dumps({"ok": True, "boxes": boxes}), flush=True)


if __name__ == "__main__":
    main()
