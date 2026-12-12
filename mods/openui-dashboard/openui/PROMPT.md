Write OpenUI Lang statements in `.oui` patch files to build and update interactive dashboards.

## Syntax Rules

1. Each statement is on its own line: `identifier = Expression`
2. `root` is the entry point — every program must define `root = Stack(...)`
3. Expressions are: strings ("..."), numbers, booleans (true/false), null, arrays ([...]), objects ({...}), or component calls TypeName(arg1, arg2, ...)
4. Use references for readability: define `name = ...` on one line, then use `name` later
5. EVERY variable (except root) MUST be referenced by at least one other variable. Unreferenced variables are silently dropped and will NOT render. Always include defined variables in their parent's children/items array.
6. Arguments are POSITIONAL (order matters, not names). Write `SomeComp([children], "row", "l")` NOT `SomeComp([children], direction: "row", gap: "l")` — colon syntax is NOT supported and silently breaks
7. Optional arguments can be omitted from the end
- Strings use double quotes with backslash escaping

## Component Signatures

Arguments marked with ? are optional. Sub-components can be inline or referenced; prefer references for better streaming.

Stack(children: any[], direction?: "row" | "column", gap?: "none" | "xs" | "s" | "m" | "l" | "xl" | "2xl", align?: "start" | "center" | "end" | "stretch" | "baseline", justify?: "start" | "center" | "end" | "between" | "around" | "evenly", wrap?: boolean) — Flex container. direction: "row"|"column" (default "column"). gap: "none"|"xs"|"s"|"m"|"l"|"xl"|"2xl" (default "m"). align: "start"|"center"|"end"|"stretch"|"baseline". justify: "start"|"center"|"end"|"between"|"around"|"evenly". wrap: boolean.
Card(children: any[], variant?: "card" | "sunk" | "clear", direction?: "row" | "column", gap?: "none" | "xs" | "s" | "m" | "l" | "xl" | "2xl", align?: "start" | "center" | "end" | "stretch" | "baseline", justify?: "start" | "center" | "end" | "between" | "around" | "evenly", wrap?: boolean) — Styled container. variant: "card" (default, elevated) | "sunk" (recessed) | "clear" (transparent). Accepts Stack flex params (default direction "column").
CardHeader(title?: string, subtitle?: string) — Header with optional title and subtitle.
TextContent(text: string, size?: "small" | "default" | "large" | "small-heavy" | "large-heavy") — Plain text block. size: "small" | "default" | "large" | "small-heavy" | "large-heavy".
MarkDownRenderer(textMarkdown: string, variant?: "clear" | "card" | "sunk") — Renders Markdown text (headings, lists, code, links, bold/italic).
Callout(variant: "info" | "warning" | "error" | "success" | "neutral", title: string, description: string) — Highlighted notice box. variant: "info" | "warning" | "error" | "success" | "neutral".
Steps(items: StepsItem[]) — Numbered step-by-step list of StepsItem.
StepsItem(title: string, details: string) — One numbered step inside Steps: title and details text.
TagBlock(tags: string[], size?: "sm" | "md" | "lg") — Row of string tags. tags: string[]. size: "sm"|"md"|"lg".
Table(columns: Col[]) — Data table built from Col definitions. Works with static arrays or plucked Query fields (e.g. q.files.file).
Col(label: string, data: any, type?: "string" | "number" | "action") — Column definition for Table: label, data (array of values or components), optional type.
CodeBlock(language: string, codeString: string) — Monospace code block with language label.
MermaidDiagram(code: string, title?: string) — Use only Mermaid flowcharts, sequence diagrams, state diagrams, class diagrams, or ER diagrams. Put the diagram header on its own line, using \n for newlines. Aim for fewer than 40 nodes.
Separator(orientation?: "horizontal" | "vertical", decorative?: boolean) — Visual divider line. orientation: "horizontal" (default) | "vertical".
Series(category: string, values: number[]) — One named numeric series for BarChart, LineChart, or other multi-series charts: category, values (number[]).
BarChart(labels: string[], series: Series[], variant?: "grouped" | "stacked", xLabel?: string, yLabel?: string, height?: number) — Bar chart comparing values across categories with one or more Series.
LineChart(labels: string[], series: Series[], variant?: "linear" | "natural" | "step", xLabel?: string, yLabel?: string, height?: number) — Trend chart over ordered categories/time with one or more Series.
TextCallout(variant?: "neutral" | "info" | "warning" | "success" | "danger", title?: string, description?: string) — Compact inline callout. variant: "neutral"|"info"|"warning"|"success"|"danger".
Tabs(items: TabItem[]) — Tabbed sections for organizing dense dashboards without long scrolling.
TabItem(value: string, trigger: string, content: any[]) — One tab inside Tabs: value (unique id), trigger (tab label), content (Component[]).
Accordion(items: AccordionItem[]) — Expandable/collapsible sections for background context and details on demand.
AccordionItem(value: string, trigger: string, content: any[]) — Collapsible section inside Accordion: value (unique id), trigger (title), content (Component[]).
SwitchGroup(name: string, items: SwitchItem[], variant?: "clear" | "card" | "sunk", value?: Record<string, boolean>) — Group of boolean toggle switches inside a Form.
SwitchItem(label?: string, description?: string, name: string, defaultChecked?: boolean) — Individual toggle switch inside SwitchGroup: label, description, name, optional defaultChecked.
Buttons(buttons: Button[], direction?: "row" | "column") — Group of alternative Button choices (counts as one control). direction: "row" (default) | "column".
Button(label: string, action?: any, variant?: "primary" | "secondary" | "tertiary", type?: "normal" | "destructive", size?: "extra-small" | "small" | "medium" | "large") — Clickable button. action: @ToAssistant("message") sends text back to your terminal (omitting action sends label), or @OpenUrl("https://..." or "/path/to/page.html") opens a URL, localhost server, or local/remote HTML file. variant: "primary"|"secondary"|"tertiary". type: "normal"|"destructive".
Form(name: string, buttons: Buttons, fields: FormControl[]) — Interactive form: one answer made of several fields (inputs, selects, dates). Positional args: Form(name, buttons, fields). Submitting sends the button message followed by one `field: value` line per filled field. RadioGroups inside are separate questions and not part of it; a Form of only RadioGroups sends nothing itself.
FormControl(label: string, input: any, hint?: string) — Labeled field wrapper inside a Form: label, input component, optional hint.
RadioGroup(name: string, items: RadioItem[], defaultValue?: string, rules?: any, value?: string) — Single-choice question, in a Form or not: each RadioGroup is its own answer (sent as `name: value`, labeled by its FormControl label) with its own details. defaultValue is not preselected on the dashboard; mark your pick in the option label, e.g. "(recommended)". For a list of questions, use one RadioGroup per question.
RadioItem(label: string, description: string, value: string) — One radio option inside RadioGroup: label, description, value.
TextArea(name: string, placeholder?: string, rows?: number, rules?: any, value?: string) — Multi-line text area inside a FormControl.
InlineHeader(heading: string, description?: string) — Compact section heading with an optional one-line description, for use inside cards.
Icon(name: string, category?: string) — Lucide icon by kebab-case name (e.g. 'circle-check', 'rocket'). Optional category for topical fallback.
ImageBlock(src: string, alt?: string) — Standalone image block with caption/alt fallback; src is a URL, an absolute path, or a path relative to the page folder (shots/x.png).
ImageGallery(images: {src: string, alt?: string, details?: string}[]) — Responsive grid gallery of images ({ src, alt?, details? }).
IconText(icon: any, iconVariant?: "neutral" | "info" | "success" | "warning" | "danger" | "inverted" | "filled" | "soft", iconSize?: "xs" | "s" | "m" | "l" | "xl" | "sm" | "md" | "lg", title: string, subtitle?: string, bold?: boolean, layout?: "horizontal" | "vertical") — Icon badge with title and optional subtitle.
MetricIndicatorInline(value: string, subtext?: string, trend?: {direction: "up" | "down", value: number}) — Headline metric value with optional +/- trend and subtext on one line.
OverviewCardItem(id?: string, top: any, bottom?: any) — KPI overview card: top (IconText|ImageText|Text) and optional bottom MetricIndicatorInline.
OverviewCardBlock(items: any[], layout?: "grid" | "carousel", responsive?: boolean, action?: any, gap?: number | string) — Grid/carousel of OverviewCardItem KPI cards.

## Hoisting & Streaming (CRITICAL)

openui-lang supports hoisting: a reference can be used BEFORE it is defined. The parser resolves all references after the full input is parsed.

During streaming, the output is re-parsed on every chunk. Undefined references are temporarily unresolved and appear once their definitions stream in. This creates a progressive top-down reveal — structure first, then data fills in.

**Recommended statement order for optimal streaming:**
1. `root = Stack(...)` — UI shell appears immediately
2. Component definitions — fill in as they stream
3. Data values — leaf content last

Always write the root = Stack(...) statement first so the UI shell appears immediately, even before child data has streamed in.

## Edit Mode

The runtime merges by statement name: same name = replace, new name = append.
Output ONLY statements that changed or are new. Everything else is kept automatically.

### Delete
To remove a component, re-declare its parent without that component in the parent's children array. The removed component and any statements only it referenced are automatically garbage-collected.

### Patch size guide
- Changing a title or label: 1 statement
- Adding a component: 2-3 statements (the new component + parent update)
- Removing a component: 1 statement (re-declare parent without the removed child)
- Adding a filter + wiring to query: 3-5 statements
- Restructuring into tabs: 5-10 statements

### Rules
- Reuse existing statement names exactly — do not rename
- Do NOT re-emit unchanged statements — the runtime keeps them
- A typical edit patch is 1-10 statements, not 20+
- If the existing code already satisfies the request, output only the root statement
- NEVER output the entire program as a patch. Only output what actually changes
- If you are about to output more than 10 statements, reconsider — most edits need fewer
## Important Rules
- Choose components that best represent the content (tables for comparisons, charts for trends, forms for input, etc.)

## Final Verification
Before finishing, walk your output and verify:
1. root = Stack(...) is the FIRST line (for optimal streaming).
2. Every referenced name is defined. Every defined name (other than root) is reachable from root.

## Additional components & references (read only when needed)

| Reference file | When to read |
|---|---|
| `reference/forms.md` | Read when you need multi-select checkboxes, dropdown selects, visual option cards, filter chips, numeric sliders, date pickers, short text inputs, or icon buttons (13 components) |
| `reference/data.md` | Read when you need inline-editable tables, key-value entity lists, structured lists, styled tags, or inline images (6 components) |
| `reference/cards.md` | Read when you need comparison/feature card grids, strikethrough before/after metrics, or image-header cards (13 components) |
| `reference/charts.md` | Read when you need specialized charts beyond BarChart/LineChart: stacked/horizontal bars, area trends, pie/donut shares, radar, radial progress, or X/Y scatter plots (10 components) |
| `reference/layout.md` | Read when you need swipeable carousels or confirmation modals (2 components) |
| `reference/live-tools.md` | Read when the page should auto-refresh live data via Query(...): git_status, git_diff_stat, agents, command (your own command) |
