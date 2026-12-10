import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import * as lc from "@openuidev/lang-core";
import { z } from "zod";
import { createOpenUIHerdrLibrary } from "../packages/openui-herdr-js/library.js";
import { generateProgressivePrompt } from "../packages/openui-herdr-js/prompt.js";

const repoRoot = path.resolve(import.meta.dirname, "..");
const modDir = path.join(repoRoot, "mods", "herdr-inbox");
const outDir = path.join(modDir, "openui");
const refDir = path.join(outDir, "reference");
const configPath = path.join(modDir, "config.json");
const outPath = path.join(outDir, "PROMPT.md");

const ui = { ...lc, z };
const config = JSON.parse(await readFile(configPath, "utf8"));
const { components: enabledComponents } = createOpenUIHerdrLibrary(ui, config);

const result = generateProgressivePrompt(ui, enabledComponents, {
  root: "Stack",
  coreComponents: config.coreComponents,
  groups: config.promptGroups,
  referenceDir: "reference",
  headerPrefix: "OpenUI Lang Reference",
  promptOptions: {
    editMode: true,
    preamble:
      "Write OpenUI Lang statements in `.oui` patch files to build and update interactive dashboards.",
  },
});

const promptDoc = result.core.markdown;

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
