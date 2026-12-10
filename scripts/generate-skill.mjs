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
    title: "Forms & Interactive Controls",
    summary: "Forms, option cards, chips, radio/checkbox/switch groups, selects, sliders, date pickers, inputs, icon buttons",
    names: [
      "Form",
      "FormControl",
      "Label",
      "OptionCards",
      "OptionCard",
      "Chips",
      "ChipItem",
      "RadioGroup",
      "RadioItem",
      "CheckBoxGroup",
      "CheckBoxItem",
      "SwitchGroup",
      "SwitchItem",
      "Select",
      "SelectItem",
      "Slider",
      "DatePicker",
      "Input",
      "TextArea",
      "IconButton",
    ],
  },
  {
    file: "data.md",
    title: "Data, Tables, Media, Steps & Code",
    summary: "Tables, editable tables, entity lists, lists, steps, tags, icons, images, code blocks, separators, inline callouts",
    names: [
      "Table",
      "Col",
      "EditableTable",
      "EntityList",
      "ListBlock",
      "ListItem",
      "Steps",
      "StepsItem",
      "TagBlock",
      "Tag",
      "Icon",
      "Image",
      "ImageBlock",
      "ImageGallery",
      "CodeBlock",
      "Separator",
      "TextCallout",
    ],
  },
  {
    file: "cards.md",
    title: "KPI & Rich Card Blocks",
    summary: "Metric indicators, icon/image text blocks, and snippet/overview/context/composite/visual card grids",
    names: [
      "Text",
      "BoldText",
      "IconText",
      "ImageText",
      "ImageTextLarge",
      "MetricIndicatorInline",
      "MetricIndicatorWithStrikethrough",
      "SnippetCardBlock",
      "SnippetCardItem",
      "OverviewCardBlock",
      "OverviewCardItem",
      "ContextCardBlock",
      "ContextCardItem",
      "CompositeCardBlock",
      "CompositeCardItem",
      "VisualCardBlock",
      "VisualCardItem",
    ],
  },
  {
    file: "charts.md",
    title: "Charts",
    summary: "Stacked/grouped/horizontal bars, line, area, radar, pie, radial, and scatter charts",
    names: [
      "SingleStackedBarChart",
      "BarChart",
      "HorizontalBarChart",
      "LineChart",
      "AreaChart",
      "RadarChart",
      "PieChart",
      "RadialChart",
      "Slice",
      "ScatterChart",
      "ScatterSeries",
      "Point",
      "Series",
    ],
  },
  {
    file: "layout-and-live.md",
    title: "Headers, Tabs, Accordions, Carousels, Modals & Live Queries",
    summary: "Inline headers, tabbed dashboards, accordions, carousels, modals, and auto-refreshing read-only Query tools",
    names: ["InlineHeader", "Tabs", "TabItem", "Accordion", "AccordionItem", "Carousel", "Modal"],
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

function extractComponentSignatures(promptText) {
  const start = promptText.indexOf("## Component Signatures");
  if (start === -1) return promptText.trim();
  const afterStart = promptText.slice(start);
  const nextSection = afterStart.indexOf("\n## ", 1);
  const section = nextSection === -1 ? afterStart : afterStart.slice(0, nextSection);
  // Drop the repeated `Stack(...)` line since Stack is already documented in SKILL.md
  return section
    .split("\n")
    .filter((line) => !line.startsWith("Stack("))
    .join("\n")
    .trim();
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
  const slicePrompt = extractComponentSignatures(sliceLib.prompt({ editMode: false }));

  let body = `# herdr-inbox Reference — ${slice.title}\n\n`;
  body += `> Generated via \`@openuidev/lang-core\` from \`library.js\` + \`config.json\`.\n\n`;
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
  if (activeNames.length > 0) {
    body += `${slicePrompt}\n`;
  }

  await writeFile(path.join(refDir, slice.file), body);
  refIndexRows.push(
    `| \`reference/${slice.file}\` | ${slice.summary} (${activeNames.length} components${hasTools ? " + Query tools" : ""}) |`
  );
}

const coreSkill = `---
name: herdr-inbox-ui
description: Generated OpenUI Lang system prompt and patch mechanics for herdr-inbox, with progressive component reference docs.
---

# herdr-inbox — OpenUI Lang Skill & Core Components

> Generated from \`library.js\` + \`config.json\` (${enabledComponents.length} components, ${enabledTools.length} live tools). Edit \`config.json\` and run \`npm run skill\` to customize.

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

Paths are relative to this \`SKILL.md\`'s directory (\`\${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/herdr-inbox/\` in Herdr, or \`mods/herdr-inbox/\` in the repo):

| Reference file | When to read |
|---|---|
${refIndexRows.join("\n")}
`;

const outPath = path.join(modDir, "SKILL.md");
await writeFile(outPath, coreSkill);
console.log(
  `generated ${outPath} (${coreSkill.length} bytes) + ${refIndexRows.length} reference files`
);
