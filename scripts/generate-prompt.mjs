import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import * as lc from "@openuidev/lang-core";
import { z } from "zod";
import { createInboxLibrary } from "../packages/openui-herdr-js/library.js";
import {
  DEFAULT_COMPONENT_GROUPS,
  DEFAULT_CORE_COMPONENTS,
  generateProgressivePrompt,
} from "../packages/openui-herdr-js/prompt.js";

const repoRoot = path.resolve(import.meta.dirname, "..");
const modDir = path.join(repoRoot, "mods", "herdr-inbox");
const outDir = path.join(modDir, "openui");
const refDir = path.join(outDir, "reference");
const configPath = path.join(modDir, "config.json");
const outPath = path.join(outDir, "PROMPT.md");

const ui = { ...lc, z };
const { components: allComponents } = createInboxLibrary(ui);
const config = JSON.parse(await readFile(configPath, "utf8"));

const enabledNames =
  Array.isArray(config.components) && config.components.length > 0
    ? config.components
    : allComponents.map((c) => c.name);
const enabledSet = new Set(enabledNames);
if (!enabledSet.has("Stack")) enabledSet.add("Stack");

const enabledComponents = allComponents.filter((c) => enabledSet.has(c.name));

const result = generateProgressivePrompt(ui, enabledComponents, {
  root: "Stack",
  coreComponents: DEFAULT_CORE_COMPONENTS,
  groups: DEFAULT_COMPONENT_GROUPS,
  referenceDir: "reference",
  headerPrefix: "OpenUI Lang Reference",
});

const header = [
  "# OpenUI Lang — Progressive System Prompt",
  "",
  `> Generated via \`openui-herdr-js/prompt\` from \`config.json\` (${result.stats.totalComponents} components: ${result.stats.coreCount} core + ${result.stats.referenceCount} across ${result.stats.referenceFiles} reference files). Edit \`config.json\` and run \`npm run prompt\` to customize.`,
  "",
].join("\n");

const promptDoc = `${header}${result.core.markdown}`;

if (process.argv.includes("--json")) {
  console.log(
    JSON.stringify(
      { prompt: promptDoc, references: result.references, stats: result.stats },
      null,
      2
    )
  );
} else if (process.argv.includes("--stdout")) {
  process.stdout.write(promptDoc);
} else {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(refDir, { recursive: true });
  for (const ref of result.references) {
    await writeFile(path.join(refDir, ref.file), ref.markdown);
  }
  await writeFile(outPath, promptDoc);
  console.log(
    `generated ${outPath} (${promptDoc.length} bytes) + ${result.references.length} reference files`
  );
}
