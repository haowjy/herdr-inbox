---
name: herdr-inbox
description: For a primary orchestrator agent communicating with the user and managing agents, use this skill to keep an up-to-date live dashboard of current state, pending/open decisions, and recommendations via the herdr-inbox Herdr mod.
---

# herdr-inbox

1. **Use it when available (Herdr):** If `HC_TERMINAL_ID` is set and `${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/herdr-inbox/SKILL.md` exists, read that file (the generated OpenUI system prompt and patch mechanics) and keep a `herdr-inbox` page up to date under `${HERDR_APP_HOME:-$HOME/.config/herdr-app}/data/pages/$HC_TERMINAL_ID/patches/` with the current state, pending/open decisions, and your recommendations.
2. **Standalone fallback (without Herdr):** If `HC_TERMINAL_ID` is not set, you can still maintain the exact same OpenUI dashboard under `${HERDR_INBOX_DIR:-$HOME/.herdr-inbox/pages}/<session-name>/patches/` using `mods/herdr-inbox/SKILL.md`. Tell the user to run `npm run serve` (or `node bin/herdr-inbox-serve.mjs`) to open the live browser dashboard and copy answers back into your terminal.
3. **Keep both the dashboard and chat clean:** Treat the page as a living dashboard of **now**, not an append-only log — as decisions are answered or items become unneeded, remove them from the page (move anything worth keeping long-term to a separate file/doc outside the dashboard). Keep your chat replies concise too instead of repeating the dashboard's status and pending questions in prose.
4. **If not installed in Herdr:** Copy `mods/herdr-inbox/` from this repo into `~/.config/herdr-app/mods/herdr-inbox/` and verify with `herdr-app check ~/.config/herdr-app/mods/herdr-inbox` (see `README.md` for optional `dock-main` / `viewer-pane` setup).
5. **Customize or extend:** Toggle available components and live tools in `mods/herdr-inbox/config.json` and run `npm run skill` to regenerate `SKILL.md`. To add a custom component, define its schema in `packages/openui-herdr-js/library.js`, add its GPUI renderer in `packages/openui-herdr-js/`, and run `npm run build` (see `RECIPE.md`).
