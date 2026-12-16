/**
 * UI translation. German is the source language: every UI string in the code is written in German and wrapped in
 * `tr()`, which returns the English text from `en.ts` when English is active. Missing entries fall back to German,
 * so an untranslated string never breaks the UI.
 *
 * The language is read once at startup (URL parameter `?lang=`, else localStorage `vanforge.lang`); switching it
 * reloads the app, so module-level constants built with `tr()` are always in the active language.
 *
 * Node names (parts, groups, joints) are stored in German because planning heuristics match them (e.g. "Tisch",
 * "Matratze"); they are translated only where they are displayed.
 */
import { EN } from "./en";

export type Lang = "de" | "en";

export const LANG_KEY = "vanforge.lang";
export const LANGUAGES: readonly { id: Lang; label: string }[] = [
  { id: "de", label: "Deutsch" },
  { id: "en", label: "English" },
];

function initialLang(): Lang {
  try {
    // ?lang=en works where localStorage is blocked (embedded copies)
    const q = new URLSearchParams(globalThis.location?.search ?? "").get("lang");
    if (q === "de" || q === "en") return q;
    const v = globalThis.localStorage?.getItem(LANG_KEY);
    if (v === "de" || v === "en") return v;
  } catch {
    // storage unavailable (private mode, tests): keep the default
  }
  return "de";
}

let current: Lang = initialLang();

export function getLang(): Lang {
  return current;
}

/** Sets the language for this session only (tests, startup). The UI persists it and reloads instead. */
export function setLang(lang: Lang): void {
  current = lang;
  cache.clear();
}

/** Stores the language for the next start. */
export function persistLang(lang: Lang): void {
  try {
    globalThis.localStorage?.setItem(LANG_KEY, lang);
  } catch {
    // ignore: the choice is then only lost on restart
  }
}

const SIDE_WORDS = /^(.+?)\s+(links|rechts|vorne|hinten|oben|unten|mitte|innen|außen)$/;
const SUFFIX = /^(.+?)(\s+(?:S?\d+[a-z]?|\d+\s*×\s*\d+(?:\s*×\s*\d+)?\s*mm|\(.+\)))$/;

const cache = new Map<string, string | undefined>();

/** Looks up a German UI text or data name; composed names (suffixes, prefixes, " – ") are translated piecewise. */
function lookup(key: string): string | undefined {
  if (cache.has(key)) return cache.get(key);
  const hit = compose(key, 0);
  cache.set(key, hit);
  return hit;
}

function compose(key: string, depth: number): string | undefined {
  const hit = EN[key];
  if (hit !== undefined || depth > 3) return hit;
  const dash = key.indexOf(" – ");
  if (dash > 0) {
    const left = key.slice(0, dash);
    const right = key.slice(dash + 3);
    const a = compose(left, depth + 1);
    const b = compose(right, depth + 1);
    if (a !== undefined || b !== undefined) return `${a ?? left} – ${b ?? right}`;
  }
  const side = SIDE_WORDS.exec(key);
  if (side) {
    const base = compose(side[1]!, depth + 1);
    if (base !== undefined) return `${base} ${EN[side[2]!] ?? side[2]}`;
  }
  // Generated names like "Hinterstück Topfschublade": known prefix + known name
  const words = key.split(" ");
  for (let i = words.length - 1; i >= 1; i--) {
    const head = EN[words.slice(0, i).join(" ")];
    if (head === undefined) continue;
    const rest = compose(words.slice(i).join(" "), depth + 1);
    if (rest !== undefined) return `${head} – ${rest}`;
  }
  const suffix = SUFFIX.exec(key);
  if (suffix) {
    const base = compose(suffix[1]!, depth + 1);
    const tail = suffix[2]!;
    const inner = /^\s*\((.+)\)$/.exec(tail);
    const tailEn = inner ? ` (${compose(inner[1]!, depth + 1) ?? inner[1]})` : tail;
    if (base !== undefined || tailEn !== tail) return (base ?? suffix[1]) + tailEn;
  }
  return undefined;
}

/**
 * Translates a German UI string. `{0}`, `{1}` … are replaced by the arguments in both languages.
 * Also used for data names stored in German (materials, parts, presets), which pass through unchanged when no
 * translation exists (e.g. names the user typed).
 */
export function tr(key: string, ...args: unknown[]): string {
  let text = key;
  if (current !== "de") {
    // Leading/trailing spaces (from string concatenation) are not part of the dictionary key
    const [, pre = "", core = "", post = ""] = /^(\s*)([\s\S]*?)(\s*)$/.exec(key) ?? [];
    const hit = lookup(core);
    if (hit !== undefined) text = pre + hit + post;
  }
  if (!args.length) return text;
  return text.replace(/\{(\d+)\}/g, (m, i: string) => (Number(i) < args.length ? String(args[Number(i)]) : m));
}

/** Locale for number and date formatting in the UI (CSV exports keep the German format). */
export function numberLocale(): string {
  return current === "en" ? "en-GB" : "de-DE";
}
