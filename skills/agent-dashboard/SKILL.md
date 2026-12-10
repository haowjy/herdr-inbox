---
name: agent-dashboard
description: Use when talking directly with the user or coordinating other agents to keep a live OpenUI dashboard of current state, pending decisions, and recommendations up to date instead of dumping walls of text in the terminal.
---

# agent-dashboard

Keep a live OpenUI Lang dashboard up to date with your current state, pending decisions, and recommendations.

## 1. Pick your backend

Check whether `HC_TERMINAL_ID` is set in your environment, then read **only** the matching reference:
- **`HC_TERMINAL_ID` is set (Herdr):** read `references/herdr.md`
- **`HC_TERMINAL_ID` is unset (standalone browser):** read `references/standalone.md`

Each reference gives you your `$PAGE_DIR` and the path to `openui/PROMPT.md`. Read `openui/PROMPT.md` before writing your first patch; only open the extra `reference/*.md` files listed in its index table when you need components outside the core set.

## 2. Patch protocol (`$PAGE_DIR`)

- **Write patches:** create a new file `$PAGE_DIR/patches/<unix-ms>-<word>.oui` (e.g. `1733789123456-status.oui`). Applied patches are deleted immediately.
- **Current page:** `$PAGE_DIR/page.oui` — read after compaction or restart before patching; never overwrite it directly.
- **Errors:** once your patch disappears from `patches/`, check `$PAGE_DIR/error.txt`. Rejected patches move to `$PAGE_DIR/rejected/` and leave the previous good page intact.

## 3. Controls & living state

- Any `Buttons`, `Button`, `Form`, `IconButton`, or `EditableTable` (`@OpenUrl` excluded) is an interactive control. Clicking or editing stages answers in the floating composer; **Send** delivers them back to you prefixed with `[herdr-inbox dashboard: $PAGE_DIR]`.
- Keep the dashboard about **now**, not an append-only log: remove answered decisions and stale items on your next patch (move anything worth keeping to a separate file).
- Keep terminal chat replies concise instead of repeating the dashboard in prose.
