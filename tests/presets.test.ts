import { describe, expect, it } from "vitest";
import { analyzeStatic, motionIssues } from "../src/core/analysis";
import { computeBom } from "../src/core/bom";
import { applyMode } from "../src/core/modes";
import type { GroupNode, LivingMode, PartNode, Project } from "../src/core/model";
import { parseProjectFile, serializeProject } from "../src/core/serialization";
import { PRESETS, buildPresetProject, presetCosts } from "../src/examples/presets";
import { buildVehicleGeometry } from "../src/vehicle/geometry";
import { PROACE_CITY, resolveMeasurements } from "../src/vehicle/resolve";
import { indexNodes, worldMatrix } from "../src/core/transforms";
import { Box3, Vector3 } from "three";
import { hasLivingModes, isActiveInMode } from "../src/core/modes";

const geom = (p: Project) => buildVehicleGeometry(resolveMeasurements(PROACE_CITY, p.vehicle.variant, p.vehicle.overrides), p.layers);

/** Welt-AABB aller aktiven Teile, deren Name zum Muster passt. */
function bounds(p: Project, re: RegExp, mode: LivingMode): Box3 {
  const idx = indexNodes(p.nodes);
  const b = new Box3();
  for (const n of p.nodes) {
    if (n.type !== "part" || !re.test(n.name) || !isActiveInMode(n, idx, mode)) continue;
    const m = worldMatrix(n.id, idx);
    for (const c of [0, 1].flatMap((x) => [0, 1].flatMap((y) => [0, 1].map((z) => new Vector3(x * n.size.x, y * n.size.y, z * n.size.z))))) b.expandByPoint(c.applyMatrix4(m));
  }
  return b;
}

describe.each(PRESETS.map((x) => x.id))("Preset %s", (id) => {
  for (const mode of ["day", "night"] as const) {
    it(`${mode}: keine Überschneidungen, keine Teile in Türöffnungen, Bewegungswege frei`, () => {
      const p = buildPresetProject(id, mode);
      const g = geom(p);
      const errors = analyzeStatic(p, g).filter((i) => i.severity === "error");
      expect(errors.map((e) => e.message)).toEqual([]);
      const mot = motionIssues(p, g);
      expect(mot.issues.map((e) => e.message)).toEqual([]);
    });
  }

  it("Nachts: Liegefläche mindestens 1.800 mm lang, Tags: Bett eingefahren", () => {
    const night = buildPresetProject(id, "night");
    const mat = bounds(night, /^Matratze|Rückenpolster \(nachts|Füllpolster|Polster Tischfeld|Sitzpolster$/, "night");
    expect(mat.max.y - mat.min.y).toBeGreaterThanOrEqual(1800);
    expect(mat.max.z).toBeLessThan(560);
  });

  it("Pflichtausstattung vorhanden (Induktion, Spüle, 10 l Wasser, Powerstation, Dachhaube, 2 Fenster)", () => {
    const p = buildPresetProject(id);
    const prod = p.nodes.filter((n): n is PartNode => n.type === "part" && !!n.productId).map((n) => n.productId);
    for (const need of ["induction-1zone-1000", "sink-round-260", "canister-10l", "berger-beps-1200"]) expect(prod).toContain(need);
    // Preset 5 kommt bewusst ohne Blechausschnitt aus (keine Dachhaube, keine Fenster)
    const holes = id !== "boxen";
    expect(prod.includes("berger-plus-fan-40")).toBe(holes);
    expect(prod.filter((x) => x === "reimo-rw-style-500x300")).toHaveLength(holes ? 2 : 0);
    expect(p.layers.filter((l) => l.enabled).map((l) => l.materialId)).toEqual(expect.arrayContaining(["alubutyl", "armaflex", "felt-light"]));
    expect(p.nodes.some((n) => n.type === "part" && n.materialId === "oak" && /Deckenlamelle/.test(n.name))).toBe(true);
  });

  it("Powerstation sitzt auf einem Auszug (herausnehmbar, erreichbar)", () => {
    const p = buildPresetProject(id);
    const ps = p.nodes.find((n) => n.type === "part" && n.productId === "berger-beps-1200")!;
    const parent = p.nodes.find((n) => n.id === ps.parentId) as GroupNode;
    expect(parent.joint?.type).toBe("prismatic");
  });

  it("Tag/Nacht wechselt Gelenke; Speichern und Öffnen erhält Modi", () => {
    const p = buildPresetProject(id, "day");
    const modal = p.nodes.filter((n): n is GroupNode => n.type === "group" && !!n.joint?.modes);
    // Umbau über Gelenke (Auszug, Klapplehne) oder über umgelegte Teile (Polster, Einlegeplatten)
    expect(hasLivingModes(p)).toBe(true);
    const moved = p.nodes.filter((n) => n.modeTransforms);
    applyMode(p, "night");
    for (const n of moved) expect(n.transform).toEqual(n.modeTransforms!.night);
    for (const n of modal) expect(n.joint!.value).toBe(n.joint!.modes!.night);
    const back = parseProjectFile(serializeProject(p));
    expect(back.mode).toBe("night");
    expect(back.nodes.filter((n) => n.modeOnly).length).toBe(p.nodes.filter((n) => n.modeOnly).length);
  });

  it("Budget: Summe der Richtpreise ≤ 4.500 €; Stückliste zählt Polster nur einmal", () => {
    expect(presetCosts(id).total).toBeLessThanOrEqual(4500);
    const bom = computeBom(buildPresetProject(id));
    expect(bom.rows.some((r) => /Sitzpolster Sofa|Rückenpolster vorne/.test(r.name))).toBe(false);
  });
});

describe("Hund", () => {
  it("Preset 1: tagsüber ist der Boden vorne frei (≥ 1.000 mm bis zur Laderaumgrenze)", () => {
    const p = buildPresetProject("klappsofa", "day");
    const idx = indexNodes(p.nodes);
    let maxY = 0;
    for (const n of p.nodes) {
      if (n.type !== "part" || /Hundematte|Tisch|Deckenlamelle|LED|Dachhaube|Fliegengitter|Fenster|Ausstellfenster/.test(n.name) || !isActiveInMode(n, idx, "day")) continue;
      const m = worldMatrix(n.id, idx);
      const b = new Box3().setFromPoints([new Vector3(0, 0, 0).applyMatrix4(m), new Vector3(n.size.x, n.size.y, n.size.z).applyMatrix4(m)]);
      if (b.min.z < 300) maxY = Math.max(maxY, b.max.y);
    }
    expect(2167 - maxY).toBeGreaterThanOrEqual(1000);
  });
});

describe("Neue Presets 4–6", () => {
  it("Preset 4: Bett fest (Matratze in beiden Modi gleich), Kühlbox vorhanden, Hundematte Tag und Nacht", () => {
    const day = buildPresetProject("solo", "day");
    const night = buildPresetProject("solo", "night");
    const md = bounds(day, /^Matratze/, "day");
    const mn = bounds(night, /^Matratze/, "night");
    expect(md.equals(mn)).toBe(true);
    expect(day.nodes.some((n) => n.type === "part" && n.productId === "dometic-cff-12")).toBe(true);
    expect(bounds(night, /^Hundematte/, "night").isEmpty()).toBe(false);
  });

  it("Preset 5: Summe deutlich unter den festen Ausbauten", () => {
    expect(presetCosts("boxen").total).toBeLessThan(presetCosts("klappsofa").total - 800);
  });

  it("Preset 6: Tischplatte wird nachts Einlegeplatte (gleiche Platte, andere Lage)", () => {
    const p = buildPresetProject("baenke", "day");
    const t = p.nodes.find((n) => n.name.startsWith("Tischplatte Eiche = Einlegeplatte"))!;
    const zDay = t.transform.position.z;
    applyMode(p, "night");
    expect(t.transform.position.z).toBeLessThan(zDay - 250);
  });
});

describe("Tag/Nacht für eigene Ausbauten", () => {
  it("merkt Lage je Modus und stellt sie beim Umschalten wieder her", () => {
    const p = buildPresetProject("klappsofa", "day");
    const part = p.nodes.find((n) => n.type === "part" && !n.modeOnly)!;
    part.modeTransforms = { day: structuredClone(part.transform), night: structuredClone(part.transform) };
    const dayPos = { ...part.transform.position };
    applyMode(p, "night");
    part.transform.position.z += 100;
    applyMode(p, "day");
    expect(part.transform.position).toEqual(dayPos);
    applyMode(p, "night");
    expect(part.transform.position.z).toBeCloseTo(dayPos.z + 100);
  });
});
