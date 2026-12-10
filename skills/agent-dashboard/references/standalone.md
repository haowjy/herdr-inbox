# Standalone browser backend (`HC_TERMINAL_ID` is unset)

Render your `.oui` dashboard in a local browser tab when running outside Herdr.

- **Page directory:** Pick one stable slug for this session (e.g. `api-refactor`) and reuse it:
  `PAGE_DIR="${HERDR_INBOX_DIR:-$HOME/.herdr-inbox/pages}/<session-name>"`
- **Start the local web server** in the background (if not already listening on `127.0.0.1:4173`):
  `npx -y github:haowjy/herdr-inbox` (or `npm run serve` inside a `herdr-inbox` checkout).
  Give the user `http://127.0.0.1:4173` so they can view the live dashboard and copy answers back into your terminal.
- **OpenUI Lang prompt:** Look for `mods/herdr-inbox/openui/PROMPT.md` inside your `herdr-inbox` checkout (or in the `npx` cache / server startup banner).
- **Answers:** Clicking **Send** in standalone mode copies the structured `[herdr-inbox dashboard: $PAGE_DIR]` reply to the user's clipboard to paste into your terminal.
