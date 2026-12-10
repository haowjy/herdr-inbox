# herdr-inbox Reference — Charts

> Generated from `library.js` + `config.json`.

## Signatures

- `SingleStackedBarChart(labels: string[], values: number[])`
- `BarChart(labels: string[], series: Series[], variant?: "grouped"|"stacked", xLabel?, yLabel?, height?)`
- `HorizontalBarChart(labels: string[], series: Series[], variant?: "grouped"|"stacked", xLabel?, yLabel?)`
- `LineChart(labels: string[], series: Series[], variant?: "linear"|"natural"|"step", xLabel?, yLabel?, height?)`
- `AreaChart(labels: string[], series: Series[], variant?: "linear"|"natural"|"step", xLabel?, yLabel?, height?)`
- `RadarChart(labels: string[], series: Series[])`
- `PieChart(labels: string[], values: number[], variant?: "pie"|"donut", appearance?)`
- `RadialChart(labels: string[], values: number[])`
- `Slice(category: string, value: number)`
- `ScatterChart(datasets: ScatterSeries[], xLabel?, yLabel?)`
- `ScatterSeries(name: string, points: Point[])`
- `Point(x: number, y: number, z?: number)`
- `Series(category: string, values: number[])`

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
SingleStackedBarChart(labels: string[], values: number[]) — Single horizontal proportional stacked bar with legend: labels (string[]) and values (number[]).
Series(category: string, values: number[]) — One named numeric series for BarChart or HorizontalBarChart: category, values (number[]).
BarChart(labels: string[], series: Series[], variant?: "grouped" | "stacked", xLabel?: string, yLabel?: string, height?: number) — Bar chart comparing values across categories with one or more Series.
HorizontalBarChart(labels: string[], series: Series[], variant?: "grouped" | "stacked", xLabel?: string, yLabel?: string) — Horizontal bars; best for long category labels or ranked comparisons.
LineChart(labels: string[], series: Series[], variant?: "linear" | "natural" | "step", xLabel?: string, yLabel?: string, height?: number) — Trend chart over ordered categories/time with one or more Series.
PieChart(labels: string[], values: number[], variant?: "pie" | "donut", appearance?: "circular" | "semiCircular") — Proportional share breakdown with percentages: labels (string[]) and values (number[]).
AreaChart(labels: string[], series: any[], variant?: "linear" | "natural" | "step", xLabel?: string, yLabel?: string, height?: number) — Filled area chart for cumulative totals or volume trends over time.
RadarChart(labels: string[], series: any[]) — Multi-axis comparison chart across entities.
RadialChart(labels: string[], values: number[]) — Radial progress bars: RadialChart(labels, values).
Slice(category: string, value: number) — One slice with category label and numeric value.
Point(x: number, y: number, z?: number) — Data point with numeric x, y, and optional z coordinates.
ScatterSeries(name: string, points: any[]) — Named scatter dataset of Point items.
ScatterChart(datasets: any[], xLabel?: string, yLabel?: string) — X/Y scatter plot for correlations and distributions.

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
