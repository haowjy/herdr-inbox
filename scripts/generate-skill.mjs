import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import * as lc from "@openuidev/lang-core";
import { z } from "zod";
import { createInboxLibrary } from "../packages/openui-herdr-js/library.js";
import {
  DEFAULT_COMPONENT_GROUPS,
  DEFAULT_CORE_COMPONENTS,
  generateProgressivePrompt,
} from "../packages/openui-herdr-js/prompt.js";

const repoRoot = path.resolve(import.meta.dirname, "..");
const modDir = path.join(repoRoot, "mods", "herdr-inbox");
const refDir = path.join(modDir, "reference");
const configPath = path.join(modDir, "config.json");
const outPath = path.join(modDir, "SKILL.md");

const ui = { ...lc, z };
const { components: allComponents } = createInboxLibrary(ui);
const config = JSON.parse(await readFile(configPath, "utf8"));

const enabledNames = Array.isArray(config.components) && config.components.length > 0
  ? config.components
  : allComponents.map((c) => c.name);
const enabledSet = new Set(enabledNames);
if (!enabledSet.has("Stack")) enabledSet.add("Stack");

const enabledComponents = allComponents.filter((c) => enabledSet.has(c.name));

const TOOL_ROWS = {
  git_diff_stat:
    "| `git_diff_stat` | `{ ref?: string }` (default `HEAD`) | `{ files: [{ file, added, removed }], totalAdded, totalRemoved }` |",
  git_status:
    "| `git_status` | `{}` | `{ branch, ahead, behind, modified, untracked, staged }` |",
  file_exists:
    "| `file_exists` | `{ path: string }` (relative to space cwd) | `{ exists: boolean }` |",
};

const enabledTools = Array.isArray(config.liveTools)
  ? config.liveTools.filter((t) => Boolean(TOOL_ROWS[t]))
  : Object.keys(TOOL_ROWS);

const groups = DEFAULT_COMPONENT_GROUPS.map((g) =>
  g.file === "layout.md"
    ? {
        ...g,
        file: "layout-and-live.md",
        title: "Layout Containers, Overlays & Live Queries",
        summary:
          enabledTools.length > 0
            ? `${g.summary}, and auto-refreshing read-only Query tools`
            : g.summary,
      }
    : g
);

const result = generateProgressivePrompt(ui, enabledComponents, {
  root: "Stack",
  coreComponents: DEFAULT_CORE_COMPONENTS,
  groups,
  referenceDir: "reference",
  headerPrefix: "herdr-inbox Reference",
});

// Attach herdr-inbox's live Query tools section to layout-and-live.md when enabled
const liveToolsSection =
  enabledTools.length > 0
    ? [
        "## Live read-only `Query` tools",
        "",
        "Interval is in seconds (clamped >= 5s; paused when hidden; off when ended).",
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
      ].join("\n")
    : "";

const references = result.references.map((ref) => {
  if (ref.file !== "layout-and-live.md" || !liveToolsSection) return ref;
  const markdown = [
    `# herdr-inbox Reference — ${ref.title}`,
    "",
    `> Generated via \`@openuidev/lang-core\` (${ref.components.length} components + ${enabledTools.length} live Query tools).`,
    "",
    liveToolsSection,
    ref.signatures,
    "",
  ].join("\n");
  return { ...ref, hasLiveTools: true, markdown };
});

// If all layout components were disabled in config.json but liveTools are still enabled
if (liveToolsSection && !references.some((r) => r.file === "layout-and-live.md")) {
  references.push({
    file: "layout-and-live.md",
    title: "Live Queries",
    summary: "Auto-refreshing read-only Query tools",
    components: [],
    hasLiveTools: true,
    signatures: "",
    markdown: [
      "# herdr-inbox Reference — Live Queries",
      "",
      `> Generated from \`config.json\` (${enabledTools.length} live Query tools).`,
      "",
      liveToolsSection,
    ].join("\n"),
  });
}

const refIndexRows = references.map((ref) => {
  const countBits = [];
  if (ref.components.length > 0) countBits.push(`${ref.components.length} components`);
  if (ref.hasLiveTools) countBits.push("Query tools");
  return `| \`reference/${ref.file}\` | ${ref.summary} (${countBits.join(" + ")}) |`;
});

const coreSkill = `---
name: herdr-inbox-ui
description: Generated OpenUI Lang system prompt and patch mechanics for herdr-inbox, with progressive component reference docs.
---

# herdr-inbox — OpenUI Lang Skill & Core Components

> Generated via \`openui-herdr-js/prompt\` + \`config.json\` (${result.stats.totalComponents} components, ${enabledTools.length} live tools). Edit \`config.json\` and run \`npm run skill\` to customize.

## Files

- **In Herdr (\`HC_TERMINAL_ID\` set):** \`PAGE_DIR="\${HERDR_APP_HOME:-$HOME/.config/herdr-app}/data/pages/$HC_TERMINAL_ID"\`
- **Standalone fallback (no Herdr):** \`PAGE_DIR="\${HERDR_INBOX_DIR:-$HOME/.herdr-inbox/pages}/<session-name>"\` (viewable in a browser via \`npm run serve\` / \`herdr-inbox\`)

Inside \`$PAGE_DIR/\`:
- **Write patches:** \`$PAGE_DIR/patches/<unix-ms>-<word>.oui\` (**always create a new file**; applied files are deleted immediately).
- **Current page:** \`$PAGE_DIR/page.oui\` (read this after compaction/restart before patching).
- **Errors:** check \`$PAGE_DIR/error.txt\` after writing; rejected patches move to \`$PAGE_DIR/rejected/\`.
- **Past answers:** \`$PAGE_DIR/answers.jsonl\`.

## Patching, syntax & controls

- Every page defines \`root = Stack([...])\`. Arguments are **positional** (never \`key: value\`), strings use double quotes, and every variable except \`root\` must be referenced by a parent.
- Later patches send only changed statements (1–10 lines): same name replaces, new name adds, remove by re-declaring parent without it (never \`x = null\`).
- Declare **parent before child**; no dangling references; use single \`\\n\` in strings (not \`\\\\n\`).
- A \`Form\`, \`Buttons\` group, standalone \`Button\` / \`IconButton\` (not \`@OpenUrl\`), or \`EditableTable\` is a **control**. Clicking/editing stages the answer in the page's floating composer; when the person clicks **Send**, their staged answers (plus any note they typed) are prefixed with \`[herdr-inbox dashboard: $PAGE_DIR]\` and pasted into your terminal without pressing Enter (or copied to clipboard in standalone mode). Answered controls stay \`sent\` until you patch their statement.

## Core components

${result.core.signatures.replace(/^## Component Signatures\n+/, "")}

Example:
\`\`\`
root = Stack([hdr, card1])
hdr = CardHeader("Build status", "1 decision waiting")
card1 = Card([msg, btns])
msg = TextContent("Ready to deploy?")
btns = Buttons([b1, b2])
b1 = Button("Deploy now", @ToAssistant("Deploy now"), "primary")
b2 = Button("Hold off", @ToAssistant("Hold off"), "secondary")
\`\`\`

## Additional components & live queries (read only when needed)

Paths are relative to this \`SKILL.md\`'s directory (\`\${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/herdr-inbox/\` in Herdr, or \`mods/herdr-inbox/\` in the repo):

| Reference file | When to read |
|---|---|
${refIndexRows.join("\n")}
`;

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ skill: coreSkill, references, stats: result.stats }, null, 2));
} else if (process.argv.includes("--stdout")) {
  process.stdout.write(coreSkill);
} else {
  await rm(refDir, { recursive: true, force: true });
  await mkdir(refDir, { recursive: true });
  for (const ref of references) {
    await writeFile(path.join(refDir, ref.file), ref.markdown);
  }
  await writeFile(outPath, coreSkill);
  console.log(
    `generated ${outPath} (${coreSkill.length} bytes) + ${references.length} reference files`
  );
}
