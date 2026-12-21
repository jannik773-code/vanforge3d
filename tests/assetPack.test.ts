// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { embedPacks, PACK_GLOBAL, packSource, parsePackSource } from "../scripts/vite-vehicle-packs.mjs";
import { assetPackKey, base64ToArrayBuffer, embeddedPack, isAssetPackUrl } from "../src/viewport/assetPack";

describe("vehicle asset packs (browser build)", () => {
  it("recognises pack URLs and derives the key the pack registers under", () => {
    expect(isAssetPackUrl("vehicles/proace-city-l2-detailed.js")).toBe(true);
    expect(isAssetPackUrl("/assets/proace-city-l2-detailed-abc123.glb")).toBe(false);
    expect(isAssetPackUrl("data:model/gltf-binary;base64,AAAA")).toBe(false);
    expect(assetPackKey("vehicles/proace-city-l2-detailed.js")).toBe("proace-city-l2-detailed.glb");
    expect(assetPackKey("https://example.org/vehicles/a.js?v=2")).toBe("a.glb");
  });

  it("a pack script registers the original bytes, which decode without fetch", () => {
    const bytes = new Uint8Array(1000).map((_, i) => (i * 37) % 256);
    const g = globalThis as unknown as Record<string, Record<string, string> | undefined>;
    delete g[PACK_GLOBAL];
    new Function(packSource("x.glb", bytes))();
    const b64 = g[PACK_GLOBAL]!["x.glb"]!;
    expect(new Uint8Array(base64ToArrayBuffer(b64))).toEqual(bytes);
    // A second pack adds to the table instead of replacing it
    new Function(packSource("y.glb", bytes.slice(0, 3)))();
    expect(Object.keys(g[PACK_GLOBAL]!).sort()).toEqual(["x.glb", "y.glb"]);
    delete g[PACK_GLOBAL];
  });

  it("the standalone file embeds packs that the app reads back byte for byte", () => {
    const bytes = new Uint8Array(1000).map((_, i) => (i * 91) % 256);
    const { name, b64 } = parsePackSource(packSource("van.glb", bytes));
    // The inlined app code may itself contain "</body>"; only the last one closes the page
    const html = embedPacks('<body><script>const s = "</body>";</script></body></html>', { [name]: b64 });
    expect(html).toContain('<script>const s = "</body>";</script><script type="application/octet-stream"');
    const page = new DOMParser().parseFromString(html, "text/html");
    expect(new Uint8Array(base64ToArrayBuffer(embeddedPack("van.glb", page)!))).toEqual(bytes);
    expect(embeddedPack("other.glb", page)).toBeUndefined();
  });
});
