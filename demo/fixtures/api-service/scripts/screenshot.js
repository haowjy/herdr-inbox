#!/usr/bin/env node
/**
 * Writes a PNG preview of the checkout page header (status banner + route
 * latency) for the code as it stands: runs the benchmark, builds the banner
 * with src/status/banner.js, and draws it with scripts/render-preview.py
 * (Python 3 + Pillow, no browser).
 *
 *   npm run screenshot                    writes ./preview.png
 *   npm run screenshot -- <output.png>    writes any path (parent dirs created)
 */
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { checkoutBanner, CHECKOUT_P95_BUDGET_MS } from "../src/status/banner.js";
import { runBench } from "./bench.js";

const out = resolve(process.argv[2] ?? "preview.png");
mkdirSync(dirname(out), { recursive: true });

const result = await runBench();
const payload = { ...result, banner: checkoutBanner(result), budgetMs: CHECKOUT_P95_BUDGET_MS };
const renderer = fileURLToPath(new URL("./render-preview.py", import.meta.url));
const res = spawnSync("python3", [renderer, out], { input: JSON.stringify(payload), encoding: "utf8" });
if (res.status !== 0) {
  process.stderr.write(res.stderr);
  process.exit(res.status ?? 1);
}
console.log(`Wrote ${out} (${payload.banner.title} · ${payload.banner.detail})`);
