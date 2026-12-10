# openui-progressive-prompt

Progressive system-prompt generator for [OpenUI Lang](https://openui.com) (`@openuidev/lang-core`).

By default, `@openuidev/lang-core`'s `library.prompt()` dumps every component into one system prompt (~17 KB for an 82-component library). Coding agents that can read files on demand only need the syntax rules and a small core set up front, loading specialized component groups when they need them.

`generateProgressivePrompt(ui, components, options)` is a pure function with zero framework or filesystem dependencies. It returns a JSON-serializable `{ core, references, stats }` object derived directly from `library.toSpec()` and `library.prompt()`:

- `core` — `{ components, signatures, fullPrompt, indexTable, markdown }`, where `core.markdown` is the ready-to-write core prompt plus a Markdown index table linking to each reference file.
- `references` — array of `{ file, title, summary, components, signatures, markdown }`, one per group (plus automatic `custom.md` bucketing for any uncategorized custom components).
- `stats` — `{ totalComponents, coreCount, referenceCount, referenceFiles }` counts for logging or checks.

## Usage

This package currently lives in this workspace (`packages/openui-progressive-prompt/`). Import it by relative path until published to npm:

```ts
import { mkdir, writeFile } from "node:fs/promises";
import * as lc from "@openuidev/lang-core";
import { z } from "zod";
import { generateProgressivePrompt } from "./packages/openui-progressive-prompt/index.js";

const ui = { ...lc, z };
const components = [
  ui.defineComponent({ name: "Stack", props: z.object({ children: z.array(z.any()) }), description: "Flex container" }),
  ui.defineComponent({ name: "Card", props: z.object({ children: z.array(z.any()) }), description: "Card container" }),
  ui.defineComponent({ name: "BarChart", props: z.object({ labels: z.array(z.string()), values: z.array(z.number()) }), description: "Bar chart" }),
];

const { core, references, stats } = generateProgressivePrompt(ui, components, {
  root: "Stack", // default: "Stack" (always included in core)
  coreComponents: ["Stack", "Card"], // default: [root]
  groups: [
    { name: "Charts", summary: "Bar, line, pie, scatter charts", components: ["BarChart"] },
  ],
  referenceDir: "reference", // default: "reference" (used in index links)
  includeCustomGroup: true,  // default: true (uncategorized components -> custom.md)
  promptOptions: {
    editMode: true,
    preamble: "Write OpenUI Lang statements in `.oui` patch files.",
  },
});

// Write the returned Markdown to disk:
await mkdir("out/reference", { recursive: true });
await writeFile("out/PROMPT.md", core.markdown);
for (const ref of references) {
  await writeFile(`out/reference/${ref.file}`, ref.markdown);
}
console.log(stats);
```

Each group's `file` is auto-slugified from `name` (e.g. `"Charts"` → `charts.md`) unless you set `file` explicitly. Any component names in `groups` that are not present in `components` are skipped.
