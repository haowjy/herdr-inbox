# openui-dashboard

**Agent-designed dashboards inside [Herdr](https://herdr.dev) (a GPU-accelerated terminal workspace), built with [OpenUI Lang](https://openui.com) (a declarative UI language rendered from plain-text statements).**

![openui-dashboard preview](preview.png)

## Why

When you run several coding agents in terminals, status and open decisions get buried in chat prose — *"Still waiting on X, plus your yes on Y and Z"* tacked onto the end of a long reply, forcing you to scroll back or ask *"wait, did we enable X?"*

**openui-dashboard** gives each coding agent a **living native UI page** that the agent itself designs and updates in place:

- **Free-form, agent-designed dashboards:** The mod sets no fixed layout and no content rules. Each agent renders whatever its own skills call for — current state, live git diffs, progress steps, decision cards, or multi-field forms — as native GPUI inside Herdr.
- **Small live patches, not full rewrites:** Built on `@openuidev/lang-core` Edit Mode. Agents drop small `.oui` patch files (1–10 lines) containing only changed statements; each patch merges into `page.oui` and redraws immediately with changed sections highlighted.
- **Answers back to the agent:** Clicking buttons or editing form fields stages your answers in the floating bottom composer alongside any extra context or questions you type. Clicking **Send** pastes the combined `[openui-dashboard: <pageDir>]` bundle into that agent's terminal **without pressing Enter** and jumps you to the agent, so you can review or add a note before submitting (with a **Copy** fallback and an idle-gap notice on long-idle sessions).
- **Live read-only data:** Pages can include OpenUI `Query` statements (`git_status` for branch/dirty files, `git_diff_stat` for changed line counts, and `agents` for live Herdr agents) that refresh automatically on a timer (at least every 5s, paused when hidden, stopped when the agent ends).
- **Standalone web fallback (no Herdr):** Run `npm ci`, then `npm run serve` to watch the same `.oui` patch format under `~/.openui-dashboard/pages`, render OpenUI components and Mermaid diagrams in your browser via `@openuidev/react-lang` and `@openuidev/react-ui` (with page-relative images and light/dark mode), and copy `[openui-dashboard: <pageDir>]` answers into any terminal agent.

## Install

Ask the agent running in Herdr:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this piece:
https://github.com/haowjy/openui-dashboard
```

The agent reads [RECIPE.md](RECIPE.md), copies `mods/openui-dashboard/` into `~/.config/herdr-app/mods/openui-dashboard/` (it ships pre-built, so no `npm install` or build step is needed), verifies it with `herdr-app check`, and, if you use `herdr-file-viewer`'s `dock-main` layout, shows that layout's Dashboards block in the sidebar with `herdr-app do layout.show '{"id":"dashboards"}'`. The block ships hidden, because Herdr only lets `dock-main` load without this mod while the block is hidden; the Show is saved, so it runs once. `dock-main` also adds an **Open agent page beside** button to terminal pane headers, which needs nothing.

To see Mermaid diagrams in Herdr, make sure `node` is on the Herdr app’s PATH. No npm install is needed for the mod. Without Node.js, diagrams show their Mermaid source.

Then install the bundled skill ([skills/live-dashboard/SKILL.md](skills/live-dashboard/SKILL.md), invoked as `/live-dashboard`) so your coding agents know where to write `.oui` patches (reading `references/herdr.md` in Herdr or `references/standalone.md` outside Herdr) and how to use the progressive OpenUI Lang prompt (`openui/PROMPT.md` + on-demand `openui/reference/*.md`):

```sh
npx skills add haowjy/openui-dashboard
# or
mars add haowjy/openui-dashboard
```

**By hand:**

1. Copy `mods/openui-dashboard/` into `~/.config/herdr-app/mods/openui-dashboard/` and verify:
   ```sh
   herdr-app check ~/.config/herdr-app/mods/openui-dashboard
   ```
2. Open it from Herdr's command palette (`Ctrl+Shift+P` → **"Dashboards: open this space's pages"**) on the default `main` layout. On `herdr-file-viewer`'s `dock-main` layout, show the sidebar's Dashboards block once, and pages also list there:
   ```sh
   herdr-app do layout.show '{"id":"dashboards"}'
   ```
3. *(Optional)* Edit `~/.config/herdr-app/mods/openui-dashboard/config.json` to change `coreComponents` (loaded up front in `PROMPT.md`), `groups` (each `{ name, summary, components }` becomes `openui/reference/<name>.md`), `liveTools` (built-in `git_status`, `git_diff_stat`, `agents`, or your own `{ "name": "tests", "run": ["npm", "test", "--json"] }`), or `agentCommands` (`false` stops pages from running commands their agent wrote with `Query("command", { run: [...] })`), then regenerate:
   ```sh
   npm run prompt -- --mod-dir ~/.config/herdr-app/mods/openui-dashboard
   ```
   Run `npm run config:reset` (or `-- --preset dashboard|minimal|full`) to switch presets or restore the default `config.json`.

> **Sandboxed agents:** Agents in workspace-only sandboxes (such as Codex `workspace-write`) need read/write access to `~/.config/herdr-app` (Herdr mode) or `~/.openui-dashboard` (standalone mode). In standalone mode, you can also keep pages inside your repo with `OPENUI_DASHBOARD_DIR=./.openui-dashboard/pages` and `npm run serve -- --dir ./.openui-dashboard/pages`.

## Standalone fallback (no Herdr)

You don't need Herdr to use this: just install the skill (`npx skills add haowjy/openui-dashboard` or `mars add haowjy/openui-dashboard`). When `HC_TERMINAL_ID` isn't set, the skill tells your coding agent to write the same `.oui` patches under `~/.openui-dashboard/pages` and launch the included local web server (`npm run serve` / `openui-dashboard`, default `http://127.0.0.1:4173`) to render live dashboards in your browser and copy `[openui-dashboard: <pageDir>]` answers back into your terminal.

Run `npm ci` in the repository before starting the server. The server bundles the React client in memory at startup.

The browser runs live `Query` statements with a literal tool name and literal arguments from the page file. It uses `liveTools` and `agentCommands` from `mods/openui-dashboard/config.json`. Commands run in the page's `meta.json` `cwd` (an absolute path), or in the server's working directory if none is set. Keep the server on loopback: it has no authentication. If you bind it to another address with `--host`, use that specific address to open the dashboard and only expose it on a trusted network.

## How it works

```mermaid
flowchart LR
  Agent["Coding agent"] -->|"writes .oui patch"| Patches["data/pages/{terminal}/patches/"]
  Patches -->|"folder watcher"| Coord["Coordinator (Edit Mode merge)"]
  Coord -->|"writes"| Page["page.oui"]
  Page --> Runtime["lang-core runtime"]
  Tools["Read-only Query tools (git_status, git_diff_stat, agents)"] --> Runtime
  Runtime --> GPUI["Native GPUI renderer (sidebar / split / tab / popout)"]
  GPUI -->|"Send: focus + paste (no Enter)"| Agent
```

### Store layout

Under `${HERDR_APP_HOME:-~/.config/herdr-app}/data/pages/<HC_TERMINAL_ID>/` (or `${OPENUI_DASHBOARD_DIR:-~/.openui-dashboard/pages}/<session>/` in standalone mode):

| File | Owner | Purpose |
|---|---|---|
| `patches/<unix-ms>-<word>.oui` | Agent | Drop one new file per patch (e.g. `1733789123456-status.oui`); applied in name order and deleted |
| `page.oui` | Mod | Merged OpenUI Lang program as it currently stands |
| `error.txt` | Mod | Written when a patch is rejected (parser errors, unresolved refs, component signatures); removed on success |
| `rejected/` | Mod | Rejected patch files moved here; previous good page stays intact |
| `answers.jsonl` | Mod | Append-only log of sent answers (`{statement, place, hash, message, at}`) |
| `meta.json` | Mod | Page metadata (`terminal`, `space`, `space_name`, `agent`, `started`, `ended`) |

## Illustrative 2-turn comparison

OpenUI's upstream benchmarks compare OpenUI Lang against JSON UI formats (45% to 67% fewer tokens across 7 static scenarios). For a live coding agent, the practical alternative is emitting raw HTML+CSS+JS or static Markdown and updating it across turns.

As one concrete example (not a multi-task benchmark suite), we ran a single 2-turn pre-deploy audit on the same `auth-service` repo (Turn 1: 4 KPI cards, changed-files table, and 2 interactive deployment decisions; Turn 2: lock both decisions, remove the forms, and update KPIs) using Claude Code (`claude-opus-5-5`, exact API `output_tokens` and wall-clock time across both turns):

| Approach | Prompt | Turn 1 | Turn 2 (read / out) | Total output & cost | Preview (after Turn 2) |
|---|---:|---:|---:|---:|---|
| **Raw HTML**<br>Browser only | 0 | 21,754 tok<br>2m 52s | 18,903 / 9,463 tok<br>1m 18s | **31,217 tok**<br>4m 10s · **$2.21** | <img src="docs/benchmarks/raw-html.png" alt="Raw HTML" width="260"> |
| **HTML + DaisyUI 5 / Tailwind CDN**<br>Browser only, no custom CSS | 0 | 8,431 tok<br>1m 06s | 13,760 / 10,414 tok<br>1m 17s | **18,845 tok**<br>2m 23s · **$1.03** | <img src="docs/benchmarks/daisyui.png" alt="HTML + DaisyUI 5 / Tailwind CDN" width="260"> |
| **Plain Markdown**<br>Static `.md`, no UI | 0 | 2,339 tok<br>23s | 5,448 / 2,197 tok<br>19s | **4,536 tok**<br>42s · **$0.46** | <img src="docs/benchmarks/plain-md.png" alt="Plain Markdown" width="260"> |
| **OpenUI (flat 82)**<br>Native GPUI | 4,620 tok* | 5,278 tok<br>42s | 5,538 / 1,611 tok<br>6-line patch · 15s | **6,889 tok**<br>57s · **$0.73** | <img src="docs/benchmarks/openui-flat.png" alt="OpenUI flat prompt" width="260"> |
| **`openui-dashboard` (dashboard preset)**<br>Native GPUI + terminal paste | 2,576 tok* | **4,525 tok**<br>40s | **5,464 / 1,658 tok**<br>6-line patch · 15s | **6,183 tok**<br>55s · **$0.65** | <img src="docs/benchmarks/openui-progressive.png" alt="openui-dashboard preset" width="260"> |

*\*Prompt size measured with `deepseek-ai/DeepSeek-V3` tokenizer (`PROMPT.md` is 2,576 tok for the default 30-component `dashboard` preset — 44% smaller than flat `library.prompt({ editMode: true })` at 4,620 tok; the `minimal` preset drops it further to 1,795 tok). `skills/live-dashboard/SKILL.md` loads once per session (+149 tok for `references/herdr.md` or +202 tok for `references/standalone.md`). Both OpenUI runs parsed and rendered cleanly on the first try with zero errors.*

Across two turns on this task, `openui-dashboard` used **80% fewer output tokens** and **71% lower total API cost** than Raw HTML (`$0.65` in `55s` vs `$2.21` in `4m 10s`), and **67% fewer output tokens** (**37% lower cost**) than HTML with DaisyUI 5 + Tailwind CDN (`$1.03` in `2m 23s`). On Turn 2, Raw HTML and DaisyUI had to re-read `22–25 KB` HTML files across multi-step edit loops (`18,903` and `13,760` new input tokens, plus `436k` and `111k` cache-read tokens). `openui-dashboard` wrote a single 6-line patch (`5,464` new input / `1,658` output tokens, `65k` cache-read tokens) — matching Plain Markdown on Turn 2 reads (`5,448`) and beating it on Turn 2 output (`2,197`).

## Packages

- [packages/openui-herdr-js](packages/openui-herdr-js/README.md) — reusable native GPUI renderer and OpenUI library for Herdr mods, with the 82 `@openuidev/react-ui` components plus `MermaidDiagram`.
- [packages/openui-progressive-prompt](packages/openui-progressive-prompt/README.md) — standalone, zero-dependency progressive OpenUI Lang prompt generator that splits any `@openuidev/lang-core` library into a compact core prompt and on-demand `reference/*.md` files.

## Development

```sh
npm install
npm run build         # bundles lang-core.js and mermaid-render.cjs, syncs openui-herdr-js, and generates openui/PROMPT.md + reference/*.md
npm test              # exercises all 83 components, patch merging, controls, and progressive prompt generation
npm run config:reset  # resets mods/openui-dashboard/config.json to defaults and regenerates prompts
```

Run headless checks and private sandbox tests (never touches `~/.config/herdr-app`):

```sh
WAYLAND_DISPLAY="" xvfb-run -a herdr-app check mods/openui-dashboard
./scripts/sandbox up
```

Input automation (`./scripts/sandbox click` / `type`) requires `HERDR_APP_REF` pointing to a local `herdr-app` checkout (for example `HERDR_APP_REF=/path/to/herdr-app ./scripts/sandbox click 100 100`).

## License

[MIT](LICENSE)
