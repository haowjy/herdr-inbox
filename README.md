# herdr-inbox

**Native, agent-designed dashboards inside [Herdr](https://herdr.dev) — built with [OpenUI Lang](https://openui.com).**

![herdr-inbox preview](preview.png)

> Note: `meridian inbox` is for messages waiting on an agent session; `herdr-inbox` is for the person — a living dashboard of what your agents are doing and what they need you to answer.

## Why

When you run several coding agents in terminals, status and open decisions get buried in walls of chat prose — *"Still waiting on X, plus your yes on Y and Z"* tacked onto the end of a 15-line reply, forcing you to scroll back or ask *"wait, did we enable X?"*

**herdr-inbox** replaces that chat back-and-forth with a **living native UI page per agent** that the agent itself designs, writes, and patches in place:

- **Free-form, agent-designed dashboards:** The mod has no fixed layout and no content rules. Each agent renders whatever its own skills lead it to — current state, live git diffs, progress steps, decision cards, or multi-field forms — as native GPU-accelerated GPUI inside Herdr.
- **Small live patches, not full rewrites:** Built on `@openuidev/lang-core` Edit Mode (`mergeStatements`). Agents drop small `.oui` patch files (1–10 lines); each patch merges and redraws immediately with changed parts highlighted.
- **Native answers straight back to the agent:** Clicking a button or submitting a form sends your answer directly into that agent's terminal via `hc send`. Single-control pages send on one click; multi-control pages stage your choices and send them together in one batch (with a notice when waking a long-idle session).
- **Live read-only data:** Pages can declare reactive `Query` statements (`git_status`, `git_diff_stat`, `agents`) that refresh automatically on `cx.timer` (clamped ≥ 5s, paused when hidden, off when the agent ends).
- **Zero server, zero API key, works with any terminal agent:** Tested with Claude Code and Codex. Just drop files into a folder.

Other agent-question inboxes give you a fixed notification feed or text prompt queue. Here the agent draws the actual UI — option cards with a recommendation, forms, tables, live git diffs — natively inside Herdr, and your answer lands straight in that agent's terminal.

## Install

1. Copy `mods/herdr-inbox/` into your Herdr app home (`~/.config/herdr-app/mods/herdr-inbox/`).
2. Verify it loads cleanly:
   ```sh
   herdr-app check ~/.config/herdr-app/mods/herdr-inbox
   ```
3. Open it from Herdr's command palette (`Ctrl+Shift+P` → **"Inbox: open this space's pages"**) on the default `main` layout, or add the optional sidebar block + pane hover button to `herdr-file-viewer`'s `dock-main` layout (see [patches/herdr-file-viewer/README.md](patches/herdr-file-viewer/README.md)).
4. Give your coding agent [examples/herdr-inbox/SKILL.md](examples/herdr-inbox/SKILL.md) — a minimal skill that checks for `HC_TERMINAL_ID` + `mods/herdr-inbox/SKILL.md`, reads the generated OpenUI system prompt, and tells the agent to maintain a live dashboard of current state and questions for you.
5. *(Optional)* Customize which OpenUI component groups, individual components, or live `Query` tools agents can use in [mods/herdr-inbox/config.json](mods/herdr-inbox/config.json), then run `npm run manual` to regenerate `mods/herdr-inbox/SKILL.md`.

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
   +--- click / form submit ---> deliver(page, text)                   +--- read-only tools
                                  = hc send <terminal> "..."                (git_status, git_diff_stat, agents)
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

## Development

```sh
npm install
npm run build   # bundles mods/herdr-inbox/lang-core.js and generates mods/herdr-inbox/SKILL.md
```

Run headless checks and private sandbox tests (never touches `~/.config/herdr-app`):

```sh
WAYLAND_DISPLAY="" xvfb-run -a herdr-app check mods/herdr-inbox
./scripts/sandbox up
```

## License

MIT
