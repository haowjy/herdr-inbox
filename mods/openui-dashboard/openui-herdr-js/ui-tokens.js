// Shared UI scale tokens for openui-dashboard (Herdr mod).
// Keeps typography and border radii consistent across the sidebar, page header,
// rendered OpenUI components, and the bottom composer dock.

export const TYPE = {
  xs: 11, // metadata, timestamps, badges, hints, table headers, chart labels
  sm: 12, // secondary body, subtitles, form labels, buttons, tabs, sidebar rows, composer actions
  md: 13, // primary body, markdown, inputs/textareas, card item titles, callout titles
  lg: 14, // CardHeader title, large text, floating window title
};

export const COMPACT_TYPE = {
  xs: 10, // compact preview metadata, subtitles, chart labels
  sm: 11, // compact preview titles and body
};

export const RADIUS = {
  sm: 4, // badges, compact chips, checkboxes, tiny icon buttons
  md: 6, // buttons, inputs, sidebar cards, callouts, tables, code blocks, option cards, notices
  lg: 8, // top-level cards, composer dock card, attached staged strip
  full: 999, // pills, tags, status dots, radio indicators, switch tracks
};
