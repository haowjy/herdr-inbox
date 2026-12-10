# herdr-inbox Reference — Data, Tables, Media, Steps & Code

> Generated via `@openuidev/lang-core` from `library.js` + `config.json`.

## Component Signatures

Arguments marked with ? are optional. Sub-components can be inline or referenced; prefer references for better streaming.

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
