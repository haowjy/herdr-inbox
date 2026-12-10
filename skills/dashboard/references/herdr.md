# Herdr backend (`HC_TERMINAL_ID` is set)

Herdr shows your dashboard beside your terminal.

- **Page directory:** `PAGE_DIR="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/data/pages/$HC_TERMINAL_ID"`
- **Prompt:** `${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/openui-dashboard/openui/PROMPT.md`
- **Answers:** when the user clicks **Send**, Herdr pastes the answers into your terminal without pressing Enter. Every sent answer is also appended to `$PAGE_DIR/answers.jsonl` (`{statement, place, hash, message, at}`).
