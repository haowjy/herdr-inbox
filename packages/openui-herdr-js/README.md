# openui-herdr-js

Native GPUI renderer and component library for [OpenUI Lang](https://openui.com) inside [Herdr](https://herdr.dev) mods.

## What it provides

- `library.js` — 43 OpenUI component schemas (`Stack`, `Card`, `CardHeader`, `TextContent`, `MarkDownRenderer`, `Callout`, `TextCallout`, `Steps`, `TagBlock`, `Table`, `ListBlock`, `CodeBlock`, `Separator`, `SingleStackedBarChart`, `BarChart`, `HorizontalBarChart`, `LineChart`, `PieChart`, `Tabs`, `Accordion`, `Form`, `OptionCards`, `RadioGroup`, `CheckBoxGroup`, `SwitchGroup`, `Select`, `Input`, `TextArea`, `Buttons`, `Button`) built with `@openuidev/lang-core`.
- `renderer.js` — pure GPUI renderer (`gpui-kit` + `gpui-base`) with zero app-specific coupling. State, form edits, and actions are wired through a plain `callbacks` object.
- `ui-tokens.js` — Herdr typography (`TYPE`, `COMPACT_TYPE`) and radius (`RADIUS`) scale.

## Usage in a Herdr mod

```js
import { createOpenUIHerdrLibrary, renderOpenUI } from "./openui-herdr-js/index.js";

const el = renderOpenUI(page, {
  interactive: true,
  compact: false,
  idPrefix: "my-mod",
  getTextState: (formKey, fieldName, spec) => myView.getTextState(formKey, fieldName, spec),
  callbacks: {
    getUiState: (key, fallback) => myStore.getUiState(key, fallback),
    setUiState: (key, value) => myStore.setUiState(key, value),
    getFormField: (formKey, fieldName, fallback) => myStore.getFormField(formKey, fieldName, fallback),
    setFormField: (formKey, fieldName, value) => myStore.setFormField(formKey, fieldName, value),
    onFormSubmit: (formKey, label, message) => myStore.submitForm(formKey, label, message),
    onAction: (ctrlKey, label, message) => myStore.handleAction(ctrlKey, label, message),
  },
});
```

Because Herdr mods install as self-contained folders without `npm install`, `herdr-inbox`'s build (`npm run build`) copies `packages/openui-herdr-js/` into `mods/herdr-inbox/openui-herdr-js/`.
