---
name: herdr-inbox
description: For a primary orchestrator agent communicating with the user and managing agents, use this skill to keep an up-to-date live OpenUI dashboard of current state, pending/open decisions, and recommendations via herdr-inbox (in Herdr or standalone browser mode).
---

# herdr-inbox

Keep a live OpenUI Lang dashboard up to date with your current state, pending/open decisions, and recommendations.

## 1. OpenUI Lang syntax & components (progressive)

Read the generated OpenUI Lang prompt before writing your first patch:
- **In Herdr:** `${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/herdr-inbox/openui/PROMPT.md`
- **Standalone / repo:** `mods/herdr-inbox/openui/PROMPT.md`

Only read its sibling `reference/*.md` files (`forms.md`, `data.md`, `cards.md`, `charts.md`, `layout.md`, or `custom.md`) when you need components beyond the core set.

## 2. Where to write patches (`$PAGE_DIR`)

- **In Herdr (`HC_TERMINAL_ID` set):**
  `PAGE_DIR="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/data/pages/$HC_TERMINAL_ID"`
- **Standalone fallback (no Herdr):**
  `PAGE_DIR="${HERDR_INBOX_DIR:-$HOME/.herdr-inbox/pages}/<session-name>"`
  (tell the user to run `npm run serve` or `node bin/herdr-inbox-serve.mjs` to open the live browser dashboard and copy answers back into your terminal)

Inside `$PAGE_DIR/`:
- **Write patches:** `$PAGE_DIR/patches/<unix-ms>-<word>.oui` (**always create a new file**; applied files are deleted immediately).
- **Current page:** `$PAGE_DIR/page.oui` (read this after compaction or restart before patching).
- **Errors:** check `$PAGE_DIR/error.txt` after writing; rejected patches move to `$PAGE_DIR/rejected/`.
- **Past answers:** `$PAGE_DIR/answers.jsonl`.

## 3. Patching & controls

- Every page defines `root = Stack([...])`. Later patches send **only changed statements** (1–10 lines): same name replaces, new name adds, remove by re-declaring the parent without it (never `x = null`).
- Declare **parent before child**, leave no dangling references, and use single `\n` in strings (not `\\n`).
- Any `Form`, `Buttons` group, standalone `Button` / `IconButton` (not `@OpenUrl`), or `EditableTable` is a **control**. Clicking or editing stages the answer in the page's floating composer; when the user clicks **Send**, their staged answers (plus any note they typed) are prefixed with `[herdr-inbox dashboard: $PAGE_DIR]` and pasted into your terminal without pressing Enter (or copied to clipboard in standalone mode). Answered controls stay `sent` until you patch their statement.

## 4. Live read-only `Query` tools (Herdr mod)

Interval is in seconds (clamped `>= 5s`; paused when hidden; off when ended):

| Tool | Args | Returns |
|---|---|---|
| `git_diff_stat` | `{ ref?: string }` (default `HEAD`) | `{ files: [{ file, added, removed }], totalAdded, totalRemoved }` |
| `git_status` | `{}` | `{ branch, ahead, behind, modified, untracked, staged }` |
| `file_exists` | `{ path: string }` (relative to space cwd) | `{ exists: boolean }` |

```
diff = Query("git_diff_stat", {}, { files: [] }, 5)
tbl = Table([Col("File", diff.files.file), Col("+", diff.files.added, "number"), Col("-", diff.files.removed, "number")])
```

## 5. Keep the dashboard and chat clean

- Treat the page as a living dashboard of **now**, not an append-only log. As decisions are answered or items become unneeded, remove them from the page (move anything worth keeping long-term to a separate file/doc outside the dashboard).
- Keep chat replies concise instead of repeating the dashboard's full status and pending questions in prose.

## 6. Install or customize

- **Install in Herdr:** Copy `mods/herdr-inbox/` from the `herdr-inbox` repo into `~/.config/herdr-app/mods/herdr-inbox/` and verify with `herdr-app check ~/.config/herdr-app/mods/herdr-inbox` (see `README.md` for optional `dock-main` / `viewer-pane` setup).
- **Customize components:** Toggle available components and live tools in `mods/herdr-inbox/config.json` and run `npm run prompt` to regenerate `mods/herdr-inbox/openui/PROMPT.md` + `reference/*.md`. To add a custom component, define its schema in `packages/openui-herdr-js/library.js`, add its GPUI renderer in `packages/openui-herdr-js/`, and run `npm run build` (see `RECIPE.md`).
