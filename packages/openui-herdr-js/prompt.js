// Progressive OpenUI Lang system-prompt generator.
// Splits any OpenUI component library into:
//   1. A compact core prompt (syntax rules + core components + reference index table)
//   2. Per-category reference docs containing pure component signatures derived
//      directly from `library.toSpec()` (zero string slicing, zero duplicated rules).
//
// Zero Herdr / GPUI dependency — safe to import in Node, browsers, or any JS/TS app.

export const DEFAULT_CORE_COMPONENTS = [
  "Stack",
  "Card",
  "CardHeader",
  "TextContent",
  "MarkDownRenderer",
  "Callout",
  "Buttons",
  "Button",
];

export const DEFAULT_COMPONENT_GROUPS = [
  {
    file: "forms.md",
    title: "Forms & Interactive Controls",
    summary:
      "Forms, option cards, chips, radio/checkbox/switch groups, selects, sliders, date pickers, inputs, icon buttons",
    names: [
      "Form",
      "FormControl",
      "RadioGroup",
      "RadioItem",
      "CheckBoxGroup",
      "CheckBoxItem",
      "SwitchGroup",
      "SwitchItem",
      "Select",
      "SelectItem",
      "Input",
      "TextArea",
      "DatePicker",
      "Slider",
      "Label",
      "Chips",
      "ChipItem",
      "OptionCards",
      "OptionCard",
      "IconButton",
    ],
  },
  {
    file: "data.md",
    title: "Data, Tables, Media, Steps & Code",
    summary:
      "Tables, editable tables, entity lists, lists, steps, tags, icons, images, code blocks, separators, inline callouts",
    names: [
      "Table",
      "Col",
      "EditableTable",
      "EntityList",
      "ListBlock",
      "ListItem",
      "Steps",
      "StepsItem",
      "TagBlock",
      "Tag",
      "Icon",
      "Image",
      "ImageBlock",
      "ImageGallery",
      "CodeBlock",
      "Separator",
      "TextCallout",
    ],
  },
  {
    file: "cards.md",
    title: "KPI & Rich Card Blocks",
    summary:
      "Metric indicators, icon/image text blocks, and snippet/overview/context/composite/visual card grids",
    names: [
      "Text",
      "BoldText",
      "IconText",
      "ImageText",
      "ImageTextLarge",
      "MetricIndicatorInline",
      "MetricIndicatorWithStrikethrough",
      "SnippetCardBlock",
      "SnippetCardItem",
      "OverviewCardBlock",
      "OverviewCardItem",
      "ContextCardBlock",
      "ContextCardItem",
      "CompositeCardBlock",
      "CompositeCardItem",
      "VisualCardBlock",
      "VisualCardItem",
    ],
  },
  {
    file: "charts.md",
    title: "Charts",
    summary:
      "Stacked/grouped/horizontal bars, line, area, radar, pie, radial, and scatter charts",
    names: [
      "SingleStackedBarChart",
      "BarChart",
      "HorizontalBarChart",
      "LineChart",
      "AreaChart",
      "RadarChart",
      "PieChart",
      "RadialChart",
      "Series",
      "Slice",
      "Point",
      "ScatterSeries",
      "ScatterChart",
    ],
  },
  {
    file: "layout.md",
    title: "Layout Containers & Overlays",
    summary: "Inline headers, tabbed dashboards, accordions, carousels, modals",
    names: [
      "InlineHeader",
      "Tabs",
      "TabItem",
      "Accordion",
      "AccordionItem",
      "Carousel",
      "Modal",
    ],
  },
];

function formatSignatureLines(specComponents, names) {
  return names
    .map((name) => {
      const spec = specComponents[name];
      if (!spec) return null;
      return spec.description
        ? `${spec.signature} — ${spec.description}`
        : spec.signature;
    })
    .filter(Boolean);
}

/**
 * Generate a progressively disclosed OpenUI Lang prompt set from any OpenUI
 * component list. Pure function: returns a JSON-serializable object and writes no files.
 */
export function generateProgressivePrompt(ui, components, options = {}) {
  if (!ui || typeof ui.createLibrary !== "function") {
    throw new Error(
      "generateProgressivePrompt requires ui.createLibrary from @openuidev/lang-core"
    );
  }

  const root = options.root || "Stack";
  const coreNames = Array.isArray(options.coreComponents)
    ? options.coreComponents
    : DEFAULT_CORE_COMPONENTS;
  const groups = Array.isArray(options.groups)
    ? options.groups
    : DEFAULT_COMPONENT_GROUPS;
  const referenceDir = options.referenceDir ?? "reference";
  const includeCustomGroup = options.includeCustomGroup !== false;
  const promptOptions = { editMode: false, ...(options.promptOptions || {}) };
  const headerPrefix = options.headerPrefix || "OpenUI Lang Reference";

  const byName = new Map(components.map((c) => [c.name, c]));
  if (!byName.has(root)) {
    throw new Error(`Root component "${root}" not found in components list`);
  }

  // Single toSpec() call for every component signature in the library
  const fullLib = ui.createLibrary({ root, components });
  const specComponents = fullLib.toSpec()?.components ?? {};

  // Core prompt (Syntax Rules + core signatures + Edit Mode / Hoisting / Verification)
  const coreSet = new Set([root, ...coreNames.filter((n) => byName.has(n))]);
  const coreComponents = components.filter((c) => coreSet.has(c.name));
  const coreLib = ui.createLibrary({ root, components: coreComponents });
  const coreFullPrompt = coreLib.prompt(promptOptions).trim();
  const coreSignatures = [
    "## Component Signatures",
    "",
    ...formatSignatureLines(
      specComponents,
      coreComponents.map((c) => c.name)
    ),
  ].join("\n");

  // Assign remaining components into reference groups (plus auto-bucketed custom.md)
  const assigned = new Set(coreSet);
  const allGroups = groups.map((g) => ({ ...g }));

  if (includeCustomGroup) {
    const groupedNames = new Set(allGroups.flatMap((g) => g.names));
    const uncategorized = components
      .map((c) => c.name)
      .filter((n) => !coreSet.has(n) && !groupedNames.has(n));
    if (uncategorized.length > 0) {
      allGroups.push({
        file: "custom.md",
        title: "Custom Components",
        summary: "Additional custom components registered in this library",
        names: uncategorized,
      });
    }
  }

  const references = [];
  for (const group of allGroups) {
    const activeNames = group.names.filter(
      (n) => byName.has(n) && !assigned.has(n)
    );
    for (const n of activeNames) assigned.add(n);
    if (activeNames.length === 0) continue;

    const lines = formatSignatureLines(specComponents, activeNames);
    const signatures = [
      "## Component Signatures",
      "",
      "Arguments marked with ? are optional. Sub-components can be inline or referenced.",
      "",
      ...lines,
    ].join("\n");

    const markdown = [
      `# ${headerPrefix} — ${group.title}`,
      "",
      signatures,
      "",
    ].join("\n");

    references.push({
      file: group.file,
      title: group.title,
      summary: group.summary,
      components: activeNames,
      signatures,
      markdown,
    });
  }

  const refPath = (file) => (referenceDir ? `${referenceDir}/${file}` : file);
  const indexRows = references.map(
    (ref) =>
      `| \`${refPath(ref.file)}\` | ${ref.summary} (${ref.components.length} components) |`
  );
  const indexTable =
    indexRows.length > 0
      ? [
          "## Additional components (read only when needed)",
          "",
          "| Reference file | When to read |",
          "|---|---|",
          ...indexRows,
        ].join("\n")
      : "";

  const coreMarkdown = indexTable
    ? `${coreFullPrompt}\n\n${indexTable}\n`
    : `${coreFullPrompt}\n`;

  return {
    core: {
      components: coreComponents.map((c) => c.name),
      signatures: coreSignatures,
      fullPrompt: coreFullPrompt,
      indexTable,
      markdown: coreMarkdown,
    },
    references,
    stats: {
      totalComponents: components.length,
      coreCount: coreComponents.length,
      referenceCount: references.reduce((n, r) => n + r.components.length, 0),
      referenceFiles: references.length,
    },
  };
}
