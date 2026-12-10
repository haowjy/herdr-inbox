import type { createLibrary, defineComponent } from "@openuidev/lang-core";

export interface PromptComponentGroup {
  /** Group name (auto-slugified into `<name>.md` when `file` is omitted). */
  name: string;
  /** Optional output filename override inside `referenceDir`, e.g. `"forms.md"`. */
  file?: string;
  /** Human-readable section heading for the reference doc. */
  title?: string;
  /** Short "When to read" summary shown in the core prompt's index table. */
  summary?: string;
  /** Component names assigned to this reference file. */
  components?: string[];
  /** Alias for `components`. */
  names?: string[];
}

export interface ExtraReferenceDoc {
  file: string;
  title: string;
  summary: string;
  markdown: string;
}

export interface ProgressivePromptOptions {
  /** Root component name (always included in core). Default: `"Stack"`. */
  root?: string;
  /** Component names included directly in the core prompt. */
  coreComponents?: string[];
  /** Reference groups for progressively disclosed components. */
  groups?: PromptComponentGroup[];
  /** Relative folder prefix used in the core index table. Default: `"reference"`. */
  referenceDir?: string;
  /** Auto-bucket uncategorized/custom components into `custom.md`. Default: `true`. */
  includeCustomGroup?: boolean;
  /** Additional non-component reference docs (e.g. live Query tools) to include in the index. */
  extraReferences?: ExtraReferenceDoc[];
  /** Forwarded to `@openuidev/lang-core`'s `library.prompt(options)` (e.g. `editMode`, `preamble`). */
  promptOptions?: Record<string, unknown>;
  /** Heading prefix for generated reference docs. Default: `"OpenUI Lang Reference"`. */
  headerPrefix?: string;
}

export interface ProgressivePromptReference {
  file: string;
  title: string;
  summary: string;
  components: string[];
  signatures: string;
  markdown: string;
}

export interface ProgressivePromptResult {
  core: {
    components: string[];
    signatures: string;
    fullPrompt: string;
    indexTable: string;
    markdown: string;
  };
  references: ProgressivePromptReference[];
  stats: {
    totalComponents: number;
    coreCount: number;
    referenceCount: number;
    referenceFiles: number;
  };
}

export type DefinedOpenUIComponent = ReturnType<typeof defineComponent>;

export function generateProgressivePrompt(
  ui: { createLibrary: typeof createLibrary },
  components: DefinedOpenUIComponent[],
  options?: ProgressivePromptOptions
): ProgressivePromptResult;
