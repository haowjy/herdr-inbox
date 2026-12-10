# herdr-inbox

**Native, agent-designed dashboards inside [Herdr](https://herdr.dev) — built with [OpenUI Lang](https://openui.com).**

![herdr-inbox preview](preview.png)

> Note: `meridian inbox` is for messages waiting on an agent session; `herdr-inbox` is for the person — a living dashboard of what your agents are doing and what they need you to answer.

## Why

When you run several coding agents in terminals, status and open decisions get buried in walls of chat prose — *"Still waiting on X, plus your yes on Y and Z"* tacked onto the end of a 15-line reply, forcing you to scroll back or ask *"wait, did we enable X?"*

**herdr-inbox** replaces that chat back-and-forth with a **living native UI page per agent** that the agent itself designs, writes, and patches in place:

- **Free-form, agent-designed dashboards:** The mod has no fixed layout and no content rules. Each agent renders whatever its own skills lead it to — current state, live git diffs, progress steps, decision cards, or multi-field forms — as native GPU-accelerated GPUI inside Herdr.
- **Small live patches, not full rewrites:** Built on `@openuidev/lang-core` Edit Mode (`mergeStatements`). Agents drop small `.oui` patch files (1–10 lines); each patch merges and redraws immediately with changed parts highlighted.
- **Native answers straight back to the agent:** Clicking buttons or editing form fields stages your answers in the floating bottom composer alongside any extra context or questions you type. Clicking **Send** pastes the combined `[herdr-inbox dashboard: <pageDir>]` bundle straight into that agent's terminal **without pressing Enter** and jumps you to the agent, so you can review or add a quick note before submitting (with a **Copy** fallback and an idle-gap notice on long-idle sessions).
- **Live read-only data:** Pages can declare reactive `Query` statements (`git_status`, `git_diff_stat`, `agents`) that refresh automatically on `cx.timer` (clamped ≥ 5s, paused when hidden, off when the agent ends).
- **No Herdr? Standalone web fallback included:** Run `npm run serve` (`node bin/herdr-inbox-serve.mjs`) to watch the exact same `.oui` patch folders, render a core subset of live dashboards in your browser, and copy `[herdr-inbox dashboard: <pageDir>]` answers into any terminal agent.

Other agent-question inboxes give you a fixed notification feed or text prompt queue. Here the agent draws the actual UI — option cards with a recommendation, forms, tables, live git diffs — natively inside Herdr, and your answer lands straight in that agent's terminal.

## Install

1. Copy `mods/herdr-inbox/` into your Herdr app home (`~/.config/herdr-app/mods/herdr-inbox/`). It ships pre-built (`lang-core.js`, `openui-herdr-js/`, and `openui/PROMPT.md` + `reference/*.md`), so no `npm install` or build step is needed.
2. Verify it loads cleanly:
   ```sh
   herdr-app check ~/.config/herdr-app/mods/herdr-inbox
   ```
3. Open it from Herdr's command palette (`Ctrl+Shift+P` → **"Inbox: open this space's pages"**) on the default `main` layout, or add the optional sidebar block + pane hover button to `herdr-file-viewer`'s `dock-main` layout (see [patches/herdr-file-viewer/README.md](patches/herdr-file-viewer/README.md)).
4. Install the bundled agent skill [skills/herdr-inbox/SKILL.md](skills/herdr-inbox/SKILL.md) (via `npx skills add <owner/repo>` or `meridian mars add`) — a hand-written skill that teaches your agent the Herdr/standalone patch contract and points to the mod's generated progressive OpenUI Lang prompt (`mods/herdr-inbox/openui/PROMPT.md` + `reference/*.md`).
5. *(Optional)* Customize your per-user components, arbitrary reference groups, or live `Query` tools in `~/.config/herdr-app/mods/herdr-inbox/config.json`, then regenerate your prompt with `npm run prompt -- --mod-dir ~/.config/herdr-app/mods/herdr-inbox` (or run `npm run config:reset` to restore defaults).

> **Sandboxed agents:** Agents running in strict workspace-only sandboxes (e.g. Codex `workspace-write`) need read/write access to `~/.config/herdr-app` (Herdr mode) or `~/.herdr-inbox` (standalone mode). In standalone mode, you can also keep pages inside the repo with `HERDR_INBOX_DIR=./.herdr-inbox/pages` and `npm run serve -- --dir ./.herdr-inbox/pages`.

## Standalone fallback (no Herdr)

If you don't use Herdr, you can run the included zero-dependency local web server against the exact same `.oui` patch format:

```sh
npm run serve   # or: node bin/herdr-inbox-serve.mjs --dir ~/.herdr-inbox/pages --port 4173
```

Open `http://127.0.0.1:4173` — it watches `<pages-dir>/<session>/patches/*.oui`, merges and validates patches with the same `@openuidev/lang-core` schema, live-reloads over SSE, renders a core component subset (unknown components show `[Name]`), and gives you a **Copy answers** bar that copies `[herdr-inbox dashboard: <pageDir>]` answers to paste into any coding agent.

## How it works

```
agent (any) --writes patch--> data/pages/<terminal>/patches/*.oui
                                        |
                                   watchFolder
                                        v
                          coordinator: mergeStatements -> page.oui
                                        |
                                        v
person <--- sidebar inbox / tab / split <--- GPUI renderer <--- lang-core runtime
   |                                                                   ^
   +--- click / form submit ---> deliver(page, text, cx)               +--- read-only tools
                                  = agent.focus + terminal.paste            (git_status, git_diff_stat, agents)
                                    (no Enter, prefixed [herdr-inbox dashboard: <pageDir>])
```

### Store layout

Under `${HERDR_APP_HOME:-~/.config/herdr-app}/data/pages/<HC_TERMINAL_ID>/`:

| File | Owner | Purpose |
|---|---|---|
| `patches/<time>-<word>.oui` | Agent | Drop one new file per patch; applied in name order and deleted |
| `page.oui` | Mod | Merged OpenUI Lang program as it currently stands |
| `error.txt` | Mod | Written when a patch is rejected (parser errors, unresolved refs, component signatures); removed on success |
| `rejected/` | Mod | Rejected patch files moved here; previous good page stays intact |
| `answers.jsonl` | Mod | Append-only log of sent answers (`{statement, place, hash, message, at}`) |
| `meta.json` | Mod | Page metadata (`terminal`, `space`, `space_name`, `agent`, `started`, `ended`) |

## Packages

- [`packages/openui-herdr-js`](packages/openui-herdr-js/README.md) — reusable native GPUI renderer and 82-component OpenUI library for Herdr mods (full parity with `@openuidev/react-ui`).
- [`packages/openui-progressive-prompt`](packages/openui-progressive-prompt/README.md) — standalone, zero-dependency progressive OpenUI Lang prompt generator that splits any `@openuidev/lang-core` library into a compact core prompt + on-demand `reference/*.md` files.

## Development

```sh
npm install
npm run build         # bundles lang-core.js, syncs openui-herdr-js, and generates openui/PROMPT.md + reference/*.md
npm test              # exercises all 82 OpenUI components, patch merging, controls, and progressive prompt generation
npm run config:reset  # resets mods/herdr-inbox/config.json to defaults and regenerates prompts
```

Run headless checks and private sandbox tests (never touches `~/.config/herdr-app`; input automation in `./scripts/sandbox click|type` needs `HERDR_APP_REF` pointing to a `herdr-app` checkout):

```sh
WAYLAND_DISPLAY="" xvfb-run -a herdr-app check mods/herdr-inbox
./scripts/sandbox up
```

## License

MIT
