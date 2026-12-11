# openui-dashboard

A herdr-app mod, with a browser fallback, that renders the OpenUI Lang pages agents write and sends the user's answers back to the agent. Read `RECIPE.md` before changing the mod. Its "Watch out" list holds the herdr and GPUI behavior that has cost time here.

- **Two front ends:** herdr (`mods/openui-dashboard/`) and the browser UI (`bin/openui-dashboard-serve.mjs` + `bin/browser-app.jsx`, bundled in memory via `esbuild` from `@openuidev/react-lang` and `@openuidev/react-ui`). The owner keeps both, so a change to how the user answers a page goes into both.
- **The renderer has one source:** edit `packages/openui-herdr-js/`. `npm run sync:renderer` (part of `npm run build`) copies it over `mods/openui-dashboard/openui-herdr-js/`, so an edit made only to the copy is lost at the next sync. Commit both.
- **Generated files:** `mods/openui-dashboard/lang-core.js` (`npm run bundle`), `mods/openui-dashboard/mermaid-render.cjs` (`npm run bundle:mermaid`), and `openui/PROMPT.md` and `openui/reference/*.md` (`npm run prompt`, from `config.json`, `library.js` and `scripts/generate-prompt.mjs`). Change the source, then regenerate.
- **Checks:** `npm test`, and `WAYLAND_DISPLAY="" xvfb-run -a herdr-app check mods/openui-dashboard`. To see behavior, use `scripts/sandbox`, a headless herdr that never touches `~/.config/herdr-app` or the desktop. Read its header first.
- **Area notes:** before changing an area, read its `.context/` if it has one (`mods/openui-dashboard/.context/`, `packages/openui-herdr-js/.context/`, `bin/.context/` for the browser UI and its trust boundary).
