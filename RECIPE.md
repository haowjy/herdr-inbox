# herdr-inbox

A Herdr mod that renders live, agent-designed OpenUI Lang dashboards inside Herdr and delivers the person's clicks and form submissions back to each agent via `hc send`. Every coding agent in a local Herdr terminal can maintain one page by dropping small patch files; an Inbox lists every page grouped by Herdr space with waiting pages marked first, and clicking a card opens the full page as a tab in that agent's space (or in a floating window on Herdr's default layout).

![herdr-inbox](preview.png)

## What you see

- **Sidebar Inbox (`mode: "sidebar"`):** Placed as an optional block in `dock-main` between Spaces and Agents. Top row (`px(12) py(8)`): `Inbox` heading on the left, accent pill `<N> waiting` on the right when any page has unanswered controls. Below, a scrollable list grouped by Herdr space name (`11px` dim semibold). Each live page is a compact 2–3 line card (`px(8) py(6)`, `rounded(7)`, `surface` background, `accent` border when waiting): a single header row (`7px` status dot, `11px` agent name, `10px` status + age, accent waiting count pill) above a `32px`-tall clipped non-interactive preview of the page itself. Ended pages sit collapsed under a per-space `▸ Earlier (N)` row.
- **Page view (`mode: "page"`):** A slim `28px` header on `background` with a `1px` bottom `border` (`7px` status dot, `12px` agent name, `11.5px` dim `<space> · <terminal>`, right-aligned status + age, clickable `Go to agent ↗` link, red `Patch error` badge when `error.txt` exists, or `Dismiss` button when ended). Below, a scrollable body (`p(16)`) drawing the agent's OpenUI Lang program in native GPUI using Herdr's theme colors (`surface`, `canvas`, `raised`, `border`, `input`, `foreground`, `muted`, `dim`, `accent`, `solid`, `working`, `blocked`, `done`). When multiple controls on a page are staged, a sticky `chrome` bottom bar shows `<N> answers staged`, `Clear`, and an `accent` `Send N answers` button.
- **Floating window (default overlay):** `940×640` kept window (`kind: "window"`, `key: "herdr-inbox"`, `keep: true`) with a draggable `chrome` titlebar (`Herdr Inbox`, `This space` / `All spaces` toggle, close `✕`), a `260px` left inbox list, and the selected page on the right.

## How it behaves

- **Agent statuses:** `blocked` (controls disabled with `"The agent is on a dialog"` notice), `done` / `idle` (controls active; if idle ≥ 30m, shows an amber notice and prepends a one-line idle-gap note to the sent text), `working` (controls active; answers enter the agent's input queue), `ended` (controls and live queries off; page stays under `Earlier` up to 20 per space; revives automatically if an agent restarts in the same shell terminal).
- **Waiting & answer state:** A `Buttons` group, standalone non-`OpenUrl` `Button`, or `Form` counts as one control, keyed by `(statementId, place, hash(statementSource))`. On a page with 1 live control, clicking/submitting sends immediately via `hc send`. On a page with >1 live controls, clicking/submitting stages the answer locally so the person can answer everything and send once. Answering marks the control `sent` (persisted in `answers.jsonl`) until the agent patches that statement.
- **Patches & highlights:** `watchFolder` on `<appHome>/data/pages` merges new `.oui` files in filename order with `mergeStatements`, validates with `createParser` rejecting `meta.errors`, `meta.unresolved`, or missing `root` (retrying once after `150ms` for half-written files), writes `page.oui`, deletes the patch, and highlights added/modified statements with an accent border/tint for `2.5s`. Bad patches move to `rejected/` and write `error.txt` with parser errors and component signatures.
- **Navigation:** Clicking a sidebar card opens or focuses a tab named `Page: <agent> (<terminal>)` in that agent's space (`tab.new` / `tab.select`). `Go to agent ↗` runs `agent.focus { terminal }`. Command palette entry `"Inbox: open this space's pages"` runs `mod.open { name: "herdr-inbox" }`.

## Built from

- **Mod folder:** `mods/herdr-inbox/` (`mod.json`, `main.js`, `coordinator.js`, `renderer.js`, `library.js`, `lang-core.js`, `SKILL.md`, `icons/inbox.svg`). Ships no layout of its own.
- **Props roles:** `{ mode: "sidebar" }`, `{ mode: "page", page: "<pageId>", split?: true }`, or no mode (floating window overlay).
- **Herdr APIs:** `appHome`, `checking`, `exec`, `hc`, `machines`, `panes`, `props`, `readTextFile`, `run`, `spaces`, `terminals`, `theme`, `watchFolder`, `window`, `closeOverlay`, `fs/promises`, plus `gpui-base` (`InputState`, `Input`, `TextareaState`, `Textarea`, `TextView`).
- **Bundled runtime:** `@openuidev/lang-core@1.3.0` + `zod@4.4.3` bundled to `lang-core.js` with a per-view `setInterval`/`clearInterval` adapter bound to `cx.timer.every`.
- **Read-only live tools:** `git_status` (`git --no-optional-locks status --porcelain=v2 --branch`), `git_diff_stat` (`git --no-optional-locks diff --numstat`), and `agents` (from `terminals()`).
- **Components rendered:** `Stack`, `Card`, `CardHeader`, `TextContent`, `MarkDownRenderer`, `Callout`, `Steps`/`StepsItem`, `TagBlock`/`Tag`, `Table`/`Col`, `ListBlock`/`ListItem`, `CodeBlock`, `Separator`, `SingleStackedBarChart`, `Form`/`FormControl`, `OptionCards`/`OptionCard`, `RadioGroup`/`RadioItem`, `CheckBoxGroup`/`CheckBoxItem`, `Input`, `TextArea`, `Buttons`/`Button`. Unknown components render as `[ComponentName]`.

## Watch out

- `InputState.new` and `TextareaState.new` throw if called inside `render()`; the coordinator pre-creates and caches them in `syncPageFolder()` outside `render()`.
- When `HERDR_APP_HOME` lies outside `$HOME` (e.g. `/var/tmp` sandboxes), `fs.readFile`/`fs.readdir` are rejected by `read_roots`; always read via `herdr.readTextFile` and fall back to `exec("ls", ["-1", dir])` for directory listing.
- Sub-agents have no pane and are omitted from `agents()`; always derive live agents and spaces from `terminals()` with a `parent` walk, skipping remote `<machine>/` addresses.
- `lang-core`'s `runtime.render()` returns `{ tree, view }` (read `out.tree.root`, not `out.root`), and dangling references appear in `meta.unresolved`, not `meta.errors`.
- Cleanup of pages for deleted spaces must wait until `machines()` reports the local machine's layout `"ready"`.

## Done when

- `WAYLAND_DISPLAY="" xvfb-run -a herdr-app check mods/herdr-inbox` exits 0.
- Dropping a `.oui` patch file into `<appHome>/data/pages/<tid>/patches/` merges into `page.oui`, renders in the sidebar and page tab without reloading the mod, and highlights the changed statement.
- Clicking a button or submitting a form delivers the formatted answer to a live agent terminal via `hc send`, marks the control `sent` in `answers.jsonl`, and stages answers when a page has >1 live controls.
- A live `Query("git_diff_stat", {}, { files: [] }, 5)` populates a `Table` with real changed files from the terminal's git repo and pauses refresh when the window is hidden.
- A bad patch (syntax error or dangling reference) leaves `page.oui` unchanged, moves the file to `rejected/`, and writes `error.txt`.
