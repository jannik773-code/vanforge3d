/**
 * Operator details for the legal notice (Impressum, § 5 DDG) and the privacy policy (controller, Art. 13 GDPR).
 *
 * The texts themselves live in `src/ui/legal/`; they take every personal detail from here. Whoever publishes a
 * build (website, release) fills in their own details in this one place. Until then the dialog shows a clear
 * "not configured" note instead of the missing fields, and `operatorMissing()` lists them (see docs/legal.md).
 */
export interface Operator {
  /** Full name of the responsible person (or company name with legal form) */
  name: string;
  /** Address that can receive legal documents ("ladungsfähige Anschrift"): street and number */
  street: string;
  /** Postal code and town */
  city: string;
  country: string;
  /** Contact e-mail (required for fast electronic contact) */
  email: string;
  /** Optional phone number */
  phone?: string;
  /** Optional VAT ID (only if one was issued) */
  vatId?: string;
}

export const OPERATOR: Operator = {
  name: "",
  street: "",
  city: "",
  country: "Deutschland",
  email: "",
};

/** Date the legal texts were last revised (ISO). Bump it whenever a text in src/ui/legal changes in substance. */
export const LEGAL_REVISION = "2026-12-19";

/** Required operator fields that are still empty. */
export function operatorMissing(op: Operator = OPERATOR): (keyof Operator)[] {
  const required: (keyof Operator)[] = ["name", "street", "city", "country", "email"];
  return required.filter((k) => !op[k]?.trim());
}

/** Tabs of the "Rechtliches" dialog; also the URL hashes that open it directly (e.g. `#impressum`). */
export const LEGAL_TABS = ["impressum", "datenschutz", "nutzung", "lizenzen"] as const;
export type LegalTab = (typeof LEGAL_TABS)[number];

/** Tab named by a URL hash such as `#datenschutz`, or null. Accepts English aliases. */
export function legalTabFromHash(hash: string): LegalTab | null {
  const h = hash.replace(/^#/, "").trim().toLowerCase();
  const alias: Record<string, LegalTab> = {
    imprint: "impressum",
    "legal-notice": "impressum",
    privacy: "datenschutz",
    terms: "nutzung",
    licenses: "lizenzen",
    licences: "lizenzen",
  };
  if ((LEGAL_TABS as readonly string[]).includes(h)) return h as LegalTab;
  return alias[h] ?? null;
}
