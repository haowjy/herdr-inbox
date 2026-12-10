// Progressive OpenUI Lang system-prompt generator.
// Pure function: takes any @openuidev/lang-core component list + group definitions
// and returns a JSON-serializable { core, references, stats } object (writes no files).
//
// Zero renderer / framework dependency — works with React, GPUI, Herdr, CLI, or web.

function slugifyGroupFile(name) {
  const slug = String(name || "group")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug || "group"}.md`;
}

function formatSignatureLines(specComponents, names) {
  return names
    .map((name) => {
      const spec = specComponents[name];
      if (!spec) return null;
      return spec.description
        ? `${spec.signature} — ${spec.description}`
        : spec.signature;
    })
    .filter(Boolean);
}

/**
 * Generate a progressively disclosed OpenUI Lang prompt set from any OpenUI
 * component list.
 *
 * @param {{ createLibrary: Function }} ui - `@openuidev/lang-core` module
 * @param {Array<{ name: string }>} components - defined OpenUI components
 * @param {object} [options]
 * @param {string} [options.root="Stack"] - root component name (always in core)
 * @param {string[]} [options.coreComponents] - component names included in the core prompt
 * @param {Array<{ name?: string, file: string, title?: string, summary: string, components?: string[], names?: string[] }>} [options.groups=[]]
 * @param {string} [options.referenceDir="reference"] - relative folder for index links
 * @param {boolean} [options.includeCustomGroup=true] - auto-bucket uncategorized components into `custom.md`
 * @param {Array<{ file: string, title: string, summary: string, markdown: string }>} [options.extraReferences=[]]
 * @param {object} [options.promptOptions] - forwarded to `library.prompt(...)` (e.g. `editMode`, `preamble`)
 * @param {string} [options.headerPrefix="OpenUI Lang Reference"]
 */
export function generateProgressivePrompt(ui, components, options = {}) {
  if (!ui || typeof ui.createLibrary !== "function") {
    throw new Error(
      "generateProgressivePrompt requires ui.createLibrary from @openuidev/lang-core"
    );
  }

  const root = options.root || "Stack";
  const coreNames = Array.isArray(options.coreComponents)
    ? options.coreComponents
    : [root];
  const groups = Array.isArray(options.groups) ? options.groups : [];
  const referenceDir = options.referenceDir ?? "reference";
  const includeCustomGroup = options.includeCustomGroup !== false;
  const extraReferences = Array.isArray(options.extraReferences)
    ? options.extraReferences
    : [];
  const promptOptions = { editMode: false, ...(options.promptOptions || {}) };
  const headerPrefix = options.headerPrefix || "OpenUI Lang Reference";

  const byName = new Map(components.map((c) => [c.name, c]));
  if (!byName.has(root)) {
    throw new Error(`Root component "${root}" not found in components list`);
  }

  // Single toSpec() call for every component signature in the library
  const fullLib = ui.createLibrary({ root, components });
  const specComponents = fullLib.toSpec()?.components ?? {};

  // Core prompt (Syntax Rules + core signatures + Edit Mode / Hoisting / Verification)
  const coreSet = new Set([root, ...coreNames.filter((n) => byName.has(n))]);
  const coreComponents = components.filter((c) => coreSet.has(c.name));
  const coreLib = ui.createLibrary({ root, components: coreComponents });
  const coreFullPrompt = coreLib.prompt(promptOptions).trim();
  const coreSignatures = [
    "## Component Signatures",
    "",
    ...formatSignatureLines(
      specComponents,
      coreComponents.map((c) => c.name)
    ),
  ].join("\n");

  // Assign remaining components into reference groups (plus auto-bucketed custom.md)
  const assigned = new Set(coreSet);
  const allGroups = groups.map((g) => {
    const file = g.file || slugifyGroupFile(g.name || g.title);
    return {
      file,
      title: g.title || g.name || file.replace(/\.md$/, ""),
      summary: g.summary || g.title || g.name || "",
      names: Array.isArray(g.components)
        ? g.components
        : Array.isArray(g.names)
          ? g.names
          : [],
    };
  });

  if (includeCustomGroup) {
    const groupedNames = new Set(allGroups.flatMap((g) => g.names));
    const uncategorized = components
      .map((c) => c.name)
      .filter((n) => !coreSet.has(n) && !groupedNames.has(n));
    if (uncategorized.length > 0) {
      allGroups.push({
        file: "custom.md",
        title: "Custom Components",
        summary: "Additional custom components registered in this library",
        names: uncategorized,
      });
    }
  }

  const references = [];
  for (const group of allGroups) {
    const activeNames = group.names.filter(
      (n) => byName.has(n) && !assigned.has(n)
    );
    for (const n of activeNames) assigned.add(n);
    if (activeNames.length === 0) continue;

    const lines = formatSignatureLines(specComponents, activeNames);
    const signatures = [
      "## Component Signatures",
      "",
      "Arguments marked with ? are optional. Sub-components can be inline or referenced.",
      "",
      ...lines,
    ].join("\n");

    const markdown = [
      `# ${headerPrefix} — ${group.title}`,
      "",
      signatures,
      "",
    ].join("\n");

    references.push({
      file: group.file,
      title: group.title,
      summary: group.summary,
      components: activeNames,
      signatures,
      markdown,
    });
  }

  for (const extra of extraReferences) {
    references.push({
      file: extra.file,
      title: extra.title,
      summary: extra.summary,
      components: [],
      signatures: "",
      markdown: extra.markdown,
    });
  }

  const refPath = (file) => (referenceDir ? `${referenceDir}/${file}` : file);
  const indexRows = references.map((ref) => {
    const suffix =
      ref.components.length > 0 ? ` (${ref.components.length} components)` : "";
    return `| \`${refPath(ref.file)}\` | ${ref.summary}${suffix} |`;
  });
  const indexTable =
    indexRows.length > 0
      ? [
          "## Additional components & references (read only when needed)",
          "",
          "| Reference file | When to read |",
          "|---|---|",
          ...indexRows,
        ].join("\n")
      : "";

  const coreMarkdown = indexTable
    ? `${coreFullPrompt}\n\n${indexTable}\n`
    : `${coreFullPrompt}\n`;

  return {
    core: {
      components: coreComponents.map((c) => c.name),
      signatures: coreSignatures,
      fullPrompt: coreFullPrompt,
      indexTable,
      markdown: coreMarkdown,
    },
    references,
    stats: {
      totalComponents: components.length,
      coreCount: coreComponents.length,
      referenceCount: references.reduce((n, r) => n + r.components.length, 0),
      referenceFiles: references.length,
    },
  };
}
