# openui-herdr-js

Native GPUI renderer and component library for [OpenUI Lang](https://openui.com) inside [Herdr](https://herdr.dev) mods.

## What it provides

- `library.js` — 82 OpenUI component schemas (full parity with `@openuidev/react-ui`'s `openuiLibrary`) built with `@openuidev/lang-core`.
- `prompt.js` — progressive OpenUI Lang system-prompt generator (`generateProgressivePrompt`) that splits any OpenUI library into a compact core prompt + deduplicated per-category reference docs (Node-safe, zero GPUI dependency).
- `renderer.js` + `render-{shared,layout,content,cards,charts,forms}.js` — modular pure GPUI renderer (`gpui-kit` + `gpui-base`) with zero app-specific coupling. State, form edits, and actions are wired through a plain `callbacks` object.
- `ui-tokens.js` — Herdr typography (`TYPE`, `COMPACT_TYPE`) and radius (`RADIUS`) scale.

## Progressive prompt generation (Node or Herdr)

```js
import * as lc from "@openuidev/lang-core";
import { z } from "zod";
import { createOpenUIHerdrLibrary } from "openui-herdr-js/library";
import { generateProgressivePrompt } from "openui-herdr-js/prompt";

const ui = { ...lc, z };
const { components } = createOpenUIHerdrLibrary(ui);
const { core, references } = generateProgressivePrompt(ui, components);
// core.markdown -> compact core prompt + reference index table
// references    -> [{ file, title, summary, components, signatures, markdown }, ...]
```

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
