import type { LegalTab, Operator } from "../../core/legal";

/**
 * A legal text as plain data: sections with a heading and blocks. A string block is a paragraph, an array is a
 * bullet list, `{ address: true }` inserts the operator's postal block. URLs and e-mail addresses in the text are
 * turned into links when rendered.
 */
export type LegalBlock = string | string[] | { address: true };
export interface LegalSection {
  h: string;
  blocks: LegalBlock[];
}
export interface LegalDoc {
  title: string;
  intro?: string;
  sections: LegalSection[];
}

/** Context the texts are written against: the operator details and formatted revision date. */
export interface LegalContext {
  op: Operator;
  revision: string;
  year: number;
  /** Placeholder shown for an operator field that is not configured yet */
  missing: string;
}

export interface LegalTexts {
  tabLabels: Record<LegalTab, string>;
  docs: Record<LegalTab, (c: LegalContext) => LegalDoc>;
}
