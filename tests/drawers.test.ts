import { describe, expect, it } from "vitest";
import { addCabinet, createProject } from "../src/core/project";
import { defaultCabinetParams, generateCabinet } from "../src/core/generators";
import type { CabinetParams, GroupNode, PartNode } from "../src/core/model";
import { parseProjectFile, serializeProject } from "../src/core/serialization";
import { DRAWER_STARTERS, parseTemplates } from "../src/core/drawerTemplates";
import { computeDerived } from "../src/state/derived";
import { parseRatios } from "../src/ui/DrawerEditor";

const gen = (p: Partial<CabinetParams>) => generateCabinet({ id: "g", name: "x" }, { ...defaultCabinetParams(), ...p }, (r) => r);
const parts = (r: ReturnType<typeof gen>) => r.children.filter((c): c is PartNode => c.type === "part");
const byRole = (r: ReturnType<typeof gen>, id: string) => parts(r).find((c) => c.id === id)!;

describe("Auszug-Editor: Generator-Erweiterungen", () => {
  it("ohne neue Felder: keine Mittelwand, Deckel vorhanden, Front eingelegt", () => {
    const r = gen({});
    expect(parts(r).some((c) => c.role?.startsWith("divider"))).toBe(false);
    expect(byRole(r, "g:top")).toBeDefined();
    expect(byRole(r, "g:drawer1:front").transform.position.y).toBe(0);
  });

  it("2 nebeneinander × 2 übereinander: 4 Schubladen, 1 Mittelwand, gleiche Breiten", () => {
    const r = gen({ width: 900, height: 600, drawerCount: 2, drawerColumns: 2 });
    expect(r.children.filter((c) => c.type === "group")).toHaveLength(4);
    expect(parts(r).filter((c) => c.role === "divider-1")).toHaveLength(1);
    expect(r.derived.drawerTotal).toBe(4);
    const f1 = byRole(r, "g:drawer1:front");
    const f2 = byRole(r, "g:drawer2:front");
    expect(f1.size.x).toBeCloseTo(f2.size.x, 6);
    expect(f2.transform.position.x).toBeGreaterThan(f1.transform.position.x + f1.size.x);
    expect(r.issues.filter((i) => i.level === "error")).toEqual([]);
  });

  it("Höhenaufteilung 1:1:2 (von oben): unterste Reihe doppelt so hoch", () => {
    const r = gen({ height: 700, drawerCount: 3, drawerRatios: [1, 1, 2] });
    const bottom = byRole(r, "g:drawer1:front").size.z + 2 * 3;
    const top = byRole(r, "g:drawer3:front").size.z + 2 * 3;
    expect(bottom / top).toBeCloseTo(2, 6);
    // falsche Anzahl -> gleich hoch
    const eq = gen({ height: 700, drawerCount: 3, drawerRatios: [1, 2] });
    expect(byRole(eq, "g:drawer1:front").size.z).toBeCloseTo(byRole(eq, "g:drawer3:front").size.z, 6);
  });

  it("aufliegende Front sitzt vor dem Korpus und deckt die Kanten ab", () => {
    const r = gen({ frontStyle: "overlay" });
    const f = byRole(r, "g:drawer1:front");
    expect(f.transform.position.y).toBe(-15);
    expect(f.size.x).toBeCloseTo(600 - 3, 6);
    expect(byRole(r, "g:drawer1:box-left").transform.position.y).toBe(0);
  });

  it("Griffarten: Push-Lock erzeugt Beschlag, Griffloch keinen", () => {
    expect(byRole(gen({ handleStyle: "pushlock" }), "g:drawer1:handle").name).toMatch(/Push-Lock/);
    expect(byRole(gen({ handleStyle: "recess" }), "g:drawer1:handle")).toBeUndefined();
  });

  it("Schienenlänge und Führungstyp", () => {
    const r = gen({ slideType: "heavy-duty", runnerClearance: 19, slideLength: 400, extension: 450 });
    const rail = byRole(r, "g:runner-left-1");
    expect(rail.size.y).toBe(400);
    expect(rail.size.x).toBe(19);
    expect(rail.name).toMatch(/Schwerlast/);
    expect(r.issues.some((i) => /länger als die Schiene/.test(i.message))).toBe(true);
    const u = gen({ slideType: "undermount", runnerClearance: 5 });
    expect(byRole(u, "g:runner-left-1").name).toMatch(/Unterflur/);
  });

  it("ohne Deckel: Seitenwände bleiben voll hoch, Innenhöhe wächst", () => {
    const r = gen({ topPanel: false });
    expect(byRole(r, "g:top")).toBeUndefined();
    expect(r.derived.innerHeight).toBe(450 - 15);
  });

  it("alle Startvorlagen: keine Überschneidungen, Bewegungsweg frei, Fehlerfrei", () => {
    for (const s of DRAWER_STARTERS) {
      const p = createProject();
      const c = addCabinet(p, s.params, { position: { x: -s.params.width / 2, y: 600, z: 0 } });
      const r = generateCabinet(c, s.params, () => "");
      expect(r.issues.filter((i) => i.level === "error"), s.id).toEqual([]);
      const d = computeDerived(p);
      const own = d.issues.filter((i) => i.otherNodeId && i.kind === "overlap");
      expect(own, s.id).toEqual([]);
      expect(d.motion.filter((m) => m.blocked).map((m) => m.firstHit?.otherLabel), s.id).toEqual([]);
    }
  });
});

describe("Auszug-Editor: Speichern & Vorlagen", () => {
  it("neue Felder überstehen Speichern/Laden; alte Dateien ohne Felder bleiben gültig", () => {
    const p = createProject();
    addCabinet(p, { ...defaultCabinetParams(), drawerColumns: 2, drawerCount: 2, drawerRatios: [1, 2], frontStyle: "overlay", handleStyle: "knob", slideType: "heavy-duty", slideLength: 450, topPanel: false, frontMaterialId: "mdf" });
    addCabinet(p, defaultCabinetParams());
    const back = parseProjectFile(serializeProject(p));
    expect(back.nodes).toEqual(p.nodes);
    const g = back.nodes.find((n): n is GroupNode => n.type === "group" && !!n.generator && n.generator.drawerColumns === undefined)!;
    expect(g.generator!.frontStyle).toBeUndefined();
  });

  it("Höhenaufteilung parsen", () => {
    expect(parseRatios("1:1:2")).toEqual([1, 1, 2]);
    expect(parseRatios("100 150,5")).toEqual([100, 150.5]);
    expect(parseRatios("")).toBeNull();
    expect(parseRatios("1:x")).toBeNull();
  });

  it("Vorlagen: ungültige Einträge werden übersprungen", () => {
    const ok = { id: "t1", name: "A", params: defaultCabinetParams(), createdAt: "2026-12-10" };
    const list = parseTemplates(JSON.stringify([ok, { id: "t2", name: "kaputt", params: { kind: "cabinet" } }]));
    expect(list.map((t) => t.id)).toEqual(["t1"]);
    expect(parseTemplates("kein json")).toEqual([]);
  });
});
