---
name: herdr-inbox-ui
description: Generated OpenUI Lang system prompt and patch mechanics for herdr-inbox, with progressive component reference docs.
---

# herdr-inbox — OpenUI Lang Skill & Core Components

> Generated via `openui-herdr-js/prompt` + `config.json` (82 components, 2 live tools). Edit `config.json` and run `npm run skill` to customize.

## Files

- **In Herdr (`HC_TERMINAL_ID` set):** `PAGE_DIR="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/data/pages/$HC_TERMINAL_ID"`
- **Standalone fallback (no Herdr):** `PAGE_DIR="${HERDR_INBOX_DIR:-$HOME/.herdr-inbox/pages}/<session-name>"` (viewable in a browser via `npm run serve` / `herdr-inbox`)

Inside `$PAGE_DIR/`:
- **Write patches:** `$PAGE_DIR/patches/<unix-ms>-<word>.oui` (**always create a new file**; applied files are deleted immediately).
- **Current page:** `$PAGE_DIR/page.oui` (read this after compaction/restart before patching).
- **Errors:** check `$PAGE_DIR/error.txt` after writing; rejected patches move to `$PAGE_DIR/rejected/`.
- **Past answers:** `$PAGE_DIR/answers.jsonl`.

## Patching, syntax & controls

- Every page defines `root = Stack([...])`. Arguments are **positional** (never `key: value`), strings use double quotes, and every variable except `root` must be referenced by a parent.
- Later patches send only changed statements (1–10 lines): same name replaces, new name adds, remove by re-declaring parent without it (never `x = null`).
- Declare **parent before child**; no dangling references; use single `\n` in strings (not `\\n`).
- A `Form`, `Buttons` group, standalone `Button` / `IconButton` (not `@OpenUrl`), or `EditableTable` is a **control**. Clicking/editing stages the answer in the page's floating composer; when the person clicks **Send**, their staged answers (plus any note they typed) are prefixed with `[herdr-inbox dashboard: $PAGE_DIR]` and pasted into your terminal without pressing Enter (or copied to clipboard in standalone mode). Answered controls stay `sent` until you patch their statement.

## Core components

Arguments marked with ? are optional. Sub-components can be inline or referenced; prefer references for better streaming.

Stack(children: any[], direction?: "row" | "column", gap?: "none" | "xs" | "s" | "m" | "l" | "xl" | "2xl", align?: "start" | "center" | "end" | "stretch" | "baseline", justify?: "start" | "center" | "end" | "between" | "around" | "evenly", wrap?: boolean) — Flex container. direction: "row"|"column" (default "column"). gap: "none"|"xs"|"s"|"m"|"l"|"xl"|"2xl" (default "m"). align: "start"|"center"|"end"|"stretch"|"baseline". justify: "start"|"center"|"end"|"between"|"around"|"evenly". wrap: boolean.
Card(children: any[], variant?: "card" | "sunk" | "clear", direction?: "row" | "column", gap?: "none" | "xs" | "s" | "m" | "l" | "xl" | "2xl", align?: "start" | "center" | "end" | "stretch" | "baseline", justify?: "start" | "center" | "end" | "between" | "around" | "evenly", wrap?: boolean) — Styled container. variant: "card" (default, elevated) | "sunk" (recessed) | "clear" (transparent). Accepts Stack flex params (default direction "column").
CardHeader(title?: string, subtitle?: string) — Header with optional title and subtitle.
TextContent(text: string, size?: "small" | "default" | "large" | "small-heavy" | "large-heavy") — Plain text block. size: "small" | "default" | "large" | "small-heavy" | "large-heavy".
MarkDownRenderer(textMarkdown: string, variant?: "clear" | "card" | "sunk") — Renders Markdown text (headings, lists, code, links, bold/italic).
Callout(variant: "info" | "warning" | "error" | "success" | "neutral", title: string, description: string) — Highlighted notice box. variant: "info" | "warning" | "error" | "success" | "neutral".
Buttons(buttons: Button[], direction?: "row" | "column") — Group of alternative Button choices (counts as one control). direction: "row" (default) | "column".
Button(label: string, action?: any, variant?: "primary" | "secondary" | "tertiary", type?: "normal" | "destructive", size?: "extra-small" | "small" | "medium" | "large") — Clickable button. action: @ToAssistant("message") sends text back to your terminal (omitting action sends label), or @OpenUrl("https://...") opens a link. variant: "primary"|"secondary"|"tertiary". type: "normal"|"destructive".

Example:
```
root = Stack([hdr, card1])
hdr = CardHeader("Build status", "1 decision waiting")
card1 = Card([msg, btns])
msg = TextContent("Ready to deploy?")
btns = Buttons([b1, b2])
b1 = Button("Deploy now", @ToAssistant("Deploy now"), "primary")
b2 = Button("Hold off", @ToAssistant("Hold off"), "secondary")
```

## Additional components & live queries (read only when needed)

Paths are relative to this `SKILL.md`'s directory (`${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/herdr-inbox/` in Herdr, or `mods/herdr-inbox/` in the repo):

| Reference file | When to read |
|---|---|
| `reference/forms.md` | Forms, option cards, chips, radio/checkbox/switch groups, selects, sliders, date pickers, inputs, icon buttons (20 components) |
| `reference/data.md` | Tables, editable tables, entity lists, lists, steps, tags, icons, images, code blocks, separators, inline callouts (17 components) |
| `reference/cards.md` | Metric indicators, icon/image text blocks, and snippet/overview/context/composite/visual card grids (17 components) |
| `reference/charts.md` | Stacked/grouped/horizontal bars, line, area, radar, pie, radial, and scatter charts (13 components) |
| `reference/layout-and-live.md` | Inline headers, tabbed dashboards, accordions, carousels, modals, and auto-refreshing read-only Query tools (7 components + Query tools) |
