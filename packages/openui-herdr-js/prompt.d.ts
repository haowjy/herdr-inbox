import type { createLibrary, defineComponent } from "@openuidev/lang-core";

export interface PromptComponentGroup {
  /** Output filename inside `referenceDir`, e.g. `"forms.md"`. */
  file: string;
  /** Human-readable section heading for the reference doc. */
  title: string;
  /** Short "When to read" summary shown in the core prompt's index table. */
  summary: string;
  /** Component names assigned to this reference file. */
  names: string[];
}

export interface ProgressivePromptOptions {
  /** Root component name (always included in core). Default: `"Stack"`. */
  root?: string;
  /** Component names included directly in the core prompt (X components from settings). */
  coreComponents?: string[];
  /** Reference groups for progressively disclosed components. */
  groups?: PromptComponentGroup[];
  /** Relative folder prefix used in the core index table. Default: `"reference"`. */
  referenceDir?: string;
  /** Auto-bucket uncategorized/custom components into `custom.md`. Default: `true`. */
  includeCustomGroup?: boolean;
  /** Forwarded to `@openuidev/lang-core`'s `library.prompt(options)`. */
  promptOptions?: Record<string, unknown>;
  /** Heading prefix for generated reference docs. Default: `"OpenUI Reference"`. */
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

export const DEFAULT_CORE_COMPONENTS: string[];
export const DEFAULT_COMPONENT_GROUPS: PromptComponentGroup[];

export function extractComponentSignatures(
  promptText: string,
  options?: { dropRoot?: boolean; rootName?: string }
): string;

export function generateProgressivePrompt(
  ui: { createLibrary: typeof createLibrary },
  components: DefinedOpenUIComponent[],
  options?: ProgressivePromptOptions
): ProgressivePromptResult;
