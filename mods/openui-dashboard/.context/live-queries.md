# Live queries

A page's `Query` calls one of three kinds of tool:

- a built-in (`git_status`, `git_diff_stat`, `agents`)
- a command named in `config.json` `liveTools`
- `command`, with an argv the agent wrote on its page

The owner chose to offer both kinds of command: named ones for users who define their own panels, and agent-written ones so an agent can show what it needs. `RECIPE.md` and the generated agent reference `openui/reference/live-tools.md` give the syntax and config keys. This page covers why the code is shaped the way it is. The code is in `coordinator.js` (`buildPageTools`, `showPage`, `ensurePageRuntime`, `describePageCommands`) and the header pill in `main.js`.

## Trust model

An agent can already run anything in its own terminal, so a command it writes on its page gives it no new power. What's new is that the command keeps running, once per interval, while someone has the page open, after the agent's turn is over. Four safeguards follow from that:

- **Visible:** the page header lists what runs.
- **Pausable:** the user can pause a page's repeating queries.
- **Switchable:** `agentCommands: false` turns off agent-written commands. Named ones keep working.
- **Fails closed:** if `config.json` fails to load, agent-written commands stay off.

Commands run through herdr `exec` with no shell, in the page's terminal folder on that terminal's machine. The reference asks agents to keep commands read-only and quick, but nothing enforces that.

## When queries run

A page's runtime exists only while an open page view shows the page and the page's agent hasn't ended. An open page view is a tab, a split pane, or the floating window with that page selected. Every query on the page, built-ins included, lives in that runtime, so the sidebar alone never runs any of them. Repeats also skip while herdr's window is hidden or the page is paused. Opening a paused page still runs each query once. Intervals are at least 5 s. A command's timeout defaults to 20 s, at most 120 s.

A tab open behind another tab still counts as showing its page, so its queries keep repeating. Herdr keeps every pane mod copy mounted in background tabs, inactive spaces and zoomed-away panes. It works out which copies are on screen (`SHOWN_COPIES` in herdr-app's `mods.rs`) but doesn't expose that to mods, and pane mods get no `pane` or `tab` prop. Issue #3 asks herdr for a visibility signal per mod copy; once one exists, `isPageShown` should check it.

Two workarounds were rejected:

- Finding the page's tab through `spaces()` and `panes()` breaks on renamed tabs and on several splits of one page.
- Detecting renders with periodic `cx.notify()` races frame timing.

When a runtime is disposed, the page keeps its last evaluated tree, so the sidebar preview still shows it, and its loading flag is cleared.

## Pause

Clicking the header label pauses or resumes a page's repeats. The label is clickable only when at least one query repeats. The pause is stored in herdr's shared store (`openui-dashboard.pausedQueries`), so it survives closing the tab and restarting herdr. It clears when the agent ends, so a later agent in the same terminal starts unpaused.

## The header list

The header lists the commands that the page's current `Query` statements run. It reads each command from the runtime's committed call (`view.queryManager.getCall`) and its interval from lang-core's `evaluate`, which `scripts/bundle-lang-core.mjs` exports for this. It filters them with the same config policy as the tools (`configuredCommands`). Each command is marked as repeating, running when its inputs change, or running once. Duplicates merge by argv.

Earlier versions recorded which commands had run, or matched commands against the page source as text. Both kept listing commands the agent had patched away: after two arguments were swapped, the header showed "2 commands". Read what runs from the runtime, not from the source.
