# herdr-inbox Reference — Forms & Interactive Controls

> Generated from `library.js` + `config.json`.

## Signatures

- `Form(name: string, buttons: Buttons, fields: FormControl[])`
- `FormControl(label: string, input: Input|TextArea|OptionCards|RadioGroup|CheckBoxGroup, hint?: string)`
- `Label(text: string)`
- `OptionCards(name: string, type?: "single"|"multiple", items: OptionCard[], rules?, defaultValue?)`
- `OptionCard(value: string, title: string, subtitle?: string, topContent?, disabled?: boolean)`
- `Chips(name: string, type?: "single"|"multiple", items: ChipItem[], rules?, defaultValue?)`
- `ChipItem(value: string, label: string, icon?, disabled?: boolean)`
- `RadioGroup(name: string, items: RadioItem[], defaultValue?: string, rules?, value?)`
- `RadioItem(label: string, description: string, value: string)`
- `CheckBoxGroup(name: string, items: CheckBoxItem[], rules?, value?)`
- `CheckBoxItem(label: string, description: string, name: string, defaultChecked?: boolean)`
- `SwitchGroup(name: string, items: SwitchItem[], variant?: "clear"|"card"|"sunk", value?)`
- `SwitchItem(label?, description?, name: string, defaultChecked?: boolean)`
- `Select(name: string, items: SelectItem[], placeholder?, rules?, value?, size?)`
- `SelectItem(value: string, label: string)`
- `Slider(name: string, variant: "continuous"|"discrete", min: number, max: number, step?: number, defaultValue?: number[], label?, rules?, value?)`
- `DatePicker(name: string, mode?: "single"|"range", rules?, value?)`
- `Input(name: string, placeholder?: string, type?: "text"|"email"|"password"|"number"|"url", rules?, value?)`
- `TextArea(name: string, placeholder?: string, rows?: number, rules?, value?)`
- `IconButton(name: string, icon: Icon, action?, variant?: "primary"|"secondary"|"tertiary", size?, shape?: "square"|"circle")`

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
SwitchGroup(name: string, items: SwitchItem[], variant?: "clear" | "card" | "sunk", value?: Record<string, boolean>) — Group of boolean toggle switches inside a Form.
SwitchItem(label?: string, description?: string, name: string, defaultChecked?: boolean) — Individual toggle switch inside SwitchGroup: label, description, name, optional defaultChecked.
Select(name: string, items: SelectItem[], placeholder?: string, rules?: any, value?: string, size?: "small" | "medium" | "large") — Dropdown selector inside FormControl: name, items (SelectItem[]), optional placeholder.
SelectItem(value: string, label: string) — Option inside Select: value and label.
Form(name: string, buttons: Buttons, fields: FormControl[]) — Interactive form (counts as one control). Positional args: Form(name, buttons, fields). Submitting sends the button message followed by one `field: value` line per filled field.
FormControl(label: string, input: any, hint?: string) — Labeled field wrapper inside a Form: label, input component, optional hint.
OptionCards(name: string, type?: "single" | "multiple", items: OptionCard[], rules?: any, defaultValue?: string | string[]) — Selectable card options. type: "single" (default) | "multiple". items: OptionCard[].
OptionCard(value: string, title: string, subtitle?: string, topContent?: any, disabled?: boolean) — Selectable option card inside OptionCards: value, title, optional subtitle.
RadioGroup(name: string, items: RadioItem[], defaultValue?: string, rules?: any, value?: string) — Single-choice radio button group.
RadioItem(label: string, description: string, value: string) — One radio option inside RadioGroup: label, description, value.
CheckBoxGroup(name: string, items: CheckBoxItem[], rules?: any, value?: Record<string, boolean>) — Multi-choice checkbox group.
CheckBoxItem(label: string, description: string, name: string, defaultChecked?: boolean) — One checkbox inside CheckBoxGroup: label, description, name, optional defaultChecked.
Input(name: string, placeholder?: string, type?: "text" | "email" | "password" | "number" | "url", rules?: any, value?: string) — Single-line text input inside a FormControl.
TextArea(name: string, placeholder?: string, rows?: number, rules?: any, value?: string) — Multi-line text area inside a FormControl.
Label(text: string) — Text label.
IconButton(name: string, icon: any, action?: any, variant?: "primary" | "secondary" | "tertiary", size?: "extra-small" | "small" | "medium" | "large", shape?: "square" | "circle") — Icon-only button. name is the accessible/action label; icon is an Icon; action fires on click.
ChipItem(value: string, label: string, icon?: any, disabled?: boolean) — One selectable chip inside Chips: value, label, optional icon, disabled.
Chips(name: string, type?: "single" | "multiple", items?: any[], rules?: any, defaultValue?: string | string[]) — Compact selectable pill chips. type: "single"|"multiple" (default "multiple").
Slider(name: string, variant: "continuous" | "discrete", min: number, max: number, step?: number, defaultValue?: number[], label?: string, rules?: any, value?: any) — Numeric slider input: name, variant ("continuous"|"discrete"), min, max, optional step, defaultValue, label.
DatePicker(name: string, mode?: "single" | "range", rules?: any, value?: any) — Date picker input: name, optional mode ("single"|"range"), rules, value.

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
