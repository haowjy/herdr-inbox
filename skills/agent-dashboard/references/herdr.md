# Herdr backend (`HC_TERMINAL_ID` is set)

Herdr renders your `.oui` dashboard natively in GPUI beside your terminal.

- **OpenUI Lang prompt:** `${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/herdr-inbox/openui/PROMPT.md`
- **Page directory:** `PAGE_DIR="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/data/pages/$HC_TERMINAL_ID"`
- **Answers:** When the user clicks **Send** in the floating composer, Herdr pastes their staged answers + note into your terminal without pressing Enter and focuses the terminal. Past sent answers are also appended to `$PAGE_DIR/answers.jsonl` (`{statement, place, hash, message, at}`).
- **Live read-only `Query` tools:** If `reference/live-tools.md` appears in `PROMPT.md`'s index table, read it for live polling tools (`git_status`, `git_diff_stat`, `agents`).
