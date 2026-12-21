import { describe, expect, it } from "vitest";
import { PRODUCTS, PRODUCT_CATEGORIES, PRODUCT_KIND_LABEL, isGenericProduct, productFacts, productName, productsIn, type ProductSpec } from "../src/core/products";

const facts = (p: ProductSpec) => productFacts(p).replace(/\u00a0/g, " ");

describe("product catalogue", () => {
  it("puts every kind into exactly one category, so no product is missing from the library", () => {
    const kinds = PRODUCT_CATEGORIES.flatMap((c) => c.kinds);
    expect([...kinds].sort()).toEqual(Object.keys(PRODUCT_KIND_LABEL).sort());
    const listed = PRODUCT_CATEGORIES.flatMap((c) => productsIn(c.id)).map((p) => p.id);
    expect(listed.sort()).toEqual(PRODUCTS.map((p) => p.id).sort());
  });

  it("sorts by kind, brand before generic, then by key figure", () => {
    const base = PRODUCTS.find((p) => p.id === "berger-beps-1200")!;
    const make = (id: string, patch: Partial<ProductSpec>): ProductSpec => ({ ...base, id, ...patch });
    const list = [
      make("sink", { kind: "sink" }),
      make("generic", { kind: "cooking", manufacturer: "", key: { value: 1, unit: "W" } }),
      make("big", { kind: "cooking", key: { value: 2000, unit: "W" } }),
      make("unknown", { kind: "cooking", key: undefined }),
      make("small", { kind: "cooking", key: { value: 800, unit: "W" } }),
    ];
    expect(productsIn("kitchen", list).map((p) => p.id)).toEqual(["small", "big", "unknown", "generic", "sink"]);
    const litres = productsIn("cooling").map((p) => p.key!.value);
    expect(litres).toEqual([...litres].sort((a, b) => a - b));
  });

  it("names generic products without a manufacturer and marks their dimensions as typical", () => {
    const generic = PRODUCTS.find((p) => p.id === "canister-10l")!;
    expect(isGenericProduct(generic)).toBe(true);
    expect(productName(generic)).toBe("Frischwasserkanister 10 l (gefüllt)");
    expect(facts(generic)).toContain("typische Maße");
    const brand = PRODUCTS.find((p) => p.id === "berger-beps-1200")!;
    expect(productName(brand)).toBe("Berger Energy BEPS 1200");
    expect(facts(brand)).toBe("1.024 Wh · 329 × 209 × 262 mm · 12 kg · ca. 469 €");
  });
});
