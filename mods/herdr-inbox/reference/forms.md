# herdr-inbox Reference — Forms & Interactive Controls

> Generated via `@openuidev/lang-core` from `library.js` + `config.json`.

## Component Signatures

Arguments marked with ? are optional. Sub-components can be inline or referenced; prefer references for better streaming.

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
