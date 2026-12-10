---
name: agent-dashboard
description: Use when talking directly with the user or coordinating other agents to keep a live OpenUI dashboard of current state, pending decisions, and recommendations up to date instead of dumping walls of text in the terminal.
---

# agent-dashboard

Keep a live OpenUI Lang dashboard up to date with your current state, pending decisions, and recommendations. Keep terminal replies short instead of repeating the dashboard in prose.

If `HC_TERMINAL_ID` is set, you run inside Herdr: read `references/herdr.md`. Otherwise read `references/standalone.md`. Either one gives you your `$PAGE_DIR` and where to find `PROMPT.md`, the OpenUI Lang guide to read before your first patch.

- **Patch:** write each update as a new file `$PAGE_DIR/patches/<unix-ms>-<word>.oui`. It is deleted once applied.
- **Rejected:** if your patch is gone and `$PAGE_DIR/error.txt` exists, the patch was moved to `rejected/` and the page is unchanged. Fix it and send a new patch.
- **Current page:** `$PAGE_DIR/page.oui` holds the merged page. Read it after a compaction or restart; never write it.
- **Answers:** what the user picks or types on the dashboard reaches your terminal prefixed `[herdr-inbox dashboard: $PAGE_DIR]`.
- **Keep it about now:** drop answered decisions and stale items in your next patch.
