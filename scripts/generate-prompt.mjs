import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import * as lc from "@openuidev/lang-core";
import { z } from "zod";
import {
  COMPONENT_GROUPS,
  DEFAULT_CORE_COMPONENTS,
  MINIMAL_CORE_COMPONENTS,
  createOpenUIHerdrLibrary,
} from "../packages/openui-herdr-js/library.js";
import { generateProgressivePrompt } from "../packages/openui-progressive-prompt/index.js";

const repoRoot = path.resolve(import.meta.dirname, "..");
const modDirFlagIdx = process.argv.indexOf("--mod-dir");
const modDir =
  modDirFlagIdx !== -1 && process.argv[modDirFlagIdx + 1]
    ? path.resolve(process.argv[modDirFlagIdx + 1])
    : path.join(repoRoot, "mods", "openui-dashboard");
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

function presetConfig(preset = "dashboard") {
  const allNames = [
    ...new Set([
      ...MINIMAL_CORE_COMPONENTS,
      ...DEFAULT_CORE_COMPONENTS,
      ...COMPONENT_GROUPS.flatMap((g) => g.components),
    ]),
  ];
  const coreByPreset = {
    dashboard: DEFAULT_CORE_COMPONENTS,
    minimal: MINIMAL_CORE_COMPONENTS,
    full: allNames,
  };
  const core = coreByPreset[preset];
  if (!core) {
    throw new Error(`Unknown preset "${preset}". Use: dashboard, minimal, or full.`);
  }
  const coreSet = new Set(core);
  return {
    coreComponents: [...core],
    groups: COMPONENT_GROUPS.map(({ name, summary, components }) => ({
      name,
      summary,
      components: components.filter((n) => !coreSet.has(n)),
    })).filter((g) => g.components.length > 0),
    liveTools: Object.keys(TOOL_ROWS),
  };
}

const presetFlagIdx = process.argv.indexOf("--preset");
const presetName =
  presetFlagIdx !== -1 && process.argv[presetFlagIdx + 1]
    ? process.argv[presetFlagIdx + 1]
    : "dashboard";

if (process.argv.includes("--reset-config") || presetFlagIdx !== -1) {
  const fresh = presetConfig(presetName);
  await writeFile(configPath, `${JSON.stringify(fresh, null, 2)}\n`);
  console.log(
    `wrote ${configPath} (preset=${presetName}: ${fresh.coreComponents.length} core, ${fresh.groups.length} groups, ${fresh.liveTools.length} liveTools)`
  );
}

let config;
try {
  config = JSON.parse(await readFile(configPath, "utf8"));
} catch {
  config = presetConfig("dashboard");
}

const ui = { ...lc, z };
const { components, componentGroups, coreComponents } =
  createOpenUIHerdrLibrary(ui, config);

const liveEntries = Array.isArray(config.liveTools) ? config.liveTools : Object.keys(TOOL_ROWS);
const builtinTools = liveEntries.filter((t) => typeof t === "string" && TOOL_ROWS[t]);
const configCommands = liveEntries.filter((t) => t && typeof t === "object" && typeof t.name === "string");
const agentCommands = config.agentCommands !== false;
const commandRow = (name, run) =>
  `| \`${name}\` | \`{}\` | output of \`${run.join(" ")}\`: JSON when it parses, else \`{ text, lines }\` |`;

const extraReferences =
  builtinTools.length + configCommands.length > 0 || agentCommands
    ? [
        {
          file: "live-tools.md",
          title: "Live Query Tools",
          summary: `Read when the page should auto-refresh live data via Query(...): ${[
            ...builtinTools,
            ...configCommands.map((c) => c.name),
            ...(agentCommands ? ["command (your own command)"] : []),
          ].join(", ")}`,
          markdown: [
            "# OpenUI Lang Reference — Live Query Tools",
            "",
            "Interval is in seconds (clamped `>= 5s`; paused while herdr's window is hidden; off when ended). Every tool runs in your terminal's working directory, on your machine.",
            "",
            "| Tool | Args | Returns |",
            "|---|---|---|",
            ...builtinTools.map((t) => TOOL_ROWS[t]),
            ...configCommands.map((c) => commandRow(c.name, c.run ?? [])),
            ...(agentCommands
              ? [
                  "| `command` | `{ run: [\"program\", \"arg\", ...], timeout?: seconds }` | its stdout: JSON when it parses, else `{ text, lines }`. A failing exit shows as a query error. |",
                ]
              : []),
            "",
            "```",
            `diff = Query("git_diff_stat", {}, { files: [] }, 5)`,
            `tbl = Table([Col("File", diff.files.file), Col("+", diff.files.added, "number"), Col("-", diff.files.removed, "number")])`,
            ...(agentCommands
              ? [`log = Query("command", { run: ["git", "log", "--oneline", "-5"] }, { text: "" }, 30)`, `recent = TextContent(log.text)`]
              : []),
            "```",
            "",
            ...(agentCommands
              ? [
                  "Your command runs while the user has your page open (in a tab, window or split), again every interval, until you end or patch the Query away (without an interval it runs once). The page header names it. Keep it read-only and quick: no installs, writes, network loops or anything that needs input.",
                  "",
                ]
              : []),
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
