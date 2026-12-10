# Optional `herdr-file-viewer` integration (`dock-main` + `viewer-pane`)

`herdr-inbox` works standalone on herdr's default `main` layout (via the floating
window and the command palette entry *"Inbox: open this space's pages"*).

For users running `herdr-file-viewer`'s `dock-main` layout, these two small
changes add:

1. **Optional Inbox sidebar block** in `dock-main.json` (between Spaces and
   Agents). Because it is hidden behind a layout switch option, `dock-main`
   continues to load cleanly with zero errors when `herdr-inbox` is not installed.
2. **"Open agent page beside" hover icon** in `viewer-pane/main.js` (right next
   to *"Open viewer beside"*), shown on local terminal panes that don't already
   have a `herdr-inbox` pane in the same tab.

## 1. `dock-main.json`

Add the `inbox` switch under root `"options"`:

```json
"inbox": {
  "kind": "switch",
  "label": "Inbox",
  "description": "Show agent pages in the sidebar (requires herdr-inbox mod).",
  "default": true,
  "set": {
    "on": { "inbox": { "hidden": false } },
    "off": { "inbox": { "hidden": true } }
  }
}
```

Insert the optional `inbox` block in `sidebar-lists` between `spaces` and `agents`:

```json
{
  "id": "inbox",
  "type": "block",
  "hidden": true,
  "content": { "mod": "herdr-inbox", "props": { "mode": "sidebar" } }
}
```

## 2. `viewer-pane/main.js`

Add the helper method on `Pane`:

```js
  inboxBeside(pane, p) {
    if (!p?.terminal || p.terminal.includes("/")) return;
    run("pane.split", {
      direction: "right",
      pane,
      mod: "herdr-inbox",
      props: { mode: "page", page: p.terminal, split: true },
    });
  }
```

And add the hover icon inside `.when(this.hovered, ...)` right before `ph-v-${pane}`:

```js
        .when(
          Boolean(
            p.terminal &&
            !p.terminal.includes("/") &&
            !all.some(o => o.tab === p.tab && o.mod === "herdr-inbox")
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
              .child(svg("mods/herdr-inbox/icons/inbox.svg").size(14))
          )
        )
```
