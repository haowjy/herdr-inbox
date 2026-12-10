import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import * as lc from "@openuidev/lang-core";
import { z } from "zod";
import {
  COMPONENT_GROUPS,
  DEFAULT_CORE_COMPONENTS,
  createOpenUIHerdrLibrary,
} from "../packages/openui-herdr-js/library.js";
import { generateProgressivePrompt } from "../packages/openui-progressive-prompt/index.js";

const repoRoot = path.resolve(import.meta.dirname, "..");
const modDirFlagIdx = process.argv.indexOf("--mod-dir");
const modDir =
  modDirFlagIdx !== -1 && process.argv[modDirFlagIdx + 1]
    ? path.resolve(process.argv[modDirFlagIdx + 1])
    : path.join(repoRoot, "mods", "herdr-inbox");
const outDir = path.join(modDir, "openui");
const refDir = path.join(outDir, "reference");
const configPath = path.join(modDir, "config.json");
const outPath = path.join(outDir, "PROMPT.md");

const TOOL_ROWS = {
  git_status:
    "| `git_status` | `{}` | `{ branch, ahead, behind, clean, count, files: [{ path, status }] }` |",
  git_diff_stat:
    "| `git_diff_stat` | `{}` | `{ files: [{ file, added, removed }], count, totalAdded, totalRemoved }` |",
  agents:
    "| `agents` | `{}` | `{ rows: [{ address, name, space, status, age }], count }` |",
};

function defaultConfig() {
  return {
    coreComponents: [...DEFAULT_CORE_COMPONENTS],
    groups: COMPONENT_GROUPS.map(({ name, summary, components }) => ({
      name,
      summary,
      components: [...components],
    })),
    liveTools: Object.keys(TOOL_ROWS),
  };
}

if (process.argv.includes("--reset-config")) {
  const fresh = defaultConfig();
  await writeFile(configPath, `${JSON.stringify(fresh, null, 2)}\n`);
  console.log(`reset ${configPath} to defaults (${fresh.coreComponents.length} core, ${fresh.groups.length} groups, ${fresh.liveTools.length} liveTools)`);
}

let config;
try {
  config = JSON.parse(await readFile(configPath, "utf8"));
} catch {
  config = defaultConfig();
}

const ui = { ...lc, z };
const { components, componentGroups, coreComponents } =
  createOpenUIHerdrLibrary(ui, config);

const enabledTools = Array.isArray(config.liveTools)
  ? config.liveTools.filter((t) => Boolean(TOOL_ROWS[t]))
  : Object.keys(TOOL_ROWS);

const extraReferences =
  enabledTools.length > 0
    ? [
        {
          file: "live-tools.md",
          title: "Live Query Tools",
          summary: `Auto-refreshing read-only Query tools (${enabledTools.join(", ")})`,
          markdown: [
            "# OpenUI Lang Reference — Live Query Tools",
            "",
            "Interval is in seconds (clamped `>= 5s`; paused when hidden; off when ended).",
            "",
            "| Tool | Args | Returns |",
            "|---|---|---|",
            ...enabledTools.map((t) => TOOL_ROWS[t]),
            "",
            "```",
            `diff = Query("git_diff_stat", {}, { files: [] }, 5)`,
            `tbl = Table([Col("File", diff.files.file), Col("+", diff.files.added, "number"), Col("-", diff.files.removed, "number")])`,
            "```",
            "",
          ].join("\n"),
        },
      ]
    : [];

const result = generateProgressivePrompt(ui, components, {
  root: "Stack",
  coreComponents,
  groups: componentGroups,
  referenceDir: "reference",
  extraReferences,
  promptOptions: {
    editMode: true,
    preamble:
      "Write OpenUI Lang statements in `.oui` patch files to build and update interactive dashboards.",
  },
});

const promptDoc = result.core.markdown;

if (process.argv.includes("--json")) {
  console.log(
    JSON.stringify(
      { prompt: promptDoc, references: result.references, stats: result.stats },
      null,
      2
    )
  );
} else if (process.argv.includes("--stdout")) {
  process.stdout.write(promptDoc);
} else {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(refDir, { recursive: true });
  for (const ref of result.references) {
    await writeFile(path.join(refDir, ref.file), ref.markdown);
  }
  await writeFile(outPath, promptDoc);
  console.log(
    `generated ${outPath} (${promptDoc.length} bytes) + ${result.references.length} reference files`
  );
}
