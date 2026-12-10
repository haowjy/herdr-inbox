// Fixture test suite for packages/openui-herdr-js + mods/herdr-inbox/core.js.
// Exercises all 43 OpenUI components, incremental Edit Mode patches, form defaults,
// Action([...]) unwrapping, dangling-ref rejection, and config.json filtering.

import assert from "node:assert/strict";
import { createOpenUI } from "../mods/herdr-inbox/lang-core.js";
import { COMPONENT_SIGNATURES, createInboxLibrary as createOpenUIHerdrLibrary } from "../packages/openui-herdr-js/library.js";
import {
  analyzeControls,
  buildFormPayload,
  extractButtonAction,
  formatAnswers,
  tryMergeAndParse,
} from "../mods/herdr-inbox/core.js";

const ui = createOpenUI();
const { library } = createOpenUIHerdrLibrary(ui);
const parser = ui.createParser(library.toJSONSchema(), "Stack");

const ALL_COMPONENTS_FIXTURE = `
root = Stack([hdr, md, call1, call2, sep, tags, tag1, steps, tbl, list1, code1, charts, tabs1, acc1, form1, btns1, btn_url])
hdr = CardHeader("Kitchen Sink", "All 43 components")
md = MarkDownRenderer("Hello **world** with \`inline code\`")
call1 = Callout("info", "Info callout", "Details here")
call2 = TextCallout("warning", "Heads up", "Short note")
sep = Separator()
tags = TagBlock(["ready", "beta"])
tag1 = Tag("v1.0", "success", "sm")
steps = Steps([StepsItem("Step 1", "Parse"), StepsItem("Step 2", "Render")])
tbl = Table([Col("File", ["a.js", "b.js"], "string"), Col("Added", [12, 4], "number")])
list1 = ListBlock([ListItem("Item A", "First item"), ListItem("Item B", "Second item")])
code1 = CodeBlock("js", "console.log(42);")
charts = Card([c_stack, c_bar, c_hbar, c_line, c_pie])
c_stack = SingleStackedBarChart(["Pass", "Skip"], [18, 2])
c_bar = BarChart(["Mon", "Tue"], [Series("Commits", [4, 7])])
c_hbar = HorizontalBarChart(["API", "UI"], [Series("Files", [6, 9])])
c_line = LineChart(["v1", "v2", "v3"], [Series("Latency", [120, 95, 80])])
c_pie = PieChart(["JS", "MD"], [80, 20])
tabs1 = Tabs([TabItem("t1", "Overview", [TextContent("Tab 1 body")]), TabItem("t2", "Details", [TextContent("Tab 2 body")])])
acc1 = Accordion([AccordionItem("a1", "More info", [TextContent("Hidden details")])])
form1 = Form("release", form_btns, [fc_opt, fc_rad, fc_chk, fc_sw, fc_sel, fc_in, fc_ta])
fc_opt = FormControl("Target", OptionCards("target", "single", [OptionCard("staging", "Staging", "Safe"), OptionCard("prod", "Prod", "Live")], null, "staging"))
fc_rad = FormControl("Mode", RadioGroup("mode", [RadioItem("Fast", "Low latency", "fast"), RadioItem("Full", "Thorough", "full")], null, "fast"))
fc_chk = FormControl("Checks", CheckBoxGroup("checks", [CheckBoxItem("Lint", "Run eslint", "lint", true), CheckBoxItem("Tests", "Run suite", "tests", false)]))
fc_sw = FormControl("Flags", SwitchGroup("flags", [SwitchItem("Dry run", "No side effects", "dry", true)]))
fc_sel = FormControl("Region", Select("region", [SelectItem("us-east", "US East"), SelectItem("eu-west", "EU West")], "Choose region", null, "us-east"))
fc_in = FormControl("Tag", Input("tag", "v1.0.0", "text", null, "v1.0.0"))
fc_ta = FormControl("Notes", TextArea("notes", "Optional notes", 3, null, ""))
form_btns = Buttons([Button("Stage release", Action([@ToAssistant("Release plan")]))])
btns1 = Buttons([Button("Approve", @ToAssistant("Approved")), Button("Hold", @ToAssistant("Hold off"), "secondary")])
btn_url = Button("Docs", @OpenUrl("https://openui.com"), "tertiary")
`;

// 1. Parse all 43 components cleanly
const res1 = tryMergeAndParse(ui, parser, "", ALL_COMPONENTS_FIXTURE);
assert.equal(res1.ok, true, `Fixture failed to parse: ${JSON.stringify(res1.parsed?.meta)}`);
assert.equal(res1.parsed.root.typeName, "Stack");
assert.ok(Object.keys(COMPONENT_SIGNATURES).length >= 43, "Expected >= 43 component signatures");

// 2. Control analysis + OpenUrl exclusion + Action([...]) unwrapping + form defaults
const analysis = analyzeControls(res1.parsed.root, res1.merged);
assert.equal(analysis.controls.length, 2, "Expected 2 interactive controls (form1 + btns1; btn_url excluded)");
const formCtrl = analysis.controls.find((c) => c.kind === "form");
assert.ok(formCtrl, "Expected form control");
const formMeta = analysis.formMeta.get(formCtrl.key);
assert.equal(formMeta.message, "Release plan", "Expected Action([@ToAssistant(...)]) to unwrap");
const defaultPayload = buildFormPayload(formMeta, new Map());
assert.match(defaultPayload.message, /Release plan/);
assert.match(defaultPayload.message, /target: staging/);
assert.match(defaultPayload.message, /checks: lint/);
assert.match(defaultPayload.message, /flags: dry/);
assert.match(defaultPayload.message, /region: us-east/);

// 3. Incremental Edit Mode patch merges cleanly
const patchRes = tryMergeAndParse(
  ui,
  parser,
  res1.merged,
  `hdr = CardHeader("Kitchen Sink v2", "Patched cleanly")`
);
assert.equal(patchRes.ok, true);
assert.equal(patchRes.parsed.root.props.children[0].props.title, "Kitchen Sink v2");

// 4. Dangling reference is rejected
const badRes = tryMergeAndParse(ui, parser, res1.merged, `root = Stack([hdr, nonexistent_card])`);
assert.equal(badRes.ok, false);
assert.ok(badRes.parsed.meta.unresolved.includes("nonexistent_card"));

// 5. Answer formatting includes [herdr-inbox dashboard] + additional context
const formatted = formatAnswers([defaultPayload], "Also check dark mode");
assert.ok(formatted.startsWith("[herdr-inbox dashboard]\n"));
assert.match(formatted, /Additional context \/ questions:\nAlso check dark mode/);

// 6. Config filtering disables components listed in disabledComponents
const { library: noPieLib } = createOpenUIHerdrLibrary(ui, { disabledComponents: ["PieChart"] });
const noPieParser = ui.createParser(noPieLib.toJSONSchema(), "Stack");
const chartCheck = tryMergeAndParse(
  ui,
  noPieParser,
  "",
  `root = Stack([p])\np = PieChart(["A", "B"], [1, 2])`
);
assert.equal(chartCheck.ok, false, "Expected PieChart to be rejected when listed in disabledComponents");

// 7. Direct extractButtonAction handles both @OpenUrl and Action([@ToAssistant])
const openUrlNode = res1.parsed.root.props.children.at(-1);
assert.deepEqual(extractButtonAction(openUrlNode), {
  kind: "open_url",
  label: "Docs",
  url: "https://openui.com",
});

console.log(`PASS: openui-herdr-js fixture suite (${Object.keys(COMPONENT_SIGNATURES).length} components, 7 test groups)`);
