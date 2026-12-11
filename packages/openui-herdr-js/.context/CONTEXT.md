# Renderer: parity with @openuidev/react-ui

This package reimplements `@openuidev/react-ui` in GPUI. Every component should look and behave the way React renders it, as far as GPUI allows. That includes the 52 components that agents see only in `mods/openui-dashboard/openui/reference/*.md`: the owner chose to keep them and hold them to React rather than cut them. An agent picks a component from the reference expecting OpenUI's rendering.

## Where it differs on purpose

These differences wait on the owner's decision. A parity pass leaves them alone:

- Chart colors come from herdr's theme palette, not React's blue ramp.
- Type sizes are herdr's 12–13 px, not React's 16 px.
- `Slice` in chart labels isn't supported.

## How to check parity

A pass that grades its own screenshots isn't evidence. One such pass claimed near-parity for almost every component. An independent audit then found every group well short, plus real defects:

- remote images never loaded
- password text showed
- keyboard handlers never fired
- RadialChart's ring order was reversed

What worked:

- **Side by side:** run React's Storybook (`packages/react-ui` in the thesys `openui` repo) headless and drive it with a browser agent. Run ours in `scripts/sandbox`. Screenshot the same data at the same width.
- **Measured values:** take sizes, spacing and colors from React's source or its computed styles, not by eye.
- **Lang's props, not the story's:** stories set props that OpenUI Lang never passes (`tickVariant`, `height`, `legendVariant`, …), so reset them to what `genui-lib` passes. Lang's `BarChart`, `LineChart` and `AreaChart` render React's `*Condensed` components (`genui-lib/Charts/*Condensed.ts`); compare against those.
- **Behavior too:** check hover, Tab order, arrow keys, Escape and focus rings.
- **A separate auditor:** an agent that didn't write the change runs the audit and saves React and ours side by side for each component.

GPUI behavior that shapes this code, such as single-use elements, scroll heights and text weight, is listed under "Watch out" in `RECIPE.md`.
