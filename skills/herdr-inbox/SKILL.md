---
name: herdr-inbox
description: Use when talking directly with the user or coordinating other agents to keep a live OpenUI dashboard of current state, pending decisions, and recommendations up to date via herdr-inbox (in Herdr or standalone browser mode).
---

# herdr-inbox

Keep a live OpenUI Lang dashboard up to date with your current state, pending decisions, and recommendations.

## 1. OpenUI Lang syntax & components (progressive)

Read the OpenUI Lang prompt before writing your first patch:
- **In Herdr (`HERDR_APP_HOME` is Herdr's config dir):** `${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/herdr-inbox/openui/PROMPT.md`
- **Standalone (inside a `herdr-inbox` repo checkout):** `<herdr-inbox-repo>/mods/herdr-inbox/openui/PROMPT.md`

Only read the reference files `PROMPT.md`'s index table points to when you need components beyond the core set.

## 2. Where to write patches (`$PAGE_DIR`)

- **In Herdr (`HC_TERMINAL_ID` is injected by Herdr for your current terminal):**
  `PAGE_DIR="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/data/pages/$HC_TERMINAL_ID"`
- **Standalone fallback (`HC_TERMINAL_ID` unset):**
  Pick one stable slug for this session (e.g. `api-refactor`) and reuse it:
  `PAGE_DIR="${HERDR_INBOX_DIR:-$HOME/.herdr-inbox/pages}/<session-name>"`
  Launch the local web server in the background (`npm run serve` from a `herdr-inbox` checkout, or `npx -y github:haowjy/herdr-inbox`) and give the user `http://127.0.0.1:4173` so they can view the live dashboard in a browser and copy answers back into your terminal.

Inside `$PAGE_DIR/`:
- **Write patches:** `$PAGE_DIR/patches/<unix-ms>-<word>.oui` — e.g. `1733789123456-status.oui` (`<word>` is a short lowercase label). **Always create a new file**; applied patches are deleted immediately.
- **Current page:** `$PAGE_DIR/page.oui` (read this after compaction or restart before patching; never overwrite it directly).
- **Errors:** once your patch file disappears from `patches/`, check `$PAGE_DIR/error.txt`. Rejected patches move to `$PAGE_DIR/rejected/` and leave the previous good `page.oui` intact.
- **Past answers (optional log):** `$PAGE_DIR/answers.jsonl` records each sent answer as JSON (`{statement, place, hash, message, at}`).

## 3. Controls & answers

- Any `Buttons` group, standalone `Button`, or `Form` (in the default dashboard core), as well as `IconButton` (`reference/forms.md`) or `EditableTable` (`reference/data.md`), is a **control** (`@OpenUrl` buttons do not count).
- Clicking or editing stages the answer in the page's floating composer. When the user clicks **Send**, their staged answers (plus any note they typed) are prefixed with `[herdr-inbox dashboard: $PAGE_DIR]` and pasted into your terminal without pressing Enter (or copied to clipboard in standalone mode).
- Answered controls stay `sent` until you patch their statement.

## 4. Live read-only `Query` tools (Herdr mod)

Live `Query` statements let a page poll read-only data (such as git status or running agents) automatically. If `reference/live-tools.md` is listed in `PROMPT.md`'s index table (controlled by `liveTools` in `${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/herdr-inbox/config.json`), read it for tool names, return shapes, and polling syntax.

## 5. Keep the dashboard and chat clean

- Treat the page as a living dashboard of **now**, not an append-only log. As decisions are answered or items become unneeded, remove them from the page (move anything worth keeping long-term to a separate file outside the dashboard).
- Keep chat replies concise instead of repeating the dashboard's full status and pending questions in prose.

## 6. Install or customize

- **Install in Herdr:** From the `herdr-inbox` repo root, copy `mods/herdr-inbox/` into `~/.config/herdr-app/mods/herdr-inbox/` and verify with `herdr-app check ~/.config/herdr-app/mods/herdr-inbox` (see `README.md` for optional `dock-main` / `viewer-pane` setup).
- **Customize components:** Edit `coreComponents`, `groups`, or `liveTools` in `~/.config/herdr-app/mods/herdr-inbox/config.json` and run `npm run prompt -- --mod-dir ~/.config/herdr-app/mods/herdr-inbox` from the repo root. To add a custom component, add its schema in `packages/openui-herdr-js/library.js`, its renderer in `packages/openui-herdr-js/render-*.js`, and run `npm run build` (see `RECIPE.md`).
