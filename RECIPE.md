# openui-dashboard

A Herdr mod that renders live, agent-designed OpenUI Lang dashboards inside Herdr (for both local and remote terminals) and delivers staged clicks, form edits, and composer notes back to each agent by pasting into its focused terminal without pressing Enter. Each coding agent keeps one page under `${HERDR_APP_HOME:-~/.config/herdr-app}/data/pages/<terminal>/` (referred to below as `<appHome>/data/pages/<pageId>/`, where `pageId` is the terminal ID on that machine).

![openui-dashboard](preview.png)

## What you see

- **Sidebar Dashboards (`mode: "sidebar"`):** Optional collapsible block in `dock-main` right after Agents (above Notes if present). Top row (`h(32)`, `px(8)`, `gap(4)`, matching `Notes`): `Dashboards` heading + count on the left, accent pill `<N> waiting`, `26×26` pop-out button, and collapse chevron on the right; clicking anywhere on the row collapses or expands it. Below, a scrollable list grouped by Herdr space name (`11px` dim semibold). Each live page is a compact card (`px(8) py(6)`, `rounded(7)`, `surface` background, `accent` border when waiting) with an agent status mark, age, waiting count pill, jump-to-agent icon, and a `36px`-tall clipped preview. Ended pages sit collapsed under a per-space `Earlier (N)` row.
- **Page view (`mode: "page"`):** A slim `28px` header on `background` with a `1px` bottom `border` (`7px` status dot, `12px` agent name, `11.5px` dim `<space> · <terminal>`, right-aligned status + age, `22×22` icon buttons to attach beside agent / move to tab / pop out / go to agent, red `Patch error` badge when `error.txt` exists, or `Dismiss` button when ended). Below, a scrollable body (`p(16)`) drawing the agent's OpenUI Lang program in native GPUI using Herdr's theme colors, above an always-visible floating bottom composer card (`X / Y answered` chips strip, auto-growing note textarea, `Clear`, and `Send` / `Copy`).
- **Context menu (`mode: "menu"`):** Native overlay menu opened on sidebar card right-click with icons for *Open beside agent*, *Open in new tab*, *Pop out window*, *Go to agent*, and *Dismiss page*.
- **Floating window (`mode: "window"` or default overlay):** `940×640` kept, draggable, corner-resizable (`540×360`–`1440×1000`) window (`kind: "window"`, `key: "openui-dashboard"`, `keep: true`) with a draggable `chrome` titlebar (`OpenUI Dashboard`, `This space` / `All spaces` toggle, close `✕`), a `260px` left dashboard list, and the selected page on the right. Popping out a page opens this same window pre-selected to that page.

## How it behaves

- **Agent statuses (derived from `terminals()`):** `blocked` (Send is paused with a notice — you can still stage or copy answers), `done` / `idle` (controls active; if idle ≥ 30m, shows an amber notice), `working` (controls active; answers enter the agent's input queue), `ended` (terminal gone or no live agent; controls and live queries off; page stays under `Earlier` up to 20 per space; revives automatically if `terminals()` later reports a live agent in the same `pageId`).
- **Waiting & answer state:** A `Buttons` group, standalone non-`OpenUrl` `Button` / `IconButton`, `EditableTable`, `Form`, or interactive `ListItem`/card action counts as one control, keyed by `(statementId, place, hash(resolvedControl))`. Clicking buttons or editing form fields stages the answer into the floating bottom composer (`X / Y answered` progress + removable chips), where the person can also type additional context or follow-up questions (`Enter` adds a newline). Clicking **Send** prefixes the bundle with `[openui-dashboard: <pageDir>]`, focuses the agent's terminal, verifies focus landed on that terminal before running `terminal.paste` (no Enter), and records each control key in `answers.jsonl` (re-answering previously sent controls remains allowed).
- **Patches & highlights:** `watchFolder` on `<appHome>/data/pages` (plus remote machine sync) merges new `.oui` files in filename order with `mergeStatements`, validates with `createParser` rejecting `meta.errors`, `meta.unresolved`, truncated/partial nodes, or missing `root` (retrying once after `150ms` for half-written files), writes `page.oui` atomically, deletes the patch, and highlights added or modified statements with an accent border/tint for `2.5s`. Bad patches move to `rejected/` and write `error.txt` with parser errors and schema-derived component signatures.
- **Navigation:** Clicking a sidebar card focuses an already-open page pane/tab if one exists, otherwise splits the page beside the agent (falling back to a new tab if the agent has no pane). Command palette entry `"Dashboards: open this space's pages"` runs `mod.open { name: "openui-dashboard" }`.

## Built from

- **Mod folder:** `mods/openui-dashboard/` (`mod.json`, `main.js` holding the `OpenUIDashboard` view class, `coordinator.js` holding the shared `coordinator` singleton, `core.js`, `openui-herdr-js/*.js`, `lang-core.js`, `config.json`, `openui/PROMPT.md`, `openui/reference/*.md`, `icons/*.svg`). Ships no layout of its own.
- **Installable agent skill:** `skills/live-dashboard/SKILL.md` + `references/{herdr,standalone}.md` (discoverable via `npx skills add` or `mars add`).
- **Props roles:** `{ mode: "sidebar" }`, `{ mode: "page", page: "<pageId>", split?: true }`, `{ mode: "menu", page: "<pageId>" }`, `{ mode: "image", src, alt }`, or `{ mode: "window", page?: "<pageId>" }` (default floating window overlay).
- **Bundled runtime:** `@openuidev/lang-core@1.3.0` + `zod@4.4.3` bundled to `lang-core.js`. Because `lang-core` expects standard `setInterval`/`clearInterval`, pages that contain a `Query` get a per-page runtime whose timer adapter is bound to Herdr's `cx.timer.every` so polling pauses when hidden and stops when the page ends.
- **Read-only live tools:** `git_status` (`git --no-optional-locks status --porcelain=v2 --branch`), `git_diff_stat` (`git --no-optional-locks diff --numstat`), and `agents` (from `terminals()`).
- **Components rendered:** All 82 `@openuidev/react-ui` components via `packages/openui-herdr-js` (layout, prose, tables/editable tables, entity lists, KPI/rich cards, 10 chart families, and all form controls). Unknown components render as `[ComponentName]`.
- **Adding a custom component:** Define its Zod schema in `packages/openui-herdr-js/library.js`, add its GPUI renderer in `packages/openui-herdr-js/render-*.js` (and dispatch in `renderer.js`), optionally add its name to `mods/openui-dashboard/config.json`, and run `npm run build` (which syncs `openui-herdr-js/` into the mod and regenerates `openui/PROMPT.md` + `reference/*.md`).

## Watch out

- `InputState.new` and `TextareaState.new` throw if called inside `render()` and are released when their owning view closes; each `OpenUIDashboard` view (`main.js`) owns its own text-editor handles (`this.textStates`) created in `init()` / `cx.spawn()`, while `coordinator` (`coordinator.js`) stores only plain values.
- When `HERDR_APP_HOME` lies outside `$HOME` (e.g. `/var/tmp` sandboxes), `fs.readFile`/`fs.readdir` are rejected by `read_roots`; always read via `herdr.readTextFile` and fall back to `exec("ls", ["-1", dir])` for directory listing.
- Child terminals spawned without a pane (such as sub-agents) are omitted from `agents()`; derive live agents and spaces from `terminals()` by walking each terminal's `parent` ID until reaching a terminal with a `space`, and prefer `agents()` seen-aware status when available. Remote `<machine>/<tid>` addresses are synced over `herdr.exec(..., { on: machine })`.
- `lang-core`'s `runtime.render()` returns `{ tree, view }` (read `out.tree.root`, not `out.root`), and dangling references appear in `meta.unresolved`, not `meta.errors`.
- Cleanup of pages for deleted spaces must wait until `machines()` reports the local machine's layout `"ready"`, so a transient layout reload never deletes live pages.

## Done when

- `WAYLAND_DISPLAY="" xvfb-run -a herdr-app check mods/openui-dashboard` exits 0.
- Dropping a `.oui` patch file into `<appHome>/data/pages/<tid>/patches/` merges into `page.oui`, renders in the sidebar and page tab without reloading the mod, and highlights the changed statement.
- Clicking buttons / editing forms stages answers into the floating composer, and clicking **Send** pastes the `[openui-dashboard: <pageDir>]` bundle into the agent terminal without pressing Enter, focuses the agent, and records the answers in `answers.jsonl`.
- A live `Query("git_diff_stat", {}, { files: [] }, 5)` populates a `Table` with real changed files from the terminal's git repo and pauses refresh when the window is hidden.
- A bad patch (syntax error or dangling reference) leaves `page.oui` unchanged, moves the file to `rejected/`, and writes `error.txt`.
