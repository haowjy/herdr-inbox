# herdr-inbox Reference — Charts

> Generated via `@openuidev/lang-core` from `library.js` + `config.json`.

## Component Signatures

Arguments marked with ? are optional. Sub-components can be inline or referenced; prefer references for better streaming.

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
