import { describe, expect, it } from "vitest";
import { hidePreset, parseOverrides, resetPresetText, restoreHidden, setPresetText } from "../src/core/presetOverrides";

const defaults = { label: "Preset 1 – Sofa", short: "Original" };

describe("preset overrides", () => {
  it("parses missing or broken storage as empty", () => {
    expect(parseOverrides(null)).toEqual({ hidden: [], texts: {} });
    expect(parseOverrides("{nope")).toEqual({ hidden: [], texts: {} });
    expect(parseOverrides('{"hidden":"x","texts":5}')).toEqual({ hidden: [], texts: {} });
    expect(parseOverrides('{"hidden":["a","a"],"texts":{"a":{"short":"s"}}}')).toEqual({ hidden: ["a"], texts: { a: { short: "s" } } });
  });

  it("hides presets and restores them, keeping own texts", () => {
    let o = parseOverrides(null);
    o = setPresetText(o, "a", { short: "Mein Text" }, defaults);
    o = hidePreset(hidePreset(o, "a"), "a");
    expect(o.hidden).toEqual(["a"]);
    o = restoreHidden(o);
    expect(o.hidden).toEqual([]);
    expect(o.texts.a).toEqual({ short: "Mein Text" });
  });

  it("stores only texts that differ from the default and trims them", () => {
    let o = setPresetText(parseOverrides(null), "a", { label: "  Preset 1 – Sofa ", short: " Neu " }, defaults);
    expect(o.texts.a).toEqual({ short: "Neu" });
    o = setPresetText(o, "a", { label: "", short: "Original" }, defaults);
    expect(o.texts.a).toBeUndefined();
    o = setPresetText(o, "a", { label: "Mein Bett", short: "x" }, defaults);
    expect(resetPresetText(o, "a").texts).toEqual({});
  });
});
