import { build } from "esbuild";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "mods", "openui-dashboard");
await mkdir(outDir, { recursive: true });

const entrySource = `
import { readFileSync, writeFileSync } from "node:fs";
import { renderMermaidSVG } from "beautiful-mermaid";

function parseColor(c) {
  if (typeof c !== "string") return null;
  const s = c.trim();
  let m = s.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
  if (m) {
    return [
      parseInt(m[1].slice(0, 2), 16),
      parseInt(m[1].slice(2, 4), 16),
      parseInt(m[1].slice(4, 6), 16),
      m[2] ? parseInt(m[2], 16) / 255 : 1,
    ];
  }
  m = s.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])([0-9a-f])?$/i);
  if (m) {
    return [
      parseInt(m[1] + m[1], 16),
      parseInt(m[2] + m[2], 16),
      parseInt(m[3] + m[3], 16),
      m[4] ? parseInt(m[4] + m[4], 16) / 255 : 1,
    ];
  }
  m = s.match(/^rgba?\\(\\s*([\\d.]+)\\s*[,\\s]\\s*([\\d.]+)\\s*[,\\s]\\s*([\\d.]+)(?:\\s*[,/]\\s*([\\d.]+)(%?))?\\s*\\)$/i);
  if (m) {
    let a = m[4] != null ? parseFloat(m[4]) : 1;
    if (m[5] === "%") a /= 100;
    return [+m[1], +m[2], +m[3], Math.max(0, Math.min(1, a))];
  }
  return null;
}

function toHex(r, g, b) {
  return (
    "#" +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
      .join("")
  );
}

function blendOver(c, bgHex) {
  const rgba = parseColor(c);
  if (!rgba) return null;
  if (rgba[3] >= 0.999) return toHex(rgba[0], rgba[1], rgba[2]);
  const bg = parseColor(bgHex) ?? [0, 0, 0, 1];
  const a = rgba[3];
  return toHex(
    rgba[0] * a + bg[0] * (1 - a),
    rgba[1] * a + bg[1] * (1 - a),
    rgba[2] * a + bg[2] * (1 - a)
  );
}

function mix(aHex, bHex, pctA) {
  const a = parseColor(aHex) ?? [0, 0, 0, 1];
  const b = parseColor(bHex) ?? [255, 255, 255, 1];
  const w = pctA / 100;
  return toHex(
    a[0] * w + b[0] * (1 - w),
    a[1] * w + b[1] * (1 - w),
    a[2] * w + b[2] * (1 - w)
  );
}

function buildPalette(raw) {
  const bg = blendOver(raw.bg, "#17191d") ?? "#17191d";
  const fg = blendOver(raw.fg, bg) ?? "#eeeeef";
  const m = (pct) => mix(fg, bg, pct);
  const accent = blendOver(raw.accent, bg);
  const muted = blendOver(raw.muted, bg);
  const border = blendOver(raw.border, bg);
  const line = blendOver(raw.line, bg);
  const surface = blendOver(raw.surface, bg);
  return {
    bg,
    fg,
    _text: fg,
    "_text-sec": muted ?? m(60),
    "_text-muted": muted ?? m(40),
    "_text-faint": m(25),
    _line: line ?? m(50),
    _arrow: accent ?? m(85),
    "_node-fill": surface && surface !== bg ? surface : m(4),
    "_node-stroke": border ?? m(20),
    "_group-fill": bg,
    "_group-hdr": m(6),
    "_inner-stroke": m(12),
    "_key-badge": m(10),
  };
}

function escapeAttr(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function flattenSvg(svg, rawColors, font) {
  const p = buildPalette(rawColors);
  let out = svg.replace(/<style>[\\s\\S]*?<\\/style>/g, "");
  out = out.replace(/var\\(--([a-z0-9_-]+)(?:\\s*,[^)]*)?\\)/gi, (_all, name) => p[name] ?? p.fg);
  const safeFont = escapeAttr(font || "sans-serif");
  if (/<svg[^>]*\\sstyle="/.test(out)) {
    out = out.replace(/(<svg\\b[^>]*?)\\sstyle="[^"]*"/, \`$1 font-family="\${safeFont}"\`);
  } else {
    out = out.replace(/<svg\\b/, \`<svg font-family="\${safeFont}"\`);
  }
  out = out.replace(/(<svg\\b[^>]*>)/, \`$1<rect width="100%" height="100%" fill="\${p.bg}"/>\`);
  return out;
}

function parseSvgSize(svg) {
  const wm = svg.match(/<svg\\b[^>]*\\bwidth="([\\d.]+)"/);
  const hm = svg.match(/<svg\\b[^>]*\\bheight="([\\d.]+)"/);
  if (wm && hm) return { w: Math.round(+wm[1]), h: Math.round(+hm[1]) };
  const vb = svg.match(/\\bviewBox="[\\d.-]+\\s+[\\d.-]+\\s+([\\d.]+)\\s+([\\d.]+)"/);
  if (vb) return { w: Math.round(+vb[1]), h: Math.round(+vb[2]) };
  return { w: 400, h: 300 };
}

try {
  const args = process.argv.slice(2);
  let outPath = null;
  let colorsJson = "{}";
  let font = "Inter, DejaVu Sans, sans-serif";
  let code = null;
  let codeFile = null;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--out") outPath = args[++i];
    else if (a === "--colors") colorsJson = args[++i] ?? "{}";
    else if (a === "--font") font = args[++i] ?? font;
    else if (a === "--code") code = args[++i] ?? "";
    else if (a === "--file") codeFile = args[++i];
  }

  if (!outPath) throw new Error("Missing --out path");
  const src = codeFile ? readFileSync(codeFile, "utf8") : (code ?? "");
  if (!src.trim()) throw new Error("Empty Mermaid diagram");

  const colors = JSON.parse(colorsJson);
  const t0 = performance.now();
  const rawSvg = renderMermaidSVG(src, {
    bg: colors.bg || "#17191d",
    fg: colors.fg || "#eeeeef",
    accent: colors.accent,
    muted: colors.muted,
    surface: colors.surface,
    border: colors.border,
    line: colors.line,
  });
  const flatSvg = flattenSvg(rawSvg, colors, font);
  const renderMs = +(performance.now() - t0).toFixed(1);
  const { w, h } = parseSvgSize(rawSvg);
  writeFileSync(outPath, flatSvg, "utf8");
  process.stdout.write(JSON.stringify({ w, h, renderMs, bytes: flatSvg.length }));
} catch (err) {
  const msg = String(err?.message || err || "Mermaid render failed").split(/\\r?\\n/)[0].trim();
  process.stderr.write(msg + "\\n");
  process.exit(1);
}
`;

const {
  outputFiles: [bundle],
} = await build({
  stdin: {
    contents: entrySource,
    resolveDir: root,
    sourcefile: "mermaid-render-entry.mjs",
  },
  bundle: true,
  format: "cjs",
  platform: "node",
  target: "node18",
  minify: true,
  write: false,
  logLevel: "warning",
});

const outPath = path.join(outDir, "mermaid-render.cjs");
await writeFile(
  outPath,
  `// Generated by scripts/bundle-mermaid.mjs — do not edit by hand.\n${bundle.text}`
);
console.log(`bundled ${outPath} (${bundle.text.length} bytes)`);
