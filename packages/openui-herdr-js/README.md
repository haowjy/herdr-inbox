# openui-herdr-js

Native GPUI renderer and component library for [OpenUI Lang](https://openui.com) inside [Herdr](https://herdr.dev) mods.

## What it provides

- `library.js` — the 82 OpenUI component schemas from `@openuidev/react-ui`'s `openuiLibrary` plus `MermaidDiagram` built with `@openuidev/lang-core`, plus `DEFAULT_CORE_COMPONENTS` (39 dashboard-core component names) and `COMPONENT_GROUPS` (5 default category groups for prompt splitting).
- `renderer.js` + `render-{shared,layout,content,cards,charts,forms}.js` — pure GPUI renderer (`gpui-kit` + `gpui-base`) with no app-specific coupling. State, form edits, and actions pass through a plain `callbacks` object.
- `actions.js` — pure button-action parser (`extractButtonAction`, no GPUI or Herdr imports).
- `ui-tokens.js` — Herdr typography (`TYPE`, `COMPACT_TYPE`) and radius (`RADIUS`) scale.

> Progressive OpenUI Lang prompt generation lives in the sibling package [packages/openui-progressive-prompt](../openui-progressive-prompt/README.md).

## Using it in your own Herdr mod

Because Herdr mods install as self-contained folders without `npm install`, copy `packages/openui-herdr-js/*.js` into a subfolder of your mod (for example `mods/my-mod/openui-herdr-js/`), alongside a bundled `@openuidev/lang-core` (see `scripts/bundle-lang-core.mjs`).

```js
import { createOpenUI } from "./lang-core.js";
import { createOpenUIHerdrLibrary, renderOpenUI } from "./openui-herdr-js/index.js";

const ui = createOpenUI();
const { library } = createOpenUIHerdrLibrary(ui);
const parser = ui.createParser(library.toJSONSchema(), "Stack");
const parsed = parser.parse(ouiSource);

// `page` is your view model holding `parsed` (and optional `sentMap`, `staged`, `highlightIds`).
// `renderOpenUI` returns a GPUI `Div` element.
const el = renderOpenUI(
  { parsed },
  {
    interactive: true,   // false disables click/edit handlers (e.g. sidebar previews)
    compact: false,      // true uses tighter typography and spacing
    idPrefix: "my-mod",  // prefixes GPUI element IDs so multiple views never collide
    // Optional: returns a View-owned InputState / TextareaState for Form text fields
    getTextState: (formKey, fieldName, spec) => view.getTextState(formKey, fieldName, spec),
    callbacks: {
      getUiState: (key, fallback) => uiState.get(key) ?? fallback,
      setUiState: (key, value) => uiState.set(key, value),
      getFormField: (formKey, fieldName, fallback) => formState.get(`${formKey}:${fieldName}`) ?? fallback,
      setFormField: (formKey, fieldName, value) => formState.set(`${formKey}:${fieldName}`, value),
      onFormSubmit: (formKey, label, message) => handleSubmit(formKey, label, message),
      onAction: (ctrlKey, label, message) => handleAction(ctrlKey, label, message),
    },
  }
);
```

All `callbacks` and `getTextState` are optional when `interactive: false`. When `interactive: true`, `getUiState`/`setUiState` drive interactive UI state (tabs, accordions, modals, carousels), `getFormField`/`setFormField` store form values, and `onFormSubmit`/`onAction` receive user submissions.
