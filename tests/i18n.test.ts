import { afterEach, describe, expect, it } from "vitest";
import { getLang, setLang, tr } from "../src/core/i18n";
import { EN } from "../src/core/i18n/en";

const placeholders = (s: string) => (s.match(/\{\d+\}/g) ?? []).sort().join(",");

const sources = import.meta.glob<string>(["../src/**/*.ts", "../src/**/*.tsx", "!../src/core/i18n/**"], { query: "?raw", import: "default", eager: true });

describe("i18n", () => {
  afterEach(() => setLang("de"));

  it("defaults to German and returns the source text", () => {
    expect(getLang()).toBe("de");
    expect(tr("Speichern")).toBe("Speichern");
    expect(tr("{0} Warnungen", 3)).toBe("3 Warnungen");
  });

  it("translates and interpolates in English", () => {
    setLang("en");
    expect(tr("Speichern")).toBe("Save");
    expect(tr("{0} Warnungen", 3)).toBe("3 warnings");
    expect(tr("Ein Text, den es nicht gibt")).toBe("Ein Text, den es nicht gibt");
  });

  it("translates stored German part names with number and side suffixes", () => {
    setLang("en");
    expect(tr("Schublade 2")).toBe("Drawer 2");
    expect(tr("Zarge links S1")).toBe("Drawer side left S1");
    expect(tr("Wandfeld rechts")).toBe("Wall panel field right");
    expect(tr("Matratze Klappmatratze 10 cm (vorne links)")).toBe("Folding mattress 10 cm (front left)");
    expect(tr("Hinterstück Topfschublade")).toBe("Drawer back – Pot drawer");
    expect(tr("Vollauszug links – Spülenauszug")).toBe("Full-extension slide left – Sink pull-out");
  });

  it("keeps the placeholders of every entry", () => {
    for (const [de, en] of Object.entries(EN)) expect(placeholders(en), de).toBe(placeholders(de));
  });

  it("has an English text for every German tr() literal in the code", () => {
    const missing: string[] = [];
    for (const [f, text] of Object.entries(sources)) {
      for (const m of text.matchAll(/\btr\("((?:[^"\\]|\\.)*)"/g)) {
        const key = JSON.parse(`"${m[1]}"`) as string;
        if (/[äöüßÄÖÜ]/.test(key) && !(key.trim() in EN)) missing.push(`${f}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
