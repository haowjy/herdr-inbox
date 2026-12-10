# herdr-inbox

A Herdr mod that renders live, agent-designed OpenUI Lang dashboards inside Herdr and delivers the person's staged clicks, form edits, and composer notes back to each agent by pasting into its terminal without pressing Enter and jumping to the agent. Every coding agent in a local Herdr terminal can maintain one page by dropping small patch files; an Inbox lists every page grouped by Herdr space with waiting pages marked first, and clicking a card focuses the open page or splits it beside the agent (with a right-click menu and header icons to swap between split, tab, and floating pop-out window).

![herdr-inbox](preview.png)

## What you see

- **Sidebar Inbox (`mode: "sidebar"`):** Placed as an optional block in `dock-main` between Spaces and Agents. Top row (`px(12) py(8)`): `Inbox` heading on the left, accent pill `<N> waiting` on the right when any page has unanswered controls. Below, a scrollable list grouped by Herdr space name (`11px` dim semibold). Each live page is a compact 2–3 line card (`px(8) py(6)`, `rounded(7)`, `surface` background, `accent` border when waiting): a single header row (`7px` status dot, `11px` agent name, `10px` status + age, accent waiting count pill, `22×22` jump-to-agent icon) above a `36px`-tall clipped non-interactive preview of the page itself. Ended pages sit collapsed under a per-space `▸ Earlier (N)` row.
- **Page view (`mode: "page"`):** A slim `28px` header on `background` with a `1px` bottom `border` (`7px` status dot, `12px` agent name, `11.5px` dim `<space> · <terminal>`, right-aligned status + age, `22×22` icon buttons to attach beside agent / move to tab / pop out / go to agent, red `Patch error` badge when `error.txt` exists, or `Dismiss` button when ended). Below, a scrollable body (`p(16)`) drawing the agent's OpenUI Lang program in native GPUI using Herdr's theme colors, above an always-visible floating bottom composer card (`X / Y answered` chips strip, auto-growing note textarea, `Clear`, and `Send` / `Copy`).
- **Floating window (default overlay):** `940×640` kept window (`kind: "window"`, `key: "herdr-inbox"`, `keep: true`) with a draggable `chrome` titlebar (`Herdr Inbox`, `This space` / `All spaces` toggle, close `✕`), a `260px` left inbox list, and the selected page on the right; single-page pop-outs are also draggable and corner-resizable (`360×320`–`1280×960`).

## How it behaves

- **Agent statuses:** `blocked` (Send is paused with a notice — you can still stage or copy answers), `done` / `idle` (controls active; if idle ≥ 30m, shows an amber notice and prepends a one-line idle-gap note to the sent text), `working` (controls active; answers enter the agent's input queue), `ended` (controls and live queries off; page stays under `Earlier` up to 20 per space; revives automatically if an agent restarts in the same shell terminal).
- **Waiting & answer state:** A `Buttons` group, standalone non-`OpenUrl` `Button` / `IconButton`, `EditableTable`, or `Form` counts as one control, keyed by `(statementId, place, hash(statementSource))`. Clicking buttons or editing form fields stages the answer into the floating bottom composer (`X / Y answered` progress + removable chips), where the person can also type additional context or follow-up questions (`Enter` adds a newline). Clicking **Send** prefixes the bundle with `[herdr-inbox dashboard: <pageDir>]`, pastes it into the agent's terminal without pressing Enter (`agent.focus` + `terminal.paste`), and marks the controls `sent` in `answers.jsonl` until the agent patches their statements.
- **Patches & highlights:** `watchFolder` on `<appHome>/data/pages` merges new `.oui` files in filename order with `mergeStatements`, validates with `createParser` rejecting `meta.errors`, `meta.unresolved`, or missing `root` (retrying once after `150ms` for half-written files), writes `page.oui`, deletes the patch, and highlights added/modified statements with an accent border/tint for `2.5s`. Bad patches move to `rejected/` and write `error.txt` with parser errors and component signatures.
- **Navigation:** Clicking a sidebar card focuses an already-open page pane/tab if one exists, otherwise splits the page beside the agent (falling back to a new tab if the agent has no pane); right-clicking a card opens a native menu with split / tab / pop-out / go-to-agent / dismiss actions. Command palette entry `"Inbox: open this space's pages"` runs `mod.open { name: "herdr-inbox" }`.

## Built from

- **Mod folder:** `mods/herdr-inbox/` (`mod.json`, `main.js`, `coordinator.js`, `core.js`, `openui-herdr-js/*.js`, `lang-core.js`, `config.json`, `openui/PROMPT.md`, `openui/reference/*.md`, `icons/*.svg`). Ships no layout of its own.
- **Installable agent skill:** `skills/herdr-inbox/SKILL.md` (discoverable via `npx skills add` or `meridian mars add`).
- **Props roles:** `{ mode: "sidebar" }`, `{ mode: "page", page: "<pageId>", split?: true, popout?: true }`, `{ mode: "menu", page: "<pageId>" }`, or no mode (floating window overlay).
- **Herdr APIs:** `appHome`, `checking`, `exec`, `hc`, `machines`, `panes`, `props`, `readTextFile`, `run`, `spaces`, `terminals`, `theme`, `watchFolder`, `window`, `closeOverlay`, `fs/promises`, plus `gpui-base` (`InputState`, `Input`, `TextareaState`, `Textarea`, `TextView`).
- **Bundled runtime:** `@openuidev/lang-core@1.3.0` + `zod@4.4.3` bundled to `lang-core.js` with a per-page `setInterval`/`clearInterval` adapter bound to `cx.timer.every` (created only for pages containing a `Query`).
- **Read-only live tools:** `git_status` (`git --no-optional-locks status --porcelain=v2 --branch`), `git_diff_stat` (`git --no-optional-locks diff --numstat`), and `agents` (from `terminals()`).
- **Components rendered:** All 82 `@openuidev/react-ui` components via `packages/openui-herdr-js` (layout, prose, tables/editable tables, entity lists, KPI/rich cards, 10 chart families, and all form controls). Unknown components render as `[ComponentName]`.

## Watch out

- `InputState.new` and `TextareaState.new` throw if called inside `render()` and are released when their owning view closes; each `HerdrInbox` view owns its own text-editor handles (`this.textStates`) created in `init()` / `cx.spawn()`, while `coordinator` owns only plain values.
- When `HERDR_APP_HOME` lies outside `$HOME` (e.g. `/var/tmp` sandboxes), `fs.readFile`/`fs.readdir` are rejected by `read_roots`; always read via `herdr.readTextFile` and fall back to `exec("ls", ["-1", dir])` for directory listing.
- Sub-agents have no pane and are omitted from `agents()`; always derive live agents and spaces from `terminals()` with a `parent` walk, skipping remote `<machine>/` addresses.
- `lang-core`'s `runtime.render()` returns `{ tree, view }` (read `out.tree.root`, not `out.root`), and dangling references appear in `meta.unresolved`, not `meta.errors`.
- Cleanup of pages for deleted spaces must wait until `machines()` reports the local machine's layout `"ready"`.

## Done when

- `WAYLAND_DISPLAY="" xvfb-run -a herdr-app check mods/herdr-inbox` exits 0.
- Dropping a `.oui` patch file into `<appHome>/data/pages/<tid>/patches/` merges into `page.oui`, renders in the sidebar and page tab without reloading the mod, and highlights the changed statement.
- Clicking buttons / editing forms stages answers into the floating composer, and clicking **Send** pastes the `[herdr-inbox dashboard]` bundle into the agent terminal without pressing Enter, focuses the agent, and records the answers in `answers.jsonl`.
- A live `Query("git_diff_stat", {}, { files: [] }, 5)` populates a `Table` with real changed files from the terminal's git repo and pauses refresh when the window is hidden.
- A bad patch (syntax error or dangling reference) leaves `page.oui` unchanged, moves the file to `rejected/`, and writes `error.txt`.
