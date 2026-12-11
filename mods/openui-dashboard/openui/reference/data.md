# OpenUI Lang Reference — Data

## Component Signatures

Arguments marked with ? are optional. Sub-components can be inline or referenced.

EditableTable(name?: string, columns?: {type: "text" | "number" | "date-single" | "select" | "url", key?: string, header?: string, width?: number, options?: {value: string, label: string}[]}[], data?: {id: string, values: (string | number)[]}[]) — Inline editable spreadsheet-style table; edits stage as a form/control answer.
EntityList(rows?: {left: string, right: string, rightVariant?: "text" | "number"}[], size?: "small" | "default", header?: {left: string, right: string, rightVariant?: "text" | "number"}, footer?: {left: string, right: string, rightVariant?: "text" | "number"}) — Two-column key/value rows ({ left, right, rightVariant?: "text"|"number" }). size "default" supports optional header/footer.
ListBlock(items: ListItem[], variant?: "number" | "image", size?: "default" | "small") — List of ListItem rows. variant: "number"|"image". size: "default"|"small".
ListItem(title: string, subtitle?: string, image?: {src: string, alt: string}, actionLabel?: string, action?: any) — One item inside ListBlock: title, optional subtitle, optional image, optional actionLabel & action.
Tag(text: string, icon?: any, size?: "sm" | "md" | "lg", variant?: "neutral" | "info" | "success" | "warning" | "danger") — Single badge/pill. size: "sm"|"md"|"lg". variant: "neutral"|"info"|"success"|"warning"|"danger".
Image(alt: string, src?: string) — Image with alt text; src is a URL, an absolute path, or a path relative to the page folder (shots/x.png).
ImageBlock(src: string, alt?: string) — Standalone image block with caption/alt fallback; src as in Image.
ImageGallery(images: {src: string, alt?: string, details?: string}[]) — Responsive grid gallery of images ({ src, alt?, details? }).
CodeBlock(language: string, codeString: string) — Monospace code block with language label.
