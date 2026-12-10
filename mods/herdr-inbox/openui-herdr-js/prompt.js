// Progressive OpenUI Lang system-prompt generator.
// Splits a full OpenUI component library into:
//   1. A compact core prompt (core components + syntax rules + reference index table)
//   2. Per-category reference docs containing pure `## Component Signatures`
//      generated directly by `@openuidev/lang-core`'s `library.prompt()`.
//
// Zero Herdr / GPUI dependency — safe to import in Node, browsers, or Herdr mods.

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
      "Chip",
      "ChipItem",
      "OptionCards",
      "OptionCard",
      "OptionCardItem",
      "IconButton",
      "Action",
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
      "Header",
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

/**
 * Extract only the `## Component Signatures` section from `library.prompt()`
 * so progressively disclosed reference docs don't repeat Syntax Rules or
 * Hoisting/Streaming boilerplate.
 */
export function extractComponentSignatures(
  promptText,
  { dropRoot = false, rootName = "Stack" } = {}
) {
  const start = promptText.indexOf("## Component Signatures");
  if (start === -1) return promptText.trim();
  const afterStart = promptText.slice(start);
  const nextSection = afterStart.indexOf("\n## ", 1);
  const section =
    nextSection === -1 ? afterStart : afterStart.slice(0, nextSection);
  const lines = section.split("\n");
  const filtered = dropRoot
    ? lines.filter((line) => !line.startsWith(`${rootName}(`))
    : lines;
  return filtered.join("\n").trim();
}

/**
 * Generate a progressively disclosed OpenUI Lang prompt set from any OpenUI
 * component list.
 *
 * @param {{ createLibrary: Function }} ui - `@openuidev/lang-core` module
 * @param {Array<{ name: string }>} components - defined OpenUI components
 * @param {object} [options]
 * @param {string} [options.root="Stack"] - root component name
 * @param {string[]} [options.coreComponents] - component names included in the core prompt
 * @param {Array<{ file: string, title: string, summary: string, names: string[] }>} [options.groups]
 * @param {string} [options.referenceDir="reference"] - relative folder for reference links
 * @param {boolean} [options.includeCustomGroup=true] - put uncategorized components in `custom.md`
 * @param {object} [options.promptOptions] - options forwarded to `library.prompt(...)`
 * @param {string} [options.headerPrefix="OpenUI Reference"] - heading prefix for reference docs
 */
export function generateProgressivePrompt(ui, components, options = {}) {
  if (!ui || typeof ui.createLibrary !== "function") {
    throw new Error("generateProgressivePrompt requires ui.createLibrary from @openuidev/lang-core");
  }

  const root = options.root || "Stack";
  const coreNames = options.coreComponents || DEFAULT_CORE_COMPONENTS;
  const groups = options.groups || DEFAULT_COMPONENT_GROUPS;
  const referenceDir = options.referenceDir ?? "reference";
  const includeCustomGroup = options.includeCustomGroup !== false;
  const promptOptions = { editMode: false, ...(options.promptOptions || {}) };
  const headerPrefix = options.headerPrefix || "OpenUI Reference";

  const byName = new Map(components.map((c) => [c.name, c]));
  const rootComponent = byName.get(root);
  if (!rootComponent) {
    throw new Error(`Root component "${root}" not found in components list`);
  }

  // Ensure root is always included in the core set
  const coreSet = new Set([root, ...coreNames.filter((n) => byName.has(n))]);
  const coreComponents = components.filter((c) => coreSet.has(c.name));
  const coreLib = ui.createLibrary({ root, components: coreComponents });
  const coreFullPrompt = coreLib.prompt(promptOptions).trim();
  const coreSignatures = extractComponentSignatures(coreFullPrompt, {
    dropRoot: false,
    rootName: root,
  });

  // Track which components are covered by core or an explicit group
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
    const activeNames = group.names.filter((n) => byName.has(n) && !assigned.has(n));
    for (const n of activeNames) assigned.add(n);
    if (activeNames.length === 0) continue;

    const sliceComponents = [
      rootComponent,
      ...activeNames.map((n) => byName.get(n)),
    ];
    const sliceLib = ui.createLibrary({ root, components: sliceComponents });
    const signatures = extractComponentSignatures(
      sliceLib.prompt(promptOptions),
      { dropRoot: true, rootName: root }
    );
    const markdown = [
      `# ${headerPrefix} — ${group.title}`,
      "",
      `> Generated via \`@openuidev/lang-core\` (${activeNames.length} components).`,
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
