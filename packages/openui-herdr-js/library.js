// Single source of truth for the OpenUI components rendered by openui-herdr-js.
// Component signatures are derived directly from library.toSpec() so runtime
// error messages, the parser schema, and generated prompts never drift.

export function createOpenUIHerdrLibrary(ui, config = null, extraComponents = []) {
  const { z, defineComponent, createLibrary } = ui;

  const FlexProps = {
    direction: z.enum(["row", "column"]).optional(),
    gap: z.enum(["none", "xs", "s", "m", "l", "xl", "2xl"]).optional(),
    align: z.enum(["start", "center", "end", "stretch", "baseline"]).optional(),
    justify: z.enum(["start", "center", "end", "between", "around", "evenly"]).optional(),
    wrap: z.boolean().optional(),
  };

  const rulesSchema = z.any().optional();

  // ── Layout ──

  const Stack = defineComponent({
    name: "Stack",
    props: z.object({
      children: z.array(z.any()),
      ...FlexProps,
    }),
    description:
      'Flex container. direction: "row"|"column" (default "column"). gap: "none"|"xs"|"s"|"m"|"l"|"xl"|"2xl" (default "m"). align: "start"|"center"|"end"|"stretch"|"baseline". justify: "start"|"center"|"end"|"between"|"around"|"evenly". wrap: boolean.',
  });

  const Card = defineComponent({
    name: "Card",
    props: z.object({
      children: z.array(z.any()),
      variant: z.enum(["card", "sunk", "clear"]).optional(),
      ...FlexProps,
    }),
    description:
      'Styled container. variant: "card" (default, elevated) | "sunk" (recessed) | "clear" (transparent). Accepts Stack flex params (default direction "column").',
  });

  const CardHeader = defineComponent({
    name: "CardHeader",
    props: z.object({
      title: z.string().optional(),
      subtitle: z.string().optional(),
    }),
    description: "Header with optional title and subtitle.",
  });

  // ── Content ──

  const TextContent = defineComponent({
    name: "TextContent",
    props: z.object({
      text: z.string(),
      size: z.enum(["small", "default", "large", "small-heavy", "large-heavy"]).optional(),
    }),
    description:
      'Plain text block. size: "small" | "default" | "large" | "small-heavy" | "large-heavy".',
  });

  const MarkDownRenderer = defineComponent({
    name: "MarkDownRenderer",
    props: z.object({
      textMarkdown: z.string(),
      variant: z.enum(["clear", "card", "sunk"]).optional(),
    }),
    description: "Renders Markdown text (headings, lists, code, links, bold/italic).",
  });

  const Callout = defineComponent({
    name: "Callout",
    props: z.object({
      variant: z.enum(["info", "warning", "error", "success", "neutral"]),
      title: z.string(),
      description: z.string(),
    }),
    description:
      'Highlighted notice box. variant: "info" | "warning" | "error" | "success" | "neutral".',
  });

  const StepsItem = defineComponent({
    name: "StepsItem",
    props: z.object({
      title: z.string(),
      details: z.string(),
    }),
    description: "One numbered step inside Steps: title and details text.",
  });

  const Steps = defineComponent({
    name: "Steps",
    props: z.object({
      items: z.array(StepsItem.ref),
    }),
    description: "Numbered step-by-step list of StepsItem.",
  });

  const Tag = defineComponent({
    name: "Tag",
    props: z.object({
      text: z.string(),
      icon: z.any().optional(),
      size: z.enum(["sm", "md", "lg"]).optional(),
      variant: z.enum(["neutral", "info", "success", "warning", "danger"]).optional(),
    }),
    description:
      'Single badge/pill. size: "sm"|"md"|"lg". variant: "neutral"|"info"|"success"|"warning"|"danger".',
  });

  const TagBlock = defineComponent({
    name: "TagBlock",
    props: z.object({
      tags: z.array(z.string()),
      size: z.enum(["sm", "md", "lg"]).optional(),
    }),
    description: 'Row of string tags. tags: string[]. size: "sm"|"md"|"lg".',
  });

  // ── Data & Visuals ──

  const Col = defineComponent({
    name: "Col",
    props: z.object({
      label: z.string(),
      data: z.any(),
      type: z.enum(["string", "number", "action"]).optional(),
    }),
    description: "Column definition for Table: label, data (array of values or components), optional type.",
  });

  const Table = defineComponent({
    name: "Table",
    props: z.object({
      columns: z.array(Col.ref),
    }),
    description: "Data table built from Col definitions. Works with static arrays or plucked Query fields (e.g. q.files.file).",
  });

  const ListItem = defineComponent({
    name: "ListItem",
    props: z.object({
      title: z.string(),
      subtitle: z.string().optional(),
      image: z.object({ src: z.string(), alt: z.string() }).optional(),
      actionLabel: z.string().optional(),
      action: z.any().optional(),
    }),
    description: "One item inside ListBlock: title, optional subtitle, optional image, optional actionLabel & action.",
  });

  const ListBlock = defineComponent({
    name: "ListBlock",
    props: z.object({
      items: z.array(ListItem.ref),
      variant: z.enum(["number", "image"]).optional(),
      size: z.enum(["default", "small"]).optional(),
    }),
    description: 'List of ListItem rows. variant: "number"|"image". size: "default"|"small".',
  });

  const CodeBlock = defineComponent({
    name: "CodeBlock",
    props: z.object({
      language: z.string(),
      codeString: z.string(),
    }),
    description: "Monospace code block with language label.",
  });

  const MermaidDiagram = defineComponent({
    name: "MermaidDiagram",
    props: z.object({
      code: z.string(),
      title: z.string().optional(),
    }),
    description:
      "Use only Mermaid flowcharts, sequence diagrams, state diagrams, class diagrams, or ER diagrams. Put the diagram header on its own line, using \\n for newlines. Aim for fewer than 40 nodes.",
  });

  const Separator = defineComponent({
    name: "Separator",
    props: z.object({
      orientation: z.enum(["horizontal", "vertical"]).optional(),
      decorative: z.boolean().optional(),
    }),
    description: 'Visual divider line. orientation: "horizontal" (default) | "vertical".',
  });

  const SingleStackedBarChart = defineComponent({
    name: "SingleStackedBarChart",
    props: z.object({
      labels: z.array(z.string()),
      values: z.array(z.number()),
    }),
    description: "Single horizontal proportional stacked bar with legend: labels (string[]) and values (number[]).",
  });

  const Series = defineComponent({
    name: "Series",
    props: z.object({
      category: z.string(),
      values: z.array(z.number()),
    }),
    description: "One named numeric series for BarChart, LineChart, or other multi-series charts: category, values (number[]).",
  });

  const BarChart = defineComponent({
    name: "BarChart",
    props: z.object({
      labels: z.array(z.string()),
      series: z.array(Series.ref),
      variant: z.enum(["grouped", "stacked"]).optional(),
      xLabel: z.string().optional(),
      yLabel: z.string().optional(),
      height: z.number().optional(),
    }),
    description: "Bar chart comparing values across categories with one or more Series.",
  });

  const HorizontalBarChart = defineComponent({
    name: "HorizontalBarChart",
    props: z.object({
      labels: z.array(z.string()),
      series: z.array(Series.ref),
      variant: z.enum(["grouped", "stacked"]).optional(),
      xLabel: z.string().optional(),
      yLabel: z.string().optional(),
    }),
    description: "Horizontal bars; best for long category labels or ranked comparisons.",
  });

  const LineChart = defineComponent({
    name: "LineChart",
    props: z.object({
      labels: z.array(z.string()),
      series: z.array(Series.ref),
      variant: z.enum(["linear", "natural", "step"]).optional(),
      xLabel: z.string().optional(),
      yLabel: z.string().optional(),
      height: z.number().optional(),
    }),
    description: "Trend chart over ordered categories/time with one or more Series.",
  });

  const PieChart = defineComponent({
    name: "PieChart",
    props: z.object({
      labels: z.array(z.string()),
      values: z.array(z.number()),
      variant: z.enum(["pie", "donut"]).optional(),
      appearance: z.enum(["circular", "semiCircular"]).optional(),
    }),
    description: "Proportional share breakdown with percentages: labels (string[]) and values (number[]).",
  });

  const SelectItem = defineComponent({
    name: "SelectItem",
    props: z.object({
      value: z.string(),
      label: z.string(),
    }),
    description: "Option inside Select: value and label.",
  });

  const Select = defineComponent({
    name: "Select",
    props: z.object({
      name: z.string(),
      items: z.array(SelectItem.ref),
      placeholder: z.string().optional(),
      rules: rulesSchema,
      value: z.string().optional(),
      size: z.enum(["small", "medium", "large"]).optional(),
    }),
    description: "Dropdown selector inside FormControl: name, items (SelectItem[]), optional placeholder.",
  });

  const TextCallout = defineComponent({
    name: "TextCallout",
    props: z.object({
      variant: z.enum(["neutral", "info", "warning", "success", "danger"]).optional(),
      title: z.string().optional(),
      description: z.string().optional(),
    }),
    description: 'Compact inline callout. variant: "neutral"|"info"|"warning"|"success"|"danger".',
  });

  const TabItem = defineComponent({
    name: "TabItem",
    props: z.object({
      value: z.string(),
      trigger: z.string(),
      content: z.array(z.any()),
    }),
    description: "One tab inside Tabs: value (unique id), trigger (tab label), content (Component[]).",
  });

  const Tabs = defineComponent({
    name: "Tabs",
    props: z.object({
      items: z.array(TabItem.ref),
    }),
    description: "Tabbed sections for organizing dense dashboards without long scrolling.",
  });

  const AccordionItem = defineComponent({
    name: "AccordionItem",
    props: z.object({
      value: z.string(),
      trigger: z.string(),
      content: z.array(z.any()),
    }),
    description: "Collapsible section inside Accordion: value (unique id), trigger (title), content (Component[]).",
  });

  const Accordion = defineComponent({
    name: "Accordion",
    props: z.object({
      items: z.array(AccordionItem.ref),
    }),
    description: "Expandable/collapsible sections for background context and details on demand.",
  });

  const SwitchItem = defineComponent({
    name: "SwitchItem",
    props: z.object({
      label: z.string().optional(),
      description: z.string().optional(),
      name: z.string(),
      defaultChecked: z.boolean().optional(),
    }),
    description: "Individual toggle switch inside SwitchGroup: label, description, name, optional defaultChecked.",
  });

  const SwitchGroup = defineComponent({
    name: "SwitchGroup",
    props: z.object({
      name: z.string(),
      items: z.array(SwitchItem.ref),
      variant: z.enum(["clear", "card", "sunk"]).optional(),
      value: z.record(z.string(), z.boolean()).optional(),
    }),
    description: "Group of boolean toggle switches inside a Form.",
  });

  // ── Actions & Forms ──

  const Button = defineComponent({
    name: "Button",
    props: z.object({
      label: z.string(),
      action: z.any().optional(),
      variant: z.enum(["primary", "secondary", "tertiary"]).optional(),
      type: z.enum(["normal", "destructive"]).optional(),
      size: z.enum(["extra-small", "small", "medium", "large"]).optional(),
    }),
    description:
      'Clickable button. action: @ToAssistant("message") sends text back to your terminal (omitting action sends label), or @OpenUrl("https://..." or "/path/to/page.html") opens a URL, localhost server, or local/remote HTML file. variant: "primary"|"secondary"|"tertiary". type: "normal"|"destructive".',
  });

  const Buttons = defineComponent({
    name: "Buttons",
    props: z.object({
      buttons: z.array(Button.ref),
      direction: z.enum(["row", "column"]).optional(),
    }),
    description:
      'Group of alternative Button choices (counts as one control). direction: "row" (default) | "column".',
  });

  const Input = defineComponent({
    name: "Input",
    props: z.object({
      name: z.string(),
      placeholder: z.string().optional(),
      type: z.enum(["text", "email", "password", "number", "url"]).optional(),
      rules: rulesSchema,
      value: z.string().optional(),
    }),
    description: "Single-line text input inside a FormControl.",
  });

  const TextArea = defineComponent({
    name: "TextArea",
    props: z.object({
      name: z.string(),
      placeholder: z.string().optional(),
      rows: z.number().optional(),
      rules: rulesSchema,
      value: z.string().optional(),
    }),
    description: "Multi-line text area inside a FormControl.",
  });

  const OptionCard = defineComponent({
    name: "OptionCard",
    props: z.object({
      value: z.string(),
      title: z.string(),
      subtitle: z.string().optional(),
      topContent: z.any().optional(),
      disabled: z.boolean().optional(),
    }),
    description: "Selectable option card inside OptionCards: value, title, optional subtitle.",
  });

  const OptionCards = defineComponent({
    name: "OptionCards",
    props: z.object({
      name: z.string(),
      type: z.enum(["single", "multiple"]).optional(),
      items: z.array(OptionCard.ref),
      rules: rulesSchema,
      defaultValue: z.union([z.string(), z.array(z.string())]).optional(),
    }),
    description:
      'Selectable card options. type: "single" (default) | "multiple". items: OptionCard[].',
  });

  const RadioItem = defineComponent({
    name: "RadioItem",
    props: z.object({
      label: z.string(),
      description: z.string(),
      value: z.string(),
    }),
    description: "One radio option inside RadioGroup: label, description, value.",
  });

  const RadioGroup = defineComponent({
    name: "RadioGroup",
    props: z.object({
      name: z.string(),
      items: z.array(RadioItem.ref),
      defaultValue: z.string().optional(),
      rules: rulesSchema,
      value: z.string().optional(),
    }),
    description: "Single-choice question, in a Form or not: each RadioGroup is its own answer (sent as `name: value`, labeled by its FormControl label) with its own details. defaultValue is not preselected on the dashboard; mark your pick in the option label, e.g. \"(recommended)\". For a list of questions, use one RadioGroup per question.",
  });

  const CheckBoxItem = defineComponent({
    name: "CheckBoxItem",
    props: z.object({
      label: z.string(),
      description: z.string(),
      name: z.string(),
      defaultChecked: z.boolean().optional(),
    }),
    description: "One checkbox inside CheckBoxGroup: label, description, name, optional defaultChecked.",
  });

  const CheckBoxGroup = defineComponent({
    name: "CheckBoxGroup",
    props: z.object({
      name: z.string(),
      items: z.array(CheckBoxItem.ref),
      rules: rulesSchema,
      value: z.record(z.string(), z.boolean()).optional(),
    }),
    description: "Multi-choice checkbox group.",
  });

  const FormControl = defineComponent({
    name: "FormControl",
    props: z.object({
      label: z.string(),
      input: z.any(),
      hint: z.string().optional(),
    }),
    description: "Labeled field wrapper inside a Form: label, input component, optional hint.",
  });

  const Form = defineComponent({
    name: "Form",
    props: z.object({
      name: z.string(),
      buttons: Buttons.ref,
      fields: z.array(FormControl.ref),
    }),
    description:
      "Interactive form: one answer made of several fields (inputs, selects, dates). Positional args: Form(name, buttons, fields). Submitting sends the button message followed by one `field: value` line per filled field. RadioGroups inside are separate questions and not part of it; a Form of only RadioGroups sends nothing itself.",
  });

  // ── Additional Layout & Content (Full OpenUI Parity) ──

  const InlineHeader = defineComponent({
    name: "InlineHeader",
    props: z.object({
      heading: z.string(),
      description: z.string().optional(),
    }),
    description: "Compact section heading with an optional one-line description, for use inside cards.",
  });

  const Label = defineComponent({
    name: "Label",
    props: z.object({
      text: z.string(),
    }),
    description: "Text label.",
  });

  const Icon = defineComponent({
    name: "Icon",
    props: z.object({
      name: z.string(),
      category: z.string().optional(),
    }),
    description: "Lucide icon by kebab-case name (e.g. 'circle-check', 'rocket'). Optional category for topical fallback.",
  });

  const IconButton = defineComponent({
    name: "IconButton",
    props: z.object({
      name: z.string(),
      icon: z.any(),
      action: z.any().optional(),
      variant: z.enum(["primary", "secondary", "tertiary"]).optional(),
      size: z.enum(["extra-small", "small", "medium", "large"]).optional(),
      shape: z.enum(["square", "circle"]).optional(),
    }),
    description: "Icon-only button. name is the accessible/action label; icon is an Icon; action fires on click.",
  });

  const EntityListRowSchema = z.object({
    left: z.string(),
    right: z.string(),
    rightVariant: z.enum(["text", "number"]).optional(),
  });

  const EntityList = defineComponent({
    name: "EntityList",
    props: z.object({
      rows: z.array(EntityListRowSchema).optional(),
      size: z.enum(["small", "default"]).optional(),
      header: EntityListRowSchema.optional(),
      footer: EntityListRowSchema.optional(),
    }),
    description: 'Two-column key/value rows ({ left, right, rightVariant?: "text"|"number" }). size "default" supports optional header/footer.',
  });

  const Modal = defineComponent({
    name: "Modal",
    props: z.object({
      title: z.string(),
      open: z.any().optional(),
      children: z.array(z.any()),
      size: z.enum(["sm", "md", "lg"]).optional(),
    }),
    description: "Modal dialog. open is a boolean/$variable; children render inside the modal panel.",
  });

  const Carousel = defineComponent({
    name: "Carousel",
    props: z.object({
      children: z.array(z.array(z.any())),
      variant: z.enum(["card", "sunk"]).optional(),
    }),
    description: "Horizontal scrollable carousel of slide arrays.",
  });

  const Image = defineComponent({
    name: "Image",
    props: z.object({
      alt: z.string(),
      src: z.string().optional(),
    }),
    description: "Image with alt text; src is a URL, an absolute path, or a path relative to the page folder (shots/x.png).",
  });

  const ImageBlock = defineComponent({
    name: "ImageBlock",
    props: z.object({
      src: z.string(),
      alt: z.string().optional(),
    }),
    description: "Standalone image block with caption/alt fallback; src is a URL, an absolute path, or a path relative to the page folder (shots/x.png).",
  });

  const ImageGallery = defineComponent({
    name: "ImageGallery",
    props: z.object({
      images: z.array(
        z.object({
          src: z.string(),
          alt: z.string().optional(),
          details: z.string().optional(),
        })
      ),
    }),
    description: "Responsive grid gallery of images ({ src, alt?, details? }).",
  });

  // ── Additional Form Inputs & EditableTable ──

  const ChipItem = defineComponent({
    name: "ChipItem",
    props: z.object({
      value: z.string(),
      label: z.string(),
      icon: z.any().optional(),
      disabled: z.boolean().optional(),
    }),
    description: "One selectable chip inside Chips: value, label, optional icon, disabled.",
  });

  const Chips = defineComponent({
    name: "Chips",
    props: z.object({
      name: z.string(),
      type: z.enum(["single", "multiple"]).optional(),
      items: z.array(z.any()).optional(),
      rules: rulesSchema,
      defaultValue: z.union([z.string(), z.array(z.string())]).optional(),
    }),
    description: 'Compact selectable pill chips. type: "single"|"multiple" (default "multiple").',
  });

  const Slider = defineComponent({
    name: "Slider",
    props: z.object({
      name: z.string(),
      variant: z.enum(["continuous", "discrete"]),
      min: z.number(),
      max: z.number(),
      step: z.number().optional(),
      defaultValue: z.array(z.number()).optional(),
      label: z.string().optional(),
      rules: rulesSchema,
      value: z.any().optional(),
    }),
    description: 'Numeric slider input: name, variant ("continuous"|"discrete"), min, max, optional step, defaultValue, label.',
  });

  const DatePicker = defineComponent({
    name: "DatePicker",
    props: z.object({
      name: z.string(),
      mode: z.enum(["single", "range"]).optional(),
      rules: rulesSchema,
      value: z.any().optional(),
    }),
    description: 'Date picker input: name, optional mode ("single"|"range"), rules, value.',
  });

  const EditableTable = defineComponent({
    name: "EditableTable",
    props: z.object({
      name: z.string().optional(),
      columns: z
        .array(
          z.object({
            type: z.enum(["text", "number", "date-single", "select", "url"]),
            key: z.string().optional(),
            header: z.string().optional(),
            width: z.number().optional(),
            options: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
          })
        )
        .optional(),
      data: z
        .array(
          z.object({
            id: z.string(),
            values: z.array(z.union([z.string(), z.number()])),
          })
        )
        .optional(),
    }),
    description: "Inline editable spreadsheet-style table; edits stage as a form/control answer.",
  });

  // ── Additional Charts ──

  const AreaChart = defineComponent({
    name: "AreaChart",
    props: z.object({
      labels: z.array(z.string()),
      series: z.array(z.any()),
      variant: z.enum(["linear", "natural", "step"]).optional(),
      xLabel: z.string().optional(),
      yLabel: z.string().optional(),
      height: z.number().optional(),
    }),
    description: "Filled area chart for cumulative totals or volume trends over time.",
  });

  const RadarChart = defineComponent({
    name: "RadarChart",
    props: z.object({
      labels: z.array(z.string()),
      series: z.array(z.any()),
    }),
    description: "Multi-axis comparison chart across entities.",
  });

  const RadialChart = defineComponent({
    name: "RadialChart",
    props: z.object({
      labels: z.array(z.string()),
      values: z.array(z.number()),
    }),
    description: "Radial progress bars: RadialChart(labels, values).",
  });

  const Slice = defineComponent({
    name: "Slice",
    props: z.object({
      category: z.string(),
      value: z.number(),
    }),
    description: "One slice with category label and numeric value.",
  });

  const Point = defineComponent({
    name: "Point",
    props: z.object({
      x: z.number(),
      y: z.number(),
      z: z.number().optional(),
    }),
    description: "Data point with numeric x, y, and optional z coordinates.",
  });

  const ScatterSeries = defineComponent({
    name: "ScatterSeries",
    props: z.object({
      name: z.string(),
      points: z.array(z.any()),
    }),
    description: "Named scatter dataset of Point items.",
  });

  const ScatterChart = defineComponent({
    name: "ScatterChart",
    props: z.object({
      datasets: z.array(z.any()),
      xLabel: z.string().optional(),
      yLabel: z.string().optional(),
    }),
    description: "X/Y scatter plot for correlations and distributions.",
  });

  // ── Card Building Blocks & Rich Card Blocks ──

  const Text = defineComponent({
    name: "Text",
    props: z.object({
      variant: z.enum(["text", "number"]).optional(),
      value: z.string(),
      subtext: z.string().optional(),
      subtextVariant: z.enum(["text", "number", "metric"]).optional(),
      size: z.enum(["xs", "sm", "md", "lg"]).optional(),
    }),
    description: 'Plain text line with optional subtext; subtextVariant "metric" colors +/- green/red.',
  });

  const BoldText = defineComponent({
    name: "BoldText",
    props: z.object({
      variant: z.enum(["text", "number"]).optional(),
      value: z.string(),
      subtext: z.string().optional(),
      subtextVariant: z.enum(["text", "number", "metric"]).optional(),
      size: z.enum(["xs", "sm", "md", "lg"]).optional(),
    }),
    description: 'Bold text line with optional subtext; subtextVariant "metric" colors +/- green/red.',
  });

  const IconText = defineComponent({
    name: "IconText",
    props: z.object({
      icon: z.any(),
      iconVariant: z
        .enum(["neutral", "info", "success", "warning", "danger", "inverted", "filled", "soft"])
        .optional(),
      iconSize: z.enum(["xs", "s", "m", "l", "xl", "sm", "md", "lg"]).optional(),
      title: z.string(),
      subtitle: z.string().optional(),
      bold: z.boolean().optional(),
      layout: z.enum(["horizontal", "vertical"]).optional(),
    }),
    description: "Icon badge with title and optional subtitle.",
  });

  const ImageText = defineComponent({
    name: "ImageText",
    props: z.object({
      src: z.string(),
      alt: z.string().optional(),
      title: z.string(),
      subtitle: z.string().optional(),
      bold: z.boolean().optional(),
      layout: z.enum(["horizontal", "vertical"]).optional(),
      imageSize: z.number().optional(),
    }),
    description: "Square thumbnail/avatar with title and optional subtitle.",
  });

  const ImageTextLarge = defineComponent({
    name: "ImageTextLarge",
    props: z.object({
      src: z.string(),
      alt: z.string().optional(),
      title: z.string(),
      subtitle: z.string().optional(),
      bold: z.boolean().optional(),
    }),
    description: "Banner image above bold title and optional subtitle.",
  });

  const TrendSchema = z.object({
    direction: z.enum(["up", "down"]),
    value: z.number(),
  });

  const MetricIndicatorInline = defineComponent({
    name: "MetricIndicatorInline",
    props: z.object({
      value: z.string(),
      subtext: z.string().optional(),
      trend: TrendSchema.optional(),
    }),
    description: "Headline metric value with optional +/- trend and subtext on one line.",
  });

  const MetricIndicatorWithStrikethrough = defineComponent({
    name: "MetricIndicatorWithStrikethrough",
    props: z.object({
      value: z.string(),
      subtext: z.string().optional(),
      previousValue: z.string().optional(),
      trend: TrendSchema.optional(),
    }),
    description: "Headline metric value with optional struck-through previousValue, trend, and subtext.",
  });

  const SnippetCardItem = defineComponent({
    name: "SnippetCardItem",
    props: z.object({
      id: z.string().optional(),
      lhs: z.any(),
      rhs: z.any().optional(),
    }),
    description: "Row-style snippet card: lhs (IconText|ImageText) and optional rhs (Text|BoldText).",
  });

  const SnippetCardBlock = defineComponent({
    name: "SnippetCardBlock",
    props: z.object({
      items: z.array(z.any()),
      layout: z.enum(["grid"]).optional(),
      responsive: z.boolean().optional(),
      action: z.any().optional(),
      gap: z.union([z.number(), z.string()]).optional(),
    }),
    description: "Grid of SnippetCardItem key/value fact cards.",
  });

  const OverviewCardItem = defineComponent({
    name: "OverviewCardItem",
    props: z.object({
      id: z.string().optional(),
      top: z.any(),
      bottom: z.any().optional(),
    }),
    description: "KPI overview card: top (IconText|ImageText|Text) and optional bottom MetricIndicatorInline.",
  });

  const OverviewCardBlock = defineComponent({
    name: "OverviewCardBlock",
    props: z.object({
      items: z.array(z.any()),
      layout: z.enum(["grid", "carousel"]).optional(),
      responsive: z.boolean().optional(),
      action: z.any().optional(),
      gap: z.union([z.number(), z.string()]).optional(),
    }),
    description: "Grid/carousel of OverviewCardItem KPI cards.",
  });

  const ContextCardItem = defineComponent({
    name: "ContextCardItem",
    props: z.object({
      id: z.string().optional(),
      title: z.union([z.string(), z.any()]),
      body: z.string().optional(),
      bgColor: z.enum(["gray"]).optional(),
      bgImageSrc: z.string().optional(),
      bgImageAlt: z.string().optional(),
    }),
    description: "Summary card with title (string|Tag), optional markdown body, and optional tint/background.",
  });

  const ContextCardBlock = defineComponent({
    name: "ContextCardBlock",
    props: z.object({
      items: z.array(z.any()),
      layout: z.enum(["grid", "carousel"]).optional(),
      responsive: z.boolean().optional(),
      action: z.any().optional(),
      gap: z.union([z.number(), z.string()]).optional(),
    }),
    description: "Grid/carousel of ContextCardItem summary cards.",
  });

  const CompositeCardItem = defineComponent({
    name: "CompositeCardItem",
    props: z.object({
      id: z.string().optional(),
      header: z.any().optional(),
      body: z.array(z.any()).optional(),
      footer: z
        .object({
          price: z.any().optional(),
          button: z.any().optional(),
        })
        .optional(),
    }),
    description: "Rich card with optional header, body array (text/metrics/charts/lists/tags), and optional price/button footer.",
  });

  const CompositeCardBlock = defineComponent({
    name: "CompositeCardBlock",
    props: z.object({
      items: z.array(z.any()),
      layout: z.enum(["grid", "carousel"]).optional(),
      responsive: z.boolean().optional(),
      action: z.any().optional(),
      gap: z.union([z.number(), z.string()]).optional(),
    }),
    description: "Grid/carousel of CompositeCardItem cards.",
  });

  const VisualCardItem = defineComponent({
    name: "VisualCardItem",
    props: z.object({
      body: z.any(),
      id: z.string().optional(),
      bgImageSrc: z.string().optional(),
      tag: z.any().optional(),
      bgImageAlt: z.string().optional(),
    }),
    description: "Visual card with BoldText body, optional Tag, and optional background image.",
  });

  const VisualCardBlock = defineComponent({
    name: "VisualCardBlock",
    props: z.object({
      items: z.array(z.any()),
      layout: z.enum(["grid", "carousel"]).optional(),
      responsive: z.boolean().optional(),
      action: z.any().optional(),
      gap: z.union([z.number(), z.string()]).optional(),
    }),
    description: "Grid/carousel of VisualCardItem cards.",
  });

  const allComponents = [
    Stack,
    Card,
    CardHeader,
    TextContent,
    MarkDownRenderer,
    Callout,
    Steps,
    StepsItem,
    TagBlock,
    Tag,
    Table,
    Col,
    ListBlock,
    ListItem,
    CodeBlock,
    MermaidDiagram,
    Separator,
    SingleStackedBarChart,
    Series,
    BarChart,
    HorizontalBarChart,
    LineChart,
    PieChart,
    TextCallout,
    Tabs,
    TabItem,
    Accordion,
    AccordionItem,
    SwitchGroup,
    SwitchItem,
    Select,
    SelectItem,
    Buttons,
    Button,
    Form,
    FormControl,
    OptionCards,
    OptionCard,
    RadioGroup,
    RadioItem,
    CheckBoxGroup,
    CheckBoxItem,
    Input,
    TextArea,
    InlineHeader,
    Label,
    Icon,
    IconButton,
    EntityList,
    Modal,
    Carousel,
    Image,
    ImageBlock,
    ImageGallery,
    ChipItem,
    Chips,
    Slider,
    DatePicker,
    EditableTable,
    AreaChart,
    RadarChart,
    RadialChart,
    Slice,
    Point,
    ScatterSeries,
    ScatterChart,
    Text,
    BoldText,
    IconText,
    ImageText,
    ImageTextLarge,
    MetricIndicatorInline,
    MetricIndicatorWithStrikethrough,
    SnippetCardItem,
    SnippetCardBlock,
    OverviewCardItem,
    OverviewCardBlock,
    ContextCardItem,
    ContextCardBlock,
    CompositeCardItem,
    CompositeCardBlock,
    VisualCardItem,
    VisualCardBlock,
  ];

  const coreComponents = Array.isArray(config?.coreComponents)
    ? config.coreComponents
    : DEFAULT_CORE_COMPONENTS;

  const baseGroups = Array.isArray(config?.groups)
    ? config.groups
    : COMPONENT_GROUPS;

  const componentGroups = baseGroups
    .map((g) => ({
      ...g,
      components: Array.isArray(g.components) ? [...g.components] : [],
    }))
    .filter((g) => g.components.length > 0);

  const allowedNames = new Set(["Stack", ...coreComponents]);
  for (const g of componentGroups) {
    for (const n of g.components) allowedNames.add(n);
  }
  const extraList = Array.isArray(extraComponents)
    ? extraComponents.filter((c) => c?.name)
    : [];
  const components = [
    ...allComponents.filter((c) => allowedNames.has(c.name)),
    ...extraList.filter((c) => !allowedNames.has(c.name)),
  ];

  const library = createLibrary({
    root: "Stack",
    components,
    componentGroups: componentGroups.map(({ name, components: comps }) => ({
      name,
      components: comps,
    })),
  });

  const specComponents = library.toSpec()?.components ?? {};
  const componentSignatures = Object.fromEntries(
    Object.entries(specComponents).map(([name, spec]) => [name, spec.signature])
  );

  return {
    library,
    components,
    componentGroups,
    componentSignatures,
    coreComponents: coreComponents.filter((n) => allowedNames.has(n)),
  };
}

export const MINIMAL_CORE_COMPONENTS = [
  "Stack",
  "Card",
  "CardHeader",
  "TextContent",
  "MarkDownRenderer",
  "MermaidDiagram",
  "Callout",
  "TagBlock",
  "Table",
  "Col",
  "Buttons",
  "Button",
];

export const DEFAULT_CORE_COMPONENTS = [
  "Stack",
  "Card",
  "CardHeader",
  "InlineHeader",
  "Tabs",
  "TabItem",
  "Accordion",
  "AccordionItem",
  "Separator",
  "TextContent",
  "MarkDownRenderer",
  "CodeBlock",
  "MermaidDiagram",
  "ImageBlock",
  "ImageGallery",
  "Callout",
  "TextCallout",
  "TagBlock",
  "Steps",
  "StepsItem",
  "Icon",
  "IconText",
  "MetricIndicatorInline",
  "OverviewCardBlock",
  "OverviewCardItem",
  "Table",
  "Col",
  "BarChart",
  "LineChart",
  "Series",
  "Buttons",
  "Button",
  "Form",
  "FormControl",
  "RadioGroup",
  "RadioItem",
  "SwitchGroup",
  "SwitchItem",
  "TextArea",
];

export const COMPONENT_GROUPS = [
  {
    name: "Forms",
    summary:
      "Read when you need multi-select checkboxes, dropdown selects, visual option cards, filter chips, numeric sliders, date pickers, short text inputs, or icon buttons",
    components: [
      "Form",
      "FormControl",
      "Label",
      "OptionCards",
      "OptionCard",
      "Chips",
      "ChipItem",
      "RadioGroup",
      "RadioItem",
      "CheckBoxGroup",
      "CheckBoxItem",
      "SwitchGroup",
      "SwitchItem",
      "Select",
      "SelectItem",
      "Slider",
      "DatePicker",
      "Input",
      "TextArea",
      "IconButton",
    ],
  },
  {
    name: "Data",
    summary:
      "Read when you need inline-editable tables, key-value entity lists, structured lists, styled tags, or inline images",
    components: [
      "EditableTable",
      "EntityList",
      "ListBlock",
      "ListItem",
      "Steps",
      "StepsItem",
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
    name: "Cards",
    summary:
      "Read when you need comparison/feature card grids, strikethrough before/after metrics, or image-header cards",
    components: [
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
    name: "Charts",
    summary:
      "Read when you need specialized charts beyond BarChart/LineChart: stacked/horizontal bars, area trends, pie/donut shares, radar, radial progress, or X/Y scatter plots",
    components: [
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
    name: "Layout",
    summary:
      "Read when you need swipeable carousels or confirmation modals",
    components: [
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

