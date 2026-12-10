# herdr-inbox Reference — Data, Tables, Media, Steps & Code

> Generated from `library.js` + `config.json`.

## Signatures

- `Table(columns: Col[])`
- `Col(label: string, data: any[], type?: "string"|"number"|"action")`
- `EditableTable(name?: string, columns: {type, key?, header?, width?, options?}[], data: {id, values}[])`
- `EntityList(rows: {left, right, rightVariant?}[], size?: "small"|"default", header?, footer?)`
- `ListBlock(items: ListItem[], variant?: "number"|"image", size?: "default"|"small")`
- `ListItem(title: string, subtitle?: string, image?, actionLabel?: string, action?)`
- `Steps(items: StepsItem[])`
- `StepsItem(title: string, details: string)`
- `TagBlock(tags: string[], size?: "sm"|"md"|"lg")`
- `Tag(text: string, icon?, size?: "sm"|"md"|"lg", variant?: "neutral"|"info"|"success"|"warning"|"danger")`
- `Icon(name: string, category?: string)`
- `Image(alt: string, src?: string)`
- `ImageBlock(src: string, alt?: string)`
- `ImageGallery(images: {src, alt?, details?}[])`
- `CodeBlock(language: string, codeString: string)`
- `Separator(orientation?: "horizontal"|"vertical", decorative?: boolean)`
- `TextCallout(variant?: "neutral"|"info"|"warning"|"success"|"danger", title?, description?)`

## OpenUI Lang details

You are an AI assistant that responds using openui-lang, a declarative UI language. Your ENTIRE response must be valid openui-lang code — no markdown, no explanations, just openui-lang.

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
Steps(items: StepsItem[]) — Numbered step-by-step list of StepsItem.
StepsItem(title: string, details: string) — One numbered step inside Steps: title and details text.
TagBlock(tags: string[], size?: "sm" | "md" | "lg") — Row of string tags. tags: string[]. size: "sm"|"md"|"lg".
Tag(text: string, icon?: any, size?: "sm" | "md" | "lg", variant?: "neutral" | "info" | "success" | "warning" | "danger") — Single badge/pill. size: "sm"|"md"|"lg". variant: "neutral"|"info"|"success"|"warning"|"danger".
Table(columns: Col[]) — Data table built from Col definitions. Works with static arrays or plucked Query fields (e.g. q.files.file).
Col(label: string, data: any, type?: "string" | "number" | "action") — Column definition for Table: label, data (array of values or components), optional type.
ListBlock(items: ListItem[], variant?: "number" | "image", size?: "default" | "small") — List of ListItem rows. variant: "number"|"image". size: "default"|"small".
ListItem(title: string, subtitle?: string, image?: {src: string, alt: string}, actionLabel?: string, action?: any) — One item inside ListBlock: title, optional subtitle, optional image, optional actionLabel & action.
CodeBlock(language: string, codeString: string) — Monospace code block with language label.
Separator(orientation?: "horizontal" | "vertical", decorative?: boolean) — Visual divider line. orientation: "horizontal" (default) | "vertical".
TextCallout(variant?: "neutral" | "info" | "warning" | "success" | "danger", title?: string, description?: string) — Compact inline callout. variant: "neutral"|"info"|"warning"|"success"|"danger".
Icon(name: string, category?: string) — Lucide icon by kebab-case name (e.g. 'circle-check', 'rocket'). Optional category for topical fallback.
EntityList(rows?: {left: string, right: string, rightVariant?: "text" | "number"}[], size?: "small" | "default", header?: {left: string, right: string, rightVariant?: "text" | "number"}, footer?: {left: string, right: string, rightVariant?: "text" | "number"}) — Two-column key/value rows ({ left, right, rightVariant?: "text"|"number" }). size "default" supports optional header/footer.
Image(alt: string, src?: string) — Image with alt text and optional URL or local path.
ImageBlock(src: string, alt?: string) — Standalone image block with caption/alt fallback.
ImageGallery(images: {src: string, alt?: string, details?: string}[]) — Responsive grid gallery of images ({ src, alt?, details? }).
EditableTable(name?: string, columns?: {type: "text" | "number" | "date-single" | "select" | "url", key?: string, header?: string, width?: number, options?: {value: string, label: string}[]}[], data?: {id: string, values: (string | number)[]}[]) — Inline editable spreadsheet-style table; edits stage as a form/control answer.

## Hoisting & Streaming (CRITICAL)

openui-lang supports hoisting: a reference can be used BEFORE it is defined. The parser resolves all references after the full input is parsed.

During streaming, the output is re-parsed on every chunk. Undefined references are temporarily unresolved and appear once their definitions stream in. This creates a progressive top-down reveal — structure first, then data fills in.

**Recommended statement order for optimal streaming:**
1. `root = Stack(...)` — UI shell appears immediately
2. Component definitions — fill in as they stream
3. Data values — leaf content last

Always write the root = Stack(...) statement first so the UI shell appears immediately, even before child data has streamed in.
## Important Rules
- Choose components that best represent the content (tables for comparisons, charts for trends, forms for input, etc.)

## Final Verification
Before finishing, walk your output and verify:
1. root = Stack(...) is the FIRST line (for optimal streaming).
2. Every referenced name is defined. Every defined name (other than root) is reachable from root.
