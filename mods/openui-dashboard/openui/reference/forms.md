# OpenUI Lang Reference — Forms

## Component Signatures

Arguments marked with ? are optional. Sub-components can be inline or referenced.

Label(text: string) — Text label.
OptionCards(name: string, type?: "single" | "multiple", items: OptionCard[], rules?: any, defaultValue?: string | string[]) — Selectable card options. type: "single" (default) | "multiple". items: OptionCard[].
OptionCard(value: string, title: string, subtitle?: string, topContent?: any, disabled?: boolean) — Selectable option card inside OptionCards: value, title, optional subtitle.
Chips(name: string, type?: "single" | "multiple", items?: any[], rules?: any, defaultValue?: string | string[]) — Compact selectable pill chips. type: "single"|"multiple" (default "multiple").
ChipItem(value: string, label: string, icon?: any, disabled?: boolean) — One selectable chip inside Chips: value, label, optional icon, disabled.
CheckBoxGroup(name: string, items: CheckBoxItem[], rules?: any, value?: Record<string, boolean>) — Multi-choice checkbox group.
CheckBoxItem(label: string, description: string, name: string, defaultChecked?: boolean) — One checkbox inside CheckBoxGroup: label, description, name, optional defaultChecked.
Select(name: string, items: SelectItem[], placeholder?: string, rules?: any, value?: string, size?: "small" | "medium" | "large") — Dropdown selector inside FormControl: name, items (SelectItem[]), optional placeholder.
SelectItem(value: string, label: string) — Option inside Select: value and label.
Slider(name: string, variant: "continuous" | "discrete", min: number, max: number, step?: number, defaultValue?: number[], label?: string, rules?: any, value?: any) — Numeric slider input: name, variant ("continuous"|"discrete"), min, max, optional step, defaultValue, label.
DatePicker(name: string, mode?: "single" | "range", rules?: any, value?: any) — Date picker input: name, optional mode ("single"|"range"), rules, value.
Input(name: string, placeholder?: string, type?: "text" | "email" | "password" | "number" | "url", rules?: any, value?: string) — Single-line text input inside a FormControl.
IconButton(name: string, icon: any, action?: any, variant?: "primary" | "secondary" | "tertiary", size?: "extra-small" | "small" | "medium" | "large", shape?: "square" | "circle") — Icon-only button. name is the accessible/action label; icon is an Icon; action fires on click.
