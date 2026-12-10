# herdr-inbox Reference — KPI & Rich Card Blocks

> Generated via `@openuidev/lang-core` from `library.js` + `config.json`.

## Component Signatures

Arguments marked with ? are optional. Sub-components can be inline or referenced; prefer references for better streaming.

Text(variant?: "text" | "number", value: string, subtext?: string, subtextVariant?: "text" | "number" | "metric", size?: "xs" | "sm" | "md" | "lg") — Plain text line with optional subtext; subtextVariant "metric" colors +/- green/red.
BoldText(variant?: "text" | "number", value: string, subtext?: string, subtextVariant?: "text" | "number" | "metric", size?: "xs" | "sm" | "md" | "lg") — Bold text line with optional subtext; subtextVariant "metric" colors +/- green/red.
IconText(icon: any, iconVariant?: "neutral" | "info" | "success" | "warning" | "danger" | "inverted" | "filled" | "soft", iconSize?: "xs" | "s" | "m" | "l" | "xl" | "sm" | "md" | "lg", title: string, subtitle?: string, bold?: boolean, layout?: "horizontal" | "vertical") — Icon badge with title and optional subtitle.
ImageText(src: string, alt?: string, title: string, subtitle?: string, bold?: boolean, layout?: "horizontal" | "vertical", imageSize?: number) — Square thumbnail/avatar with title and optional subtitle.
ImageTextLarge(src: string, alt?: string, title: string, subtitle?: string, bold?: boolean) — Banner image above bold title and optional subtitle.
MetricIndicatorInline(value: string, subtext?: string, trend?: {direction: "up" | "down", value: number}) — Headline metric value with optional +/- trend and subtext on one line.
MetricIndicatorWithStrikethrough(value: string, subtext?: string, previousValue?: string, trend?: {direction: "up" | "down", value: number}) — Headline metric value with optional struck-through previousValue, trend, and subtext.
SnippetCardItem(id?: string, lhs: any, rhs?: any) — Row-style snippet card: lhs (IconText|ImageText) and optional rhs (Text|BoldText).
SnippetCardBlock(items: any[], layout?: "grid", responsive?: boolean, action?: any, gap?: number | string) — Grid of SnippetCardItem key/value fact cards.
OverviewCardItem(id?: string, top: any, bottom?: any) — KPI overview card: top (IconText|ImageText|Text) and optional bottom MetricIndicatorInline.
OverviewCardBlock(items: any[], layout?: "grid" | "carousel", responsive?: boolean, action?: any, gap?: number | string) — Grid/carousel of OverviewCardItem KPI cards.
ContextCardItem(id?: string, title: string | any, body?: string, bgColor?: "gray", bgImageSrc?: string, bgImageAlt?: string) — Summary card with title (string|Tag), optional markdown body, and optional tint/background.
ContextCardBlock(items: any[], layout?: "grid" | "carousel", responsive?: boolean, action?: any, gap?: number | string) — Grid/carousel of ContextCardItem summary cards.
CompositeCardItem(id?: string, header?: any, body?: any[], footer?: {price?: any, button?: any}) — Rich card with optional header, body array (text/metrics/charts/lists/tags), and optional price/button footer.
CompositeCardBlock(items: any[], layout?: "grid" | "carousel", responsive?: boolean, action?: any, gap?: number | string) — Grid/carousel of CompositeCardItem cards.
VisualCardItem(body: any, id?: string, bgImageSrc?: string, tag?: any, bgImageAlt?: string) — Visual card with BoldText body, optional Tag, and optional background image.
VisualCardBlock(items: any[], layout?: "grid" | "carousel", responsive?: boolean, action?: any, gap?: number | string) — Grid/carousel of VisualCardItem cards.
