// Fixture test suite for packages/openui-herdr-js + mods/openui-dashboard/core.js.
// Exercises all 83 OpenUI components, incremental Edit Mode patches, form defaults,
// Action([...]) unwrapping, IconButton/EditableTable controls, dangling-ref rejection,
// and config.json filtering.

import assert from "node:assert/strict";
import { createOpenUI } from "../mods/openui-dashboard/lang-core.js";
import { createOpenUIHerdrLibrary } from "../packages/openui-herdr-js/library.js";
import { generateProgressivePrompt } from "../packages/openui-progressive-prompt/index.js";
import {
  analyzeControls,
  buildFormPayload,
  extractButtonAction,
  formatAnswers,
  tryMergeAndParse,
} from "../mods/openui-dashboard/core.js";

const ui = createOpenUI();
const { library, componentSignatures } = createOpenUIHerdrLibrary(ui);
const parser = ui.createParser(library.toJSONSchema(), "Stack");

const ALL_COMPONENTS_FIXTURE = `
root = Stack([hdr, ihdr, lbl1, md, mmd1, call1, call2, sep, tags, tag1, ic1, steps, tbl, etbl, elist, list1, code1, media_card, cards_card, charts, tabs1, acc1, car1, mod1, form1, btns1, ibtn1, ibtn_url, btn_url])
hdr = CardHeader("Kitchen Sink", "All 83 components")
ihdr = InlineHeader("Section", "Compact inline header")
lbl1 = Label("Standalone label")
md = MarkDownRenderer("Hello **world** with \`inline code\`")
mmd1 = MermaidDiagram("flowchart TD\\n  A[Start] --> B[Done]", "Sample flow")
call1 = Callout("info", "Info callout", "Details here")
call2 = TextCallout("warning", "Heads up", "Short note")
sep = Separator()
tags = TagBlock(["ready", "beta"])
tag1 = Tag("v1.0", Icon("rocket", "status"), "sm", "success")
ic1 = Icon("circle-check", "status")
steps = Steps([StepsItem("Step 1", "Parse"), StepsItem("Step 2", "Render")])
tbl = Table([Col("File", ["a.js", "b.js"], "string"), Col("Added", [12, 4], "number")])
etbl = EditableTable("env_vars", [{ type: "text", key: "k", header: "Key" }, { type: "select", key: "v", header: "Mode", options: [{ value: "dev", label: "Dev" }, { value: "prod", label: "Prod" }] }], [{ id: "r1", values: ["API_URL", "dev"] }])
elist = EntityList([{ left: "Branch", right: "main", rightVariant: "text" }, { left: "Commits", right: "42", rightVariant: "number" }], "default", { left: "Field", right: "Value" }, { left: "Total", right: "42", rightVariant: "number" })
list1 = ListBlock([ListItem("Item A", "First item"), ListItem("Item B", "Second item")])
code1 = CodeBlock("js", "console.log(42);")

media_card = Card([img1, imgb1, imgg1])
img1 = Image("Sample alt", "https://example.com/a.png")
imgb1 = ImageBlock("https://example.com/b.png", "Block image")
imgg1 = ImageGallery([{ src: "https://example.com/1.png", alt: "One", details: "Detail 1" }, { src: "https://example.com/2.png", alt: "Two" }])

cards_card = Card([snip_blk, ov_blk, ctx_blk, comp_blk, vis_blk, txt1, btxt1, itxt1, imgtxt1, imgtxtl1, mi1, mis1])
txt1 = Text("number", "1,284", "+12%", "metric", "md")
btxt1 = BoldText("text", "Healthy", "99.98%", "text", "lg")
itxt1 = IconText(Icon("zap"), "info", "m", "Throughput", "req/s", true, "horizontal")
imgtxt1 = ImageText("https://example.com/av.png", "Avatar", "Alice", "Maintainer", false, "horizontal", 32)
imgtxtl1 = ImageTextLarge("https://example.com/banner.png", "Banner", "Release 2.0", "Highlights")
mi1 = MetricIndicatorInline("$42.8k", "MRR", { direction: "up", value: 14 })
mis1 = MetricIndicatorWithStrikethrough("$19", "per seat", "$29", { direction: "down", value: 34 })
snip_blk = SnippetCardBlock([SnippetCardItem("s1", IconText(Icon("cpu"), "neutral", "s", "CPU"), BoldText("number", "38%")), SnippetCardItem("s2", IconText(Icon("database"), "success", "s", "RAM"), Text("number", "6.2 GB"))])
ov_blk = OverviewCardBlock([OverviewCardItem("o1", IconText(Icon("activity"), "info", "s", "Latency"), MetricIndicatorInline("42ms", "p95", { direction: "down", value: 8 })), OverviewCardItem("o2", Text("text", "Uptime"), MetricIndicatorInline("99.9%", "30d"))])
ctx_blk = ContextCardBlock([ContextCardItem("c1", "Summary", "All checks **passed**.", "gray"), ContextCardItem("c2", Tag("Note", null, "sm", "info"), "Ready to ship.")])
comp_blk = CompositeCardBlock([CompositeCardItem("cc1", IconText(Icon("rocket"), "success", "m", "Starter"), [Text("text", "Includes all 82 components")], { price: MetricIndicatorWithStrikethrough("$0", "forever", "$10") }), CompositeCardItem("cc2", Text("text", "Pro"), [BoldText("text", "Priority support")])])
vis_blk = VisualCardBlock([VisualCardItem(BoldText("text", "Dark Mode", "Native GPUI tokens"), "v1", "https://example.com/dark.png", Tag("New", null, "sm", "info"), "Dark preview"), VisualCardItem(BoldText("text", "Light Mode", "High contrast"), "v2")])

charts = Card([c_stack, c_bar, c_hbar, c_line, c_area, c_radar, c_pie, c_radial, c_scatter, s_unused])
c_stack = SingleStackedBarChart(["Pass", "Skip"], [18, 2])
c_bar = BarChart(["Mon", "Tue"], [Series("Commits", [4, 7])])
c_hbar = HorizontalBarChart(["API", "UI"], [Series("Files", [6, 9])])
c_line = LineChart(["v1", "v2", "v3"], [Series("Latency", [120, 95, 80])])
c_area = AreaChart(["Q1", "Q2", "Q3"], [Series("Users", [100, 180, 260])])
c_radar = RadarChart(["Speed", "Craft", "Docs"], [Series("v1", [80, 70, 60]), Series("v2", [95, 92, 88])])
c_pie = PieChart(["JS", "MD"], [80, 20])
c_radial = RadialChart(["Coverage", "Pass Rate"], [92, 100])
c_scatter = ScatterChart([ScatterSeries("Builds", [Point(1, 12, 4), Point(2, 18, 8)])], "Run", "Duration")
s_unused = Slice("Other", 5)

tabs1 = Tabs([TabItem("t1", "Overview", [TextContent("Tab 1 body")]), TabItem("t2", "Details", [TextContent("Tab 2 body")])])
acc1 = Accordion([AccordionItem("a1", "More info", [TextContent("Hidden details")])])
car1 = Carousel([[TextContent("Slide 1")], [TextContent("Slide 2")]], "card")
mod1 = Modal("Confirm", true, [TextContent("Modal body")], "sm")

form1 = Form("release", form_btns, [fc_opt, fc_chips, fc_rad, fc_chk, fc_sw, fc_sel, fc_sl, fc_dp, fc_in, fc_ta])
fc_opt = FormControl("Target", OptionCards("target", "single", [OptionCard("staging", "Staging", "Safe"), OptionCard("prod", "Prod", "Live")], null, "staging"))
fc_chips = FormControl("Tags", Chips("tags", "multiple", [ChipItem("ui", "UI", Icon("layers")), ChipItem("cli", "CLI")], null, ["ui"]))
fc_rad = FormControl("Mode", RadioGroup("mode", [RadioItem("Fast", "Low latency", "fast"), RadioItem("Full", "Thorough", "full")], null, "fast"))
fc_chk = FormControl("Checks", CheckBoxGroup("checks", [CheckBoxItem("Lint", "Run eslint", "lint", true), CheckBoxItem("Tests", "Run suite", "tests", false)]))
fc_sw = FormControl("Flags", SwitchGroup("flags", [SwitchItem("Dry run", "No side effects", "dry", true)]))
fc_sel = FormControl("Region", Select("region", [SelectItem("us-east", "US East"), SelectItem("eu-west", "EU West")], "Choose region", null, "us-east"))
fc_sl = FormControl("Concurrency", Slider("concurrency", "discrete", 1, 10, 1, [4], "Workers"))
fc_dp = FormControl("Ship Date", DatePicker("ship_date", "single", null, "2026-12-20"))
fc_in = FormControl("Tag", Input("tag", "v1.0.0", "text", null, "v1.0.0"))
fc_ta = FormControl("Notes", TextArea("notes", "Optional notes", 3, null, ""))
form_btns = Buttons([Button("Stage release", Action([@ToAssistant("Release plan")]))])
btns1 = Buttons([Button("Approve", @ToAssistant("Approved")), Button("Hold", @ToAssistant("Hold off"), "secondary")])
ibtn1 = IconButton("Refresh", Icon("refresh-cw"), @ToAssistant("Refresh data"), "secondary", "small", "circle")
ibtn_url = IconButton("External", Icon("external-link"), @OpenUrl("https://openui.com"), "tertiary", "small", "square")
btn_url = Button("Docs", @OpenUrl("https://openui.com"), "tertiary")
`;

function collectTypeNames(node, out = new Set()) {
  if (!node || typeof node !== "object") return out;
  if (node.type === "element" && node.typeName) out.add(node.typeName);
  const props = node.props ?? {};
  for (const val of Object.values(props)) {
    if (Array.isArray(val)) {
      for (const item of val) collectTypeNames(item, out);
    } else if (val && typeof val === "object") {
      if (val.type === "element") collectTypeNames(val, out);
      else {
        for (const sub of Object.values(val)) {
          if (sub && typeof sub === "object" && sub.type === "element") collectTypeNames(sub, out);
        }
      }
    }
  }
  return out;
}

// 1. Parse all 83 components cleanly
const res1 = tryMergeAndParse(ui, parser, "", ALL_COMPONENTS_FIXTURE);
assert.equal(res1.ok, true, `Fixture failed to parse: ${JSON.stringify(res1.parsed?.meta)}`);
assert.equal(res1.parsed.root.typeName, "Stack");
const allSigNames = Object.keys(componentSignatures);
assert.equal(allSigNames.length, 83, `Expected 83 component signatures, got ${allSigNames.length}`);

const seenTypes = collectTypeNames(res1.parsed.root);
const missingFromFixture = allSigNames.filter((n) => !seenTypes.has(n));
assert.deepEqual(missingFromFixture, [], `Fixture missing component types: ${missingFromFixture.join(", ")}`);

// 2. Control analysis + OpenUrl exclusion + Action([...]) unwrapping + form defaults
const analysis = analyzeControls(res1.parsed.root, res1.merged);
// Controls: etbl (editable_table) + form1 (form) + its RadioGroup (a question of its own)
// + btns1 (buttons) + ibtn1 (button); ibtn_url & btn_url excluded
assert.equal(analysis.controls.length, 5, `Expected 5 interactive controls, got ${analysis.controls.length}`);
assert.ok(analysis.controls.some((c) => c.kind === "choice"), "Expected RadioGroup question control");
assert.ok(analysis.controls.some((c) => c.kind === "editable_table"), "Expected EditableTable control");
assert.ok(analysis.controls.some((c) => c.kind === "button"), "Expected IconButton control");

const formCtrl = analysis.controls.find((c) => c.kind === "form");
assert.ok(formCtrl, "Expected form control");
const formMeta = analysis.formMeta.get(formCtrl.key);
assert.equal(formMeta.message, "Release plan", "Expected Action([@ToAssistant(...)]) to unwrap");
const defaultPayload = buildFormPayload(formMeta, new Map());
assert.match(defaultPayload.message, /Release plan/);
assert.match(defaultPayload.message, /target: staging/);
assert.match(defaultPayload.message, /tags: ui/);
assert.match(defaultPayload.message, /checks: lint/);
assert.match(defaultPayload.message, /flags: dry/);
assert.match(defaultPayload.message, /region: us-east/);
assert.match(defaultPayload.message, /concurrency: 4/);
assert.match(defaultPayload.message, /ship_date: 2026-12-20/);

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

// 5. Answer formatting includes [openui-dashboard] + additional context
const formatted = formatAnswers([defaultPayload], "Also check dark mode");
assert.ok(formatted.startsWith("[openui-dashboard]\n"));
assert.match(formatted, /Additional context \/ questions:\nAlso check dark mode/);

// 6. Config filtering omits components removed from config.groups
const { library: noPieLib } = createOpenUIHerdrLibrary(ui, {
  groups: [
    { name: "Charts", summary: "Charts", components: ["BarChart", "Series"] },
  ],
});
const noPieParser = ui.createParser(noPieLib.toJSONSchema(), "Stack");
const chartCheck = tryMergeAndParse(
  ui,
  noPieParser,
  "",
  `root = Stack([p])\np = PieChart(["A", "B"], [1, 2])`
);
assert.equal(chartCheck.ok, false, "Expected PieChart to be rejected when omitted from config.groups");

// 7. Direct extractButtonAction handles both @OpenUrl and IconButton name fallback
const openUrlNode = res1.parsed.root.props.children.at(-1);
assert.deepEqual(extractButtonAction(openUrlNode), {
  kind: "open_url",
  label: "Docs",
  url: "https://openui.com",
});
const iconOpenUrlNode = res1.parsed.root.props.children.at(-2);
assert.deepEqual(extractButtonAction(iconOpenUrlNode), {
  kind: "open_url",
  label: "External",
  url: "https://openui.com",
});

// 8. Progressive prompt generator covers all 83 components + auto-buckets custom components
const { components: allComponents, componentGroups, coreComponents } = createOpenUIHerdrLibrary(ui);
const customComp = ui.defineComponent({
  name: "CustomBadge",
  props: ui.z.object({ label: ui.z.string() }),
  description: "A custom user-defined badge",
});
const prog = generateProgressivePrompt(ui, [...allComponents, customComp], {
  coreComponents,
  groups: componentGroups,
});
assert.equal(prog.stats.totalComponents, 84);
assert.equal(prog.stats.coreCount, 31);
assert.equal(prog.stats.referenceCount, 53);
assert.ok(prog.references.some((r) => r.file === "custom.md" && r.components.includes("CustomBadge")));
assert.ok(!prog.references.some((r) => r.markdown.includes("## Syntax Rules")), "Reference files should not repeat Syntax Rules");
assert.ok(!prog.references.some((r) => r.markdown.includes("## Hoisting & Streaming")), "Reference files should not repeat Hoisting & Streaming");

console.log(`PASS: openui-herdr-js fixture suite (${seenTypes.size}/83 components exercised, 8 test groups)`);
