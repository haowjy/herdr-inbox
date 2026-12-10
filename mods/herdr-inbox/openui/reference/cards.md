# OpenUI Lang Reference — Cards

## Component Signatures

Arguments marked with ? are optional. Sub-components can be inline or referenced.

Text(variant?: "text" | "number", value: string, subtext?: string, subtextVariant?: "text" | "number" | "metric", size?: "xs" | "sm" | "md" | "lg") — Plain text line with optional subtext; subtextVariant "metric" colors +/- green/red.
BoldText(variant?: "text" | "number", value: string, subtext?: string, subtextVariant?: "text" | "number" | "metric", size?: "xs" | "sm" | "md" | "lg") — Bold text line with optional subtext; subtextVariant "metric" colors +/- green/red.
ImageText(src: string, alt?: string, title: string, subtitle?: string, bold?: boolean, layout?: "horizontal" | "vertical", imageSize?: number) — Square thumbnail/avatar with title and optional subtitle.
ImageTextLarge(src: string, alt?: string, title: string, subtitle?: string, bold?: boolean) — Banner image above bold title and optional subtitle.
MetricIndicatorWithStrikethrough(value: string, subtext?: string, previousValue?: string, trend?: {direction: "up" | "down", value: number}) — Headline metric value with optional struck-through previousValue, trend, and subtext.
SnippetCardBlock(items: any[], layout?: "grid", responsive?: boolean, action?: any, gap?: number | string) — Grid of SnippetCardItem key/value fact cards.
SnippetCardItem(id?: string, lhs: any, rhs?: any) — Row-style snippet card: lhs (IconText|ImageText) and optional rhs (Text|BoldText).
ContextCardBlock(items: any[], layout?: "grid" | "carousel", responsive?: boolean, action?: any, gap?: number | string) — Grid/carousel of ContextCardItem summary cards.
ContextCardItem(id?: string, title: string | any, body?: string, bgColor?: "gray", bgImageSrc?: string, bgImageAlt?: string) — Summary card with title (string|Tag), optional markdown body, and optional tint/background.
CompositeCardBlock(items: any[], layout?: "grid" | "carousel", responsive?: boolean, action?: any, gap?: number | string) — Grid/carousel of CompositeCardItem cards.
CompositeCardItem(id?: string, header?: any, body?: any[], footer?: {price?: any, button?: any}) — Rich card with optional header, body array (text/metrics/charts/lists/tags), and optional price/button footer.
VisualCardBlock(items: any[], layout?: "grid" | "carousel", responsive?: boolean, action?: any, gap?: number | string) — Grid/carousel of VisualCardItem cards.
VisualCardItem(body: any, id?: string, bgImageSrc?: string, tag?: any, bgImageAlt?: string) — Visual card with BoldText body, optional Tag, and optional background image.
