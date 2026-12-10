# Optional `herdr-file-viewer` integration (`dock-main` + `viewer-pane`)

`openui-dashboard` works standalone on Herdr's default `main` layout (via the floating window and the command palette entry *"Inbox: open this space's pages"*).

If you use `herdr-file-viewer`'s `dock-main` layout, these two small edits add:

1. **Optional Inbox sidebar block** in `dock-main.json` (between Spaces and Agents). The block starts `"hidden": true`, while the layout switch defaults `"default": true`: when `openui-dashboard` is installed, Herdr applies the switch's `"on"` state and shows Inbox; when `openui-dashboard` is not installed, `dock-main` still loads cleanly with zero errors.
2. **"Open agent page beside" hover icon** in `viewer-pane/main.js` (right next to *"Open viewer beside"*), shown on local terminal panes that don't already have a `openui-dashboard` pane in the same tab.

## 1. `dock-main.json`

Add the `inbox` switch inside the root `"options"` object:

```json
"options": {
  "...existing options...": {},
  "inbox": {
    "kind": "switch",
    "label": "Inbox",
    "description": "Show agent pages in the sidebar (requires openui-dashboard mod).",
    "default": true,
    "set": {
      "on": { "inbox": { "hidden": false } },
      "off": { "inbox": { "hidden": true } }
    }
  }
}
```

Insert the `inbox` block in `sidebar-lists`'s `"children"` array between `spaces` and `agents`:

```json
{ "id": "spaces", "...": "..." },
{
  "id": "inbox",
  "type": "block",
  "hidden": true,
  "content": { "mod": "openui-dashboard", "props": { "mode": "sidebar" } }
},
{ "id": "agents", "...": "..." }
```

## 2. `viewer-pane/main.js`

Add this method on the `Pane` class (`run` is already imported from `"herdr"`; `pane` is the pane ID, `p` is the pane record from `panes()`, and `p.terminal.includes("/")` skips remote `<machine>/<tid>` terminals):

```js
  inboxBeside(pane, p) {
    if (!p?.terminal || p.terminal.includes("/")) return;
    run("pane.split", {
      direction: "right",
      pane,
      mod: "openui-dashboard",
      props: { mode: "page", page: p.terminal, split: true },
    });
  }
```

Inside `Pane.render()`'s `.when(this.hovered, ...)` chain, right before the existing `ph-v-${pane}` ("Open viewer beside") button (`all` is the existing list of panes in that method; `t` and `svg` are already in scope):

```js
        .when(
          Boolean(
            p.terminal &&
            !p.terminal.includes("/") &&
            !all.some(o => o.tab === p.tab && o.mod === "openui-dashboard")
          ),
          el => el.child(
            div()
              .id(`ph-i-${pane}`)
              .p(3)
              .rounded(4)
              .text_color(t.dim)
              .tooltip("Open agent page beside")
              .hover(s => s.bg(t.hover).text_color(t.foreground))
              .on_click((_e, cx) => { cx.stop_propagation(); this.inboxBeside(pane, p); })
              .child(svg("mods/openui-dashboard/icons/inbox.svg").size(14))
          )
        )
```
