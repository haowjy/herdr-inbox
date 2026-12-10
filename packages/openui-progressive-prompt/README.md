# openui-progressive-prompt

Progressive system-prompt generator for [OpenUI Lang](https://openui.com) (`@openuidev/lang-core`).

By default, `@openuidev/lang-core`'s `library.prompt()` dumps every component into one large system prompt (~17 KB for an 82-component library). Coding agents that can read files on demand only need the syntax rules and a small core set up front, loading specialized component groups only when they need them.

`generateProgressivePrompt(ui, components, options)` is a pure function with zero framework or filesystem dependencies. It returns a JSON-serializable `{ core, references, stats }` object derived directly from `library.toSpec()` + `library.prompt()`:

- `core.markdown` — OpenUI Lang syntax rules + core component signatures + a Markdown index table pointing to `reference/*.md`
- `references` — one deduplicated `{ file, title, summary, components, signatures, markdown }` entry per group (plus automatic `custom.md` bucketing for any uncategorized custom components)

## Usage

```ts
import * as lc from "@openuidev/lang-core";
import { z } from "zod";
import { generateProgressivePrompt } from "openui-progressive-prompt";

const ui = { ...lc, z };
const { core, references, stats } = generateProgressivePrompt(ui, components, {
  root: "Stack",
  coreComponents: ["Stack", "Card", "CardHeader", "TextContent", "Buttons", "Button"],
  groups: [
    { name: "Charts", file: "charts.md", summary: "Bar, line, pie, scatter charts", components: ["BarChart", "LineChart", "PieChart"] },
  ],
  promptOptions: {
    editMode: true,
    preamble: "Write OpenUI Lang statements in `.oui` patch files.",
  },
});
```
