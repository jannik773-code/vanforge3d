import { describe, expect, it } from "vitest";
import { buildAiContext } from "../src/core/aiContext";
import { analyzeStatic } from "../src/core/analysis";
import { buildPresetProject } from "../src/examples/presets";
import { buildVehicleGeometry } from "../src/vehicle/geometry";
import { PROACE_CITY, resolveMeasurements } from "../src/vehicle/resolve";

describe("KI-Kontext", () => {
  it("fasst einen Preset-Ausbau mit Maßen, Gewicht, Strom und Zulassung zusammen", () => {
    const p = buildPresetProject("klappsofa");
    const ms = resolveMeasurements(PROACE_CITY, p.vehicle.variant, p.vehicle.overrides);
    const g = buildVehicleGeometry(ms, p.layers);
    const top = p.nodes.find((n) => n.parentId === null)!;
    const text = buildAiContext({ project: p, measurements: ms, geometry: g, issues: analyzeStatic(p, g), selection: [top.id] });
    expect(text).toContain("Proace City L2");
    expect(text).toContain("Nutzbarer Innenraum");
    expect(text).toContain(`„${top.name}“`);
    expect(text).toContain("Aktuell ausgewählt");
    expect(text).toMatch(/Gewicht: Ausbau \d/);
    expect(text).toMatch(/Strom: Speicher/);
    expect(text).toContain("Wohnmobil-Zulassung");
    expect(text).toMatch(/\d+×\d+×\d+ mm/);
    expect(text.length).toBeLessThan(20000);
  });
});
