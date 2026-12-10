# herdr-inbox Reference — Headers, Tabs, Accordions, Carousels, Modals & Live Queries

> Generated via `@openuidev/lang-core` from `library.js` + `config.json`.

## Live read-only `Query` tools

Interval is in seconds (clamped >= 5s; paused when hidden; off when ended).

| Tool | Args | Returns |
|---|---|---|
| `git_status` | `{}` | `{ branch, ahead, behind, clean, count, files: [{ path, status }] }` |
| `git_diff_stat` | `{}` | `{ files: [{ file, added, removed }], count, totalAdded, totalRemoved }` |
| `agents` | `{}` | `{ rows: [{ address, name, space, status, age }], count }` |

```
diff = Query("git_diff_stat", {}, { files: [] }, 5)
tbl = Table([Col("File", diff.files.file), Col("+", diff.files.added, "number"), Col("-", diff.files.removed, "number")])
```

## Component Signatures

Arguments marked with ? are optional. Sub-components can be inline or referenced; prefer references for better streaming.

Tabs(items: TabItem[]) — Tabbed sections for organizing dense dashboards without long scrolling.
TabItem(value: string, trigger: string, content: any[]) — One tab inside Tabs: value (unique id), trigger (tab label), content (Component[]).
Accordion(items: AccordionItem[]) — Expandable/collapsible sections for background context and details on demand.
AccordionItem(value: string, trigger: string, content: any[]) — Collapsible section inside Accordion: value (unique id), trigger (title), content (Component[]).
InlineHeader(heading: string, description?: string) — Compact section heading with an optional one-line description, for use inside cards.
Modal(title: string, open?: any, children: any[], size?: "sm" | "md" | "lg") — Modal dialog. open is a boolean/$variable; children render inside the modal panel.
Carousel(children: any[][], variant?: "card" | "sunk") — Horizontal scrollable carousel of slide arrays.
