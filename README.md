# herdr-inbox

**Agent-designed dashboards inside [Herdr](https://herdr.dev) (a GPU-accelerated terminal workspace), built with [OpenUI Lang](https://openui.com) (a declarative UI language rendered from plain-text statements).**

![herdr-inbox preview](preview.png)

> If you also use Meridian: `meridian inbox` is for messages waiting on an agent session; `herdr-inbox` is for you — a living dashboard of what your agents are doing and what they need you to answer.

## Why

When you run several coding agents in terminals, status and open decisions get buried in chat prose — *"Still waiting on X, plus your yes on Y and Z"* tacked onto the end of a long reply, forcing you to scroll back or ask *"wait, did we enable X?"*

**herdr-inbox** gives each coding agent a **living native UI page** that the agent itself designs and updates in place:

- **Free-form, agent-designed dashboards:** The mod sets no fixed layout and no content rules. Each agent renders whatever its own skills call for — current state, live git diffs, progress steps, decision cards, or multi-field forms — as native GPUI inside Herdr.
- **Small live patches, not full rewrites:** Built on `@openuidev/lang-core` Edit Mode. Agents drop small `.oui` patch files (1–10 lines) containing only changed statements; each patch merges into `page.oui` and redraws immediately with changed sections highlighted.
- **Answers back to the agent:** Clicking buttons or editing form fields stages your answers in the floating bottom composer alongside any extra context or questions you type. Clicking **Send** pastes the combined `[herdr-inbox dashboard: <pageDir>]` bundle into that agent's terminal **without pressing Enter** and jumps you to the agent, so you can review or add a note before submitting (with a **Copy** fallback and an idle-gap notice on long-idle sessions).
- **Live read-only data:** Pages can include OpenUI `Query` statements (`git_status` for branch/dirty files, `git_diff_stat` for changed line counts, and `agents` for live Herdr agents) that refresh automatically on a timer (at least every 5s, paused when hidden, stopped when the agent ends).
- **Standalone web fallback (no Herdr):** Run `npm run serve` (`node bin/herdr-inbox-serve.mjs`) to watch the same `.oui` patch format under `~/.herdr-inbox/pages`, render a core subset of dashboards in your browser, and copy `[herdr-inbox dashboard: <pageDir>]` answers into any terminal agent.

## Install

Ask the agent running in Herdr:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this piece:
https://github.com/haowjy/herdr-inbox
```

The agent reads [RECIPE.md](RECIPE.md), copies `mods/herdr-inbox/` into `~/.config/herdr-app/mods/herdr-inbox/` (it ships pre-built, so no `npm install` or build step is needed), verifies it with `herdr-app check`, and can optionally add the sidebar Inbox block and pane hover button if you use `herdr-file-viewer`'s `dock-main` layout (see [patches/herdr-file-viewer/README.md](patches/herdr-file-viewer/README.md)).

Then install the bundled agent skill ([skills/herdr-inbox/SKILL.md](skills/herdr-inbox/SKILL.md)) so your coding agents know where to write `.oui` patches and read the mod's progressive OpenUI Lang prompt (`openui/PROMPT.md` + on-demand `openui/reference/*.md`):

```sh
npx skills add haowjy/herdr-inbox
```

*(Or `meridian mars add` if you manage skills with Meridian.)*

**By hand:**

1. Copy `mods/herdr-inbox/` into `~/.config/herdr-app/mods/herdr-inbox/` and verify:
   ```sh
   herdr-app check ~/.config/herdr-app/mods/herdr-inbox
   ```
2. Open it from Herdr's command palette (`Ctrl+Shift+P` → **"Inbox: open this space's pages"**) on the default `main` layout, or apply [patches/herdr-file-viewer/README.md](patches/herdr-file-viewer/README.md) for `dock-main`.
3. *(Optional)* Edit `~/.config/herdr-app/mods/herdr-inbox/config.json` to change `coreComponents` (loaded up front in `PROMPT.md`), `groups` (each `{ name, summary, components }` becomes `openui/reference/<name>.md`), or `liveTools`, then regenerate:
   ```sh
   npm run prompt -- --mod-dir ~/.config/herdr-app/mods/herdr-inbox
   ```
   Run `npm run config:reset` to restore the default `config.json`.

> **Sandboxed agents:** Agents in workspace-only sandboxes (such as Codex `workspace-write`) need read/write access to `~/.config/herdr-app` (Herdr mode) or `~/.herdr-inbox` (standalone mode). In standalone mode, you can also keep pages inside your repo with `HERDR_INBOX_DIR=./.herdr-inbox/pages` and `npm run serve -- --dir ./.herdr-inbox/pages`.

## Standalone fallback (no Herdr)

Run the zero-dependency local web server against the same `.oui` patch format:

```sh
npm run serve   # watches ~/.herdr-inbox/pages on http://127.0.0.1:4173
```

To test it immediately, drop a patch file into `~/.herdr-inbox/pages/demo/patches/1733789123456-hello.oui`:

```text
root = Stack([hdr, card1])
hdr = CardHeader("Demo dashboard", "1 decision waiting")
card1 = Card([TextContent("Ready to ship?"), Buttons([Button("Ship it", @ToAssistant("Ship it"), "primary")])])
```

Open `http://127.0.0.1:4173` — it merges and validates patches with `@openuidev/lang-core`, live-reloads over SSE, renders a core component subset (unknown components show `[Name]`), and gives you a **Copy answers** bar that copies `[herdr-inbox dashboard: <pageDir>]` answers for any terminal agent.

## How it works

```text
agent --writes new patch--> <appHome>/data/pages/<terminal>/patches/*.oui
                                          |
                                    folder watcher
                                          v
                            coordinator merges into page.oui
                                          v
person <--- sidebar / split / tab <--- GPUI renderer <--- lang-core runtime
   |                                                             ^
   +--- click / form edit ---> focus agent + paste               +--- read-only Query tools
                               (no Enter, prefixed                    (git_status, git_diff_stat, agents)
                                [herdr-inbox dashboard: <pageDir>])
```

### Store layout

Under `${HERDR_APP_HOME:-~/.config/herdr-app}/data/pages/<HC_TERMINAL_ID>/` (or `${HERDR_INBOX_DIR:-~/.herdr-inbox/pages}/<session>/` in standalone mode):

| File | Owner | Purpose |
|---|---|---|
| `patches/<unix-ms>-<word>.oui` | Agent | Drop one new file per patch (e.g. `1733789123456-status.oui`); applied in name order and deleted |
| `page.oui` | Mod | Merged OpenUI Lang program as it currently stands |
| `error.txt` | Mod | Written when a patch is rejected (parser errors, unresolved refs, component signatures); removed on success |
| `rejected/` | Mod | Rejected patch files moved here; previous good page stays intact |
| `answers.jsonl` | Mod | Append-only log of sent answers (`{statement, place, hash, message, at}`) |
| `meta.json` | Mod | Page metadata (`terminal`, `space`, `space_name`, `agent`, `started`, `ended`) |

## Illustrative 2-turn comparison

OpenUI's upstream benchmarks compare OpenUI Lang against JSON UI formats (`-45%` to `-67%` fewer tokens across 7 static scenarios). For a live coding agent, the practical alternative is emitting raw HTML+CSS+JS or static Markdown and updating it across turns.

As one concrete example (not a multi-task benchmark suite), we ran a single 2-turn PR review task (Turn 1: initial dashboard with status, 2 open decisions, flags, and notes; Turn 2: remove Decision 1 after an answer and update test count to 16 passing) with the same model (`opencode/deepseek-v4.1-flash-free`):

| Approach | Prompt read | Turn 1 output (time, ops) | Turn 2 update (time, ops) | 2-turn written | Interactive native UI? |
|---|---:|---:|---:|---:|---|
| **Raw HTML** (`dashboard.html`) | 0 B | 28,498 B / ~7,125 tok (`1m 50s`, 7 ops) | 6,493 B diff / ~1,623 tok (`56s`, 15 edits) | **34,991 B (~8,748 tok)** | Browser only; composer overlapped content |
| **Plain Markdown** (`dashboard.md`) | 0 B | 2,485 B / ~621 tok (`12s`, 1 write) | 2,100 B diff / ~525 tok (`15s`, 2 edits) | **4,585 B (~1,146 tok)** | No — static checkboxes, manual copy |
| **OpenUI — Full flat prompt** (82 comps) | 17,995 B (~4,499 tok) | 3,979 B / ~995 tok (`1m 30s`, 1 write) | 1,106 B / ~277 tok (`33s`, 1 patch) | **5,085 B (~1,271 tok)** | Native GPUI + 3-up KPI row + table |
| **`herdr-inbox` OpenUI — Progressive** | 10,360 B (~2,590 tok)* | **3,100 B / ~775 tok (`53s`, 1 write)** | **341 B / ~85 tok (1 patch, 4 lines)** | **3,441 B (~860 tok)** | Native GPUI + floating composer + terminal paste |

*\*`PROMPT.md` + on-demand `reference/forms.md` (`-42%` vs flat `library.prompt({ editMode: true })`; `-62%` for core-only dashboards). `skills/herdr-inbox/SKILL.md` adds `4,180 B` (~1,045 tok) once per session. Token estimates use `chars / 4`. Both OpenUI runs parsed cleanly on the first try with zero errors.*

Across two turns, `herdr-inbox`'s progressive OpenUI workflow writes **90% fewer bytes than raw HTML** (2 file writes vs 22 write/edit operations) and **25% fewer bytes than plain Markdown**, while rendering native GPU-accelerated controls wired directly back to the agent's terminal.

### Visual comparison (Turn 1 outputs)

| Raw HTML (28.5 KB, 7 ops) | OpenUI Flat Prompt (4.0 KB, 1 write) | `herdr-inbox` Progressive (3.1 KB, 1 write) |
|---|---|---|
| ![Raw HTML output](docs/benchmarks/raw-html.png) | ![OpenUI flat prompt output](docs/benchmarks/openui-flat.png) | ![herdr-inbox progressive output](docs/benchmarks/openui-progressive.png) |

## Packages

- [packages/openui-herdr-js](packages/openui-herdr-js/README.md) — reusable native GPUI renderer and 82-component OpenUI library for Herdr mods (full parity with `@openuidev/react-ui`).
- [packages/openui-progressive-prompt](packages/openui-progressive-prompt/README.md) — standalone, zero-dependency progressive OpenUI Lang prompt generator that splits any `@openuidev/lang-core` library into a compact core prompt and on-demand `reference/*.md` files.

## Development

```sh
npm install
npm run build         # bundles lang-core.js, syncs openui-herdr-js, and generates openui/PROMPT.md + reference/*.md
npm test              # exercises all 82 OpenUI components, patch merging, controls, and progressive prompt generation
npm run config:reset  # resets mods/herdr-inbox/config.json to defaults and regenerates prompts
```

Run headless checks and private sandbox tests (never touches `~/.config/herdr-app`):

```sh
WAYLAND_DISPLAY="" xvfb-run -a herdr-app check mods/herdr-inbox
./scripts/sandbox up
```

Input automation (`./scripts/sandbox click` / `type`) requires `HERDR_APP_REF` pointing to a local `herdr-app` checkout (for example `HERDR_APP_REF=/path/to/herdr-app ./scripts/sandbox click 100 100`).

## License

[MIT](LICENSE)
