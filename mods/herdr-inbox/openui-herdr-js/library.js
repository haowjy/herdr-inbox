// Single source of truth for the OpenUI components rendered by herdr-inbox.
// Used both by the mod runtime and by scripts/generate-manual.mjs so the
// renderer and SKILL.md can never drift.

export function createInboxLibrary(ui, config = null) {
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
    description: "One named numeric series for BarChart or HorizontalBarChart: category, values (number[]).",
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
      'Clickable button. action: @ToAssistant("message") sends text back to your terminal (omitting action sends label), or @OpenUrl("https://...") opens a link. variant: "primary"|"secondary"|"tertiary". type: "normal"|"destructive".',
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
    description: "Single-choice radio button group.",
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
      "Interactive form (counts as one control). Positional args: Form(name, buttons, fields). Submitting sends the button message followed by one `field: value` line per filled field.",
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
  ];

  const allGroups = [
    { name: "Layout", components: ["Stack", "Card", "CardHeader", "Tabs", "TabItem", "Accordion", "AccordionItem", "Separator"] },
    {
      name: "Content & Data",
      components: [
        "TextContent",
        "MarkDownRenderer",
        "Callout",
        "TextCallout",
        "Steps",
        "StepsItem",
        "TagBlock",
        "Tag",
        "Table",
        "Col",
        "ListBlock",
        "ListItem",
        "CodeBlock",
        "SingleStackedBarChart",
        "BarChart",
        "HorizontalBarChart",
        "LineChart",
        "PieChart",
        "Series",
      ],
    },
    {
      name: "Forms & Actions",
      components: [
        "Form",
        "FormControl",
        "OptionCards",
        "OptionCard",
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
        "Buttons",
        "Button",
      ],
    },
  ];

  const enabledGroupSet = Array.isArray(config?.enabledGroups)
    ? new Set(config.enabledGroups)
    : null;
  const disabledSet = new Set(
    Array.isArray(config?.disabledComponents) ? config.disabledComponents : []
  );
  disabledSet.delete("Stack"); // Stack is always required as root

  const componentGroups = allGroups
    .filter((g) => !enabledGroupSet || enabledGroupSet.has(g.name))
    .map((g) => ({
      name: g.name,
      components: g.components.filter((n) => !disabledSet.has(n)),
    }))
    .filter((g) => g.components.length > 0);

  const allowedNames = new Set(["Stack"]);
  for (const g of componentGroups) {
    for (const n of g.components) allowedNames.add(n);
  }
  const components = allComponents.filter((c) => allowedNames.has(c.name));

  const library = createLibrary({
    root: "Stack",
    components,
    componentGroups,
  });

  return { library, components, componentGroups };
}

export const COMPONENT_SIGNATURES = {
  Stack: 'Stack(children: Component[], direction?: "row"|"column", gap?: "none"|"xs"|"s"|"m"|"l"|"xl"|"2xl", align?, justify?, wrap?)',
  Card: 'Card(children: Component[], variant?: "card"|"sunk"|"clear", direction?, gap?, align?, justify?, wrap?)',
  CardHeader: "CardHeader(title?: string, subtitle?: string)",
  TextContent: 'TextContent(text: string, size?: "small"|"default"|"large"|"small-heavy"|"large-heavy")',
  MarkDownRenderer: 'MarkDownRenderer(textMarkdown: string, variant?: "clear"|"card"|"sunk")',
  Buttons: 'Buttons(buttons: Button[], direction?: "row"|"column")',
  Button: 'Button(label: string, action?: @ToAssistant(msg)|@OpenUrl(url), variant?: "primary"|"secondary"|"tertiary", type?: "normal"|"destructive", size?)',
  Callout: 'Callout(variant: "info"|"warning"|"error"|"success"|"neutral", title: string, description: string)',
  Steps: "Steps(items: StepsItem[])",
  StepsItem: "StepsItem(title: string, details: string)",
  TagBlock: 'TagBlock(tags: string[], size?: "sm"|"md"|"lg")',
  Tag: 'Tag(text: string, icon?, size?: "sm"|"md"|"lg", variant?: "neutral"|"info"|"success"|"warning"|"danger")',
  Table: "Table(columns: Col[])",
  Col: 'Col(label: string, data: any[], type?: "string"|"number"|"action")',
  ListBlock: 'ListBlock(items: ListItem[], variant?: "number"|"image", size?: "default"|"small")',
  ListItem: "ListItem(title: string, subtitle?: string, image?, actionLabel?: string, action?)",
  CodeBlock: "CodeBlock(language: string, codeString: string)",
  Separator: 'Separator(orientation?: "horizontal"|"vertical", decorative?: boolean)',
  SingleStackedBarChart: "SingleStackedBarChart(labels: string[], values: number[])",
  Series: "Series(category: string, values: number[])",
  BarChart: 'BarChart(labels: string[], series: Series[], variant?: "grouped"|"stacked", xLabel?, yLabel?, height?)',
  HorizontalBarChart: 'HorizontalBarChart(labels: string[], series: Series[], variant?: "grouped"|"stacked", xLabel?, yLabel?)',
  LineChart: 'LineChart(labels: string[], series: Series[], variant?: "linear"|"natural"|"step", xLabel?, yLabel?, height?)',
  PieChart: 'PieChart(labels: string[], values: number[], variant?: "pie"|"donut", appearance?)',
  Select: 'Select(name: string, items: SelectItem[], placeholder?, rules?, value?, size?)',
  SelectItem: "SelectItem(value: string, label: string)",
  TextCallout: 'TextCallout(variant?: "neutral"|"info"|"warning"|"success"|"danger", title?, description?)',
  Tabs: "Tabs(items: TabItem[])",
  TabItem: "TabItem(value: string, trigger: string, content: Component[])",
  Accordion: "Accordion(items: AccordionItem[])",
  AccordionItem: "AccordionItem(value: string, trigger: string, content: Component[])",
  SwitchGroup: 'SwitchGroup(name: string, items: SwitchItem[], variant?: "clear"|"card"|"sunk", value?)',
  SwitchItem: "SwitchItem(label?, description?, name: string, defaultChecked?: boolean)",
  Form: "Form(name: string, buttons: Buttons, fields: FormControl[])",
  FormControl: "FormControl(label: string, input: Input|TextArea|OptionCards|RadioGroup|CheckBoxGroup, hint?: string)",
  OptionCards: 'OptionCards(name: string, type?: "single"|"multiple", items: OptionCard[], rules?, defaultValue?)',
  OptionCard: "OptionCard(value: string, title: string, subtitle?: string, topContent?, disabled?: boolean)",
  RadioGroup: "RadioGroup(name: string, items: RadioItem[], defaultValue?: string, rules?, value?)",
  RadioItem: "RadioItem(label: string, description: string, value: string)",
  CheckBoxGroup: "CheckBoxGroup(name: string, items: CheckBoxItem[], rules?, value?)",
  CheckBoxItem: "CheckBoxItem(label: string, description: string, name: string, defaultChecked?: boolean)",
  Input: 'Input(name: string, placeholder?: string, type?: "text"|"email"|"password"|"number"|"url", rules?, value?)',
  TextArea: "TextArea(name: string, placeholder?: string, rows?: number, rules?, value?)",
};
