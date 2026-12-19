import { describe, expect, it } from "vitest";
import { LEGAL_TABS, OPERATOR, legalTabFromHash, operatorMissing, type Operator } from "../src/core/legal";
import { DE } from "../src/ui/legal/texts.de";
import { EN } from "../src/ui/legal/texts.en";
import type { LegalContext, LegalDoc } from "../src/ui/legal/types";
import { collectNpm, formatNotices } from "../scripts/third-party-notices.mjs";

const full: Operator = { name: "Erika Muster", street: "Hauptstr. 1", city: "12345 Musterstadt", country: "Deutschland", email: "info@example.org" };
const ctx = (op: Operator): LegalContext => ({ op, revision: "19. Dezember 2026", year: 2026, missing: "[missing]" });
const flat = (d: LegalDoc) =>
  [d.title, d.intro ?? "", ...d.sections.flatMap((s) => [s.h, ...s.blocks.flatMap((b) => (typeof b === "string" ? [b] : Array.isArray(b) ? b : ["<address>"]))])].join("\n");

describe("operator details", () => {
  it("lists every empty required field", () => {
    expect(operatorMissing({ ...full, name: " ", email: "" })).toEqual(["name", "email"]);
    expect(operatorMissing(full)).toEqual([]);
  });
  it("shipped operator has a country so only personal fields can be missing", () => {
    expect(operatorMissing(OPERATOR)).not.toContain("country");
  });
});

describe("legal tab from URL hash", () => {
  it("maps German ids and English aliases, ignores other fragments", () => {
    expect(legalTabFromHash("#impressum")).toBe("impressum");
    expect(legalTabFromHash("#Privacy")).toBe("datenschutz");
    expect(legalTabFromHash("#licenses")).toBe("lizenzen");
    expect(legalTabFromHash("#vf-abc123")).toBeNull();
    expect(legalTabFromHash("")).toBeNull();
  });
});

describe("legal texts", () => {
  it("German and English have the same structure for every tab", () => {
    for (const tab of LEGAL_TABS) {
      const de = DE.docs[tab](ctx(full));
      const en = EN.docs[tab](ctx(full));
      expect(en.sections.length, tab).toBe(de.sections.length);
      de.sections.forEach((s, i) => expect(en.sections[i]!.blocks.length, `${tab} §${i + 1}`).toBe(s.blocks.length));
    }
  });
  it("uses the operator details and marks missing ones", () => {
    const filled = flat(DE.docs.impressum(ctx(full)));
    expect(filled).toContain("info@example.org");
    expect(filled).not.toContain("[missing]");
    const empty = flat(DE.docs.impressum(ctx({ ...full, email: "" })));
    expect(empty).toContain("[missing]");
    expect(flat(DE.docs.nutzung(ctx(full)))).toContain("© 2026 Erika Muster");
  });
  it("privacy policy covers every data flow of the app", () => {
    for (const texts of [DE, EN]) {
      const p = flat(texts.docs.datenschutz(ctx(full)));
      for (const needle of ["Cloudflare", "localStorage", "generativelanguage.googleapis.com", "Art. 77", "§ 25"]) expect(p).toContain(needle);
    }
  });
});

describe("third-party notices", () => {
  const pkgs = collectNpm();
  it("collects the production dependencies with their license texts", () => {
    const names = new Set(pkgs.map((p) => p.name));
    for (const dep of ["react", "three", "zustand", "zod", "jspdf"]) expect(names.has(dep), dep).toBe(true);
    expect(names.has("vitest")).toBe(false);
    expect(pkgs.find((p) => p.name === "three")!.texts.join("")).toMatch(/MIT|Permission is hereby granted/);
  });
  it("prints each package and every distinct license text once", () => {
    const text = formatNotices("Test", [
      { name: "a", version: "1.0.0", license: "Apache-2.0", texts: ["Apache License\n  Version 2.0, January 2004\nfull"] },
      { name: "b", version: "2.0.0", license: "Apache-2.0", texts: [] },
      { name: "c", version: "1.0.0", license: "MIT OR Apache-2.0", texts: [], author: "Jane" },
    ]);
    expect(text.match(/Version 2\.0, January 2004/g)).toHaveLength(1);
    expect(text).toContain("b 2.0.0 (Apache-2.0)");
    expect(text).toContain("Copyright (c) Jane");
    expect(text).not.toContain("no license file");
  });
});
