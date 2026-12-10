import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createOpenUI } from "../mods/herdr-inbox/lang-core.js";
import { COMPONENT_SIGNATURES, createInboxLibrary } from "../packages/openui-herdr-js/library.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const modDir = path.join(root, "mods", "herdr-inbox");
const refDir = path.join(modDir, "reference");
await mkdir(refDir, { recursive: true });

let config = null;
try {
  config = JSON.parse(await readFile(path.join(modDir, "config.json"), "utf8"));
} catch {}

const ui = createOpenUI();
const { components: enabledComponents } = createInboxLibrary(ui, config);
const enabledSet = new Set(enabledComponents.map((c) => c.name));

const CORE_NAMES = [
  "Stack",
  "Card",
  "CardHeader",
  "TextContent",
  "MarkDownRenderer",
  "Callout",
  "Buttons",
  "Button",
];

const REF_SLICES = [
  {
    file: "forms.md",
    title: "Forms & Inputs",
    summary: "Interactive forms, option cards, radio/checkbox/switch groups, text inputs",
    names: [
      "Form",
      "FormControl",
      "OptionCards",
      "OptionCard",
      "RadioGroup",
      "RadioItem",
      "CheckBoxGroup",
      "CheckBoxItem",
      "SwitchGroup",
      "SwitchItem",
      "Select",
      "SelectItem",
      "Input",
      "TextArea",
    ],
  },
  {
    file: "data.md",
    title: "Data, Tables, Steps & Code",
    summary: "Tables, lists, numbered steps, tags, code blocks, separators, inline callouts",
    names: [
      "Table",
      "Col",
      "ListBlock",
      "ListItem",
      "Steps",
      "StepsItem",
      "TagBlock",
      "Tag",
      "CodeBlock",
      "Separator",
      "TextCallout",
    ],
  },
  {
    file: "charts.md",
    title: "Charts",
    summary: "Stacked progress bars, vertical and horizontal bar charts",
    names: ["SingleStackedBarChart", "BarChart", "HorizontalBarChart", "LineChart", "PieChart", "Series"],
  },
  {
    file: "layout-and-live.md",
    title: "Tabs, Accordions & Live Queries",
    summary: "Tabbed dashboards, collapsible background sections, and auto-refreshing read-only Query tools",
    names: ["Tabs", "TabItem", "Accordion", "AccordionItem"],
    includeLiveTools: true,
  },
];

const TOOL_ROWS = {
  git_status: "| `git_status` | `{}` | `{ branch, ahead, behind, clean, count, files: [{ path, status }] }` |",
  git_diff_stat: "| `git_diff_stat` | `{}` | `{ files: [{ file, added, removed }], count, totalAdded, totalRemoved }` |",
  agents: "| `agents` | `{}` | `{ rows: [{ address, name, space, status, age }], count }` |",
};

const enabledTools = Array.isArray(config?.liveTools)
  ? config.liveTools.filter((t) => TOOL_ROWS[t])
  : Object.keys(TOOL_ROWS);

function renderSignatures(names) {
  return names
    .filter((n) => enabledSet.has(n) && COMPONENT_SIGNATURES[n])
    .map((n) => `- \`${COMPONENT_SIGNATURES[n]}\``)
    .join("\n");
}

// Generate each progressively disclosed reference doc
const refIndexRows = [];
for (const slice of REF_SLICES) {
  const activeNames = slice.names.filter((n) => enabledSet.has(n));
  const hasTools = Boolean(slice.includeLiveTools && enabledTools.length > 0);
  if (activeNames.length === 0 && !hasTools) continue;

  const sliceLib = ui.createLibrary({
    root: "Stack",
    components: enabledComponents.filter(
      (c) => c.name === "Stack" || activeNames.includes(c.name)
    ),
  });
  const slicePrompt = sliceLib.prompt({ editMode: false });

  let body = `# herdr-inbox Reference — ${slice.title}\n\n`;
  body += `> Generated from \`library.js\` + \`config.json\`.\n\n`;
  if (activeNames.length > 0) {
    body += `## Signatures\n\n${renderSignatures(activeNames)}\n\n`;
  }
  if (hasTools) {
    body += `## Live read-only \`Query\` tools\n\n`;
    body += `Interval is in seconds (clamped >= 5s; paused when hidden; off when ended).\n\n`;
    body += `| Tool | Args | Returns |\n|---|---|---|\n`;
    body += enabledTools.map((t) => TOOL_ROWS[t]).join("\n") + "\n\n";
    body += "```\n";
    body += `diff = Query("git_diff_stat", {}, { files: [] }, 5)\n`;
    body += `tbl = Table([Col("File", diff.files.file), Col("+", diff.files.added, "number"), Col("-", diff.files.removed, "number")])\n`;
    body += "```\n\n";
  }
  body += `## OpenUI Lang details\n\n${slicePrompt}\n`;

  await writeFile(path.join(refDir, slice.file), body);
  refIndexRows.push(
    `| \`reference/${slice.file}\` | ${slice.summary} (${activeNames.join(", ")}${hasTools ? (activeNames.length ? " + Query tools" : "Query tools") : ""}) |`
  );
}

const coreManual = `---
name: herdr-inbox-manual
description: Compact OpenUI Lang mechanics and core components for herdr-inbox, with progressive reference docs.
---

# herdr-inbox — Page Mechanics & Core Reference

> Generated from \`library.js\` + \`config.json\` (${enabledComponents.length} components, ${enabledTools.length} live tools). Edit \`config.json\` and run \`npm run manual\` to customize.

If \`HC_TERMINAL_ID\` is not set, skip writing a page.

## Files

Let \`PAGE_DIR="\${HERDR_APP_HOME:-$HOME/.config/herdr-app}/data/pages/$HC_TERMINAL_ID"\`:
- **Write patches:** \`$PAGE_DIR/patches/<unix-ms>-<word>.oui\` (**always create a new file**; applied files are deleted immediately).
- **Current page:** \`$PAGE_DIR/page.oui\` (read this after compaction/restart before patching).
- **Errors:** check \`$PAGE_DIR/error.txt\` after writing; rejected patches move to \`$PAGE_DIR/rejected/\`.
- **Past answers:** \`$PAGE_DIR/answers.jsonl\`.

## Patching & controls

- Every page defines \`root = Stack([...])\`. Later patches send only changed statements (1–10 lines): same name replaces, new name adds, remove by re-declaring parent without it (never \`x = null\`).
- Declare **parent before child**; no dangling references; use single \`\\n\` in strings (not \`\\\\n\`).
- A \`Form\`, \`Buttons\` group, or standalone \`Button\` (not \`@OpenUrl\`) is a **control**. Clicking/editing stages the answer in the page's floating composer; when the person clicks **Send**, their staged answers (plus any note they typed) are prefixed with \`[herdr-inbox dashboard]\` and pasted into your terminal without pressing Enter, jumping them to you to review and submit. Answered controls stay \`sent\` until you patch their statement.

## Core components

${renderSignatures(CORE_NAMES)}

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

Paths are relative to \`\${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/herdr-inbox/\`:

| Reference file | When to read |
|---|---|
${refIndexRows.join("\n")}
`;

const outPath = path.join(modDir, "SKILL.md");
await writeFile(outPath, coreManual);
console.log(
  `generated ${outPath} (${coreManual.length} bytes) + ${refIndexRows.length} reference files`
);
