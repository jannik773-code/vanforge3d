import { describe, expect, it } from "vitest";
import { computeCutPlan, packPieces, type CutPiece } from "../src/core/cutlist";
import { buildInstructions } from "../src/core/instructions";
import { computePower, parseStation, sizeCable } from "../src/core/power";
import { computeRegistration } from "../src/core/registration";
import { codeToFragment, decodeShare, encodeShare, extractShareCode, fragmentToCode, shareUrl } from "../src/core/share";
import { computeWeight } from "../src/core/weight";
import { createProject } from "../src/core/project";
import { parseProjectFile, serializeProject } from "../src/core/serialization";
import { PRESETS, buildPresetProject } from "../src/examples/presets";
import type { Project } from "../src/core/model";
import { buildVehicleGeometry } from "../src/vehicle/geometry";
import { PROACE_CITY, resolveMeasurements } from "../src/vehicle/resolve";
import { cutPlanPdf, instructionsPdf, pdfSafe } from "../src/io/pdf";

const ms = (p: Project) => resolveMeasurements(PROACE_CITY, p.vehicle.variant, p.vehicle.overrides);
const geom = (p: Project) => buildVehicleGeometry(ms(p), p.layers);

describe("Weight and axle load", () => {
  it("empty project: axle loads = kerb weight + load, lever rule", () => {
    const p = createProject();
    p.planning = { weight: { loads: [{ id: "a", label: "Last an der Hinterachse", kg: 100, y: 790, enabled: true }], emptyFrontKg: 1000 } };
    const w = computeWeight(p, ms(p), null);
    expect(w.emptyKg).toBe(1692);
    expect(w.front.kg).toBeCloseTo(1000, 5);
    expect(w.rear.kg).toBeCloseTo(792, 5);
    expect(w.remainingKg).toBeCloseTo(2400 - 1692 - 100, 5);
    expect(w.minPayloadKg).toBeCloseTo(10 * (3 + 4.753), 5);
  });
  it("load at the front axle goes fully to the front", () => {
    const p = createProject();
    p.planning = { weight: { loads: [{ id: "a", label: "x", kg: 50, y: 790 + 2975, enabled: true }], emptyFrontKg: 1000 } };
    const w = computeWeight(p, ms(p), null);
    expect(w.front.kg).toBeCloseTo(1050, 5);
  });
  it.each(PRESETS.map((x) => x.id))("Preset %s: plausibles Ausbaugewicht und Zuladung", (id) => {
    const p = buildPresetProject(id);
    const w = computeWeight(p, ms(p), geom(p));
    expect(w.buildKg).toBeGreaterThan(80);
    expect(w.buildKg).toBeLessThan(400);
    expect(w.layersKg).toBeGreaterThan(10);
    expect(w.layersKg).toBeLessThan(150);
    expect(w.remainingKg!).toBeGreaterThan(0);
    expect(w.frontSharePct!).toBeGreaterThan(30);
    // Fahrzeugschein: 8.1 = 1.200 kg, 8.2 = 1.400 kg
    expect(w.front.maxKg).toBe(1200);
    expect(w.rear.maxKg).toBe(1400);
    expect(w.front.pct!).toBeLessThanOrEqual(100);
    expect(w.rear.pct!).toBeLessThanOrEqual(100);
  });
});

describe("Power planner", () => {
  it("reads power station data", () => {
    expect(parseStation("1.024 Wh LiFePO₄, 1.200 W")).toEqual({ wh: 1024, w: 1200 });
    expect(parseStation("1.024 Wh LiFePO₄, 1.800 W (Spitze 2.700 W)")).toEqual({ wh: 1024, w: 1800 });
  });
  it("cable cross-section and fuse", () => {
    // 10 A, 5 m: A = 2·5·10/(56·0,36) = 4,96 → 6 mm², Sicherung 15 A
    const c = sizeCable("x", "x", 10, 5);
    expect(c.minAreaMm2).toBeCloseTo(4.96, 2);
    expect(c.areaMm2).toBe(6);
    expect(c.fuseA).toBe(15);
    expect(c.dropPct).toBeLessThanOrEqual(3);
    // kurze Leitung, hoher Strom: Belastbarkeit entscheidet
    const d = sizeCable("y", "y", 40, 0.5);
    expect(d.fuseA).toBe(50);
    expect(d.areaMm2).toBe(10);
  });
  it("autonomy with a preset", () => {
    const p = buildPresetProject("klappsofa");
    const r = computePower(p);
    expect(r.settings.batteryWh).toBe(1024);
    expect(r.settings.inverterW).toBe(1200);
    expect(r.dailyWh).toBeGreaterThan(500);
    expect(r.autonomyDaysNoCharge).toBeCloseTo((1024 * 0.9) / r.dailyWh, 5);
    // ca. 1,2 kWh/Tag (davon Induktion ~570 Wh) > 0,92 kWh nutzbar: ohne Nachladen keinen ganzen Tag
    expect(r.issues.some((i) => /Stunden leer/.test(i.text))).toBe(r.autonomyDaysNoCharge < 1);
    expect(r.issues.some((i) => /Wechselrichter liefert/.test(i.text))).toBe(false);
  });
  it("warns on overload", () => {
    const p = createProject();
    p.planning = { power: { consumers: [{ id: "i", label: "Induktion 2300", watts: 2300, hoursPerDay: 0.5, duty: 1, voltage: 230, cableM: 0, enabled: true }] } };
    expect(computePower(p).issues.some((i) => i.level === "err" && /2300/.test(i.text))).toBe(true);
  });
});

describe("Cut list", () => {
  const piece = (l: number, w: number, rot = true): CutPiece => ({ partNo: "P", name: "T", assembly: "A", length: l, width: w, thickness: 15, canRotate: rot, edges: "–", shape: "Rechteck" });
  it("packs without overlap and inside the sheet", () => {
    const pieces = Array.from({ length: 30 }, (_, i) => piece(200 + (i % 7) * 90, 150 + (i % 5) * 60));
    const { sheets, tooLarge } = packPieces(pieces, 2500, 1250, 4, 10);
    expect(tooLarge).toHaveLength(0);
    let count = 0;
    for (const s of sheets) {
      for (const a of s.placements) {
        expect(a.x).toBeGreaterThanOrEqual(10);
        expect(a.y).toBeGreaterThanOrEqual(10);
        expect(a.x + a.w).toBeLessThanOrEqual(2490 + 1e-6);
        expect(a.y + a.h).toBeLessThanOrEqual(1240 + 1e-6);
        for (const b of s.placements) {
          if (a === b) continue;
          const sep = a.x + a.w + 4 <= b.x + 1e-6 || b.x + b.w + 4 <= a.x + 1e-6 || a.y + a.h + 4 <= b.y + 1e-6 || b.y + b.h + 4 <= a.y + 1e-6;
          expect(sep).toBe(true);
        }
        count++;
      }
    }
    expect(count).toBe(30);
  });
  it("grain: non-rotatable parts stay lengthwise", () => {
    const { sheets } = packPieces([piece(1000, 300, false), piece(1200, 400, false)], 2500, 1250, 4, 10);
    for (const pl of sheets.flatMap((s) => s.placements)) expect(pl.rotated).toBe(false);
  });
  it("oversized parts are reported", () => {
    expect(packPieces([piece(2600, 300)], 2500, 1250, 4, 10).tooLarge).toHaveLength(1);
  });
  it.each(PRESETS.map((x) => x.id))("Preset %s: alle Platten verplant", (id) => {
    const p = buildPresetProject(id);
    const plan = computeCutPlan(p);
    expect(plan.groups.length).toBeGreaterThan(0);
    const placed = plan.groups.reduce((s, g) => s + g.sheets.reduce((t, sh) => t + sh.placements.length, 0) + g.tooLarge.length, 0);
    expect(placed).toBe(plan.groups.reduce((s, g) => s + g.pieces.length, 0));
    for (const g of plan.groups) for (const s of g.sheets) expect(s.yieldPct).toBeLessThanOrEqual(100);
  });
});

describe("Registration check", () => {
  it.each(PRESETS.map((x) => x.id))("Preset %s: Pflichtausstattung erkannt", (id) => {
    const p = buildPresetProject(id);
    const checks = computeRegistration(p, ms(p), geom(p));
    const st = Object.fromEntries(checks.map((c) => [c.id, c.status]));
    expect(st.bed).toBe("ok");
    expect(st.cooking).toBe("ok");
    expect(st.storage).toBe("ok");
    expect(st.seating).not.toBe("fail");
    expect(st.payload).toBe("ok");
    expect(st.fixed).toBe("check");
  });
  it("empty project: mandatory items are missing", () => {
    const p = createProject();
    const st = Object.fromEntries(computeRegistration(p, ms(p), geom(p)).map((c) => [c.id, c.status]));
    expect(st.bed).toBe("fail");
    expect(st.cooking).toBe("fail");
    expect(st.seating).toBe("fail");
  });
});

describe("Build instructions and PDF", () => {
  it("order: preparation → insulation → lining → furniture → finish", () => {
    const p = buildPresetProject("klappsofa");
    const steps = buildInstructions(p);
    const phases = steps.map((s) => s.phase);
    expect(phases[0]).toBe("Vorbereitung");
    expect(phases.indexOf("Dämmung")).toBeLessThan(phases.indexOf("Verkleidung"));
    expect(phases.indexOf("Verkleidung")).toBeLessThan(phases.indexOf("Möbel"));
    expect(phases.at(-1)).toBe("Abschluss");
    const furniture = steps.filter((s) => s.phase === "Möbel");
    expect(furniture.length).toBeGreaterThanOrEqual(2);
    expect(furniture.every((s) => s.parts.length > 0)).toBe(true);
  });
  it("PDF is generated", async () => {
    const p = buildPresetProject("rocknroll");
    const blob = instructionsPdf({ projectName: p.meta.name, vehicle: "Toyota Proace City L2", steps: buildInstructions(p), weight: computeWeight(p, ms(p), geom(p)), power: computePower(p), registration: computeRegistration(p, ms(p), geom(p)), cut: computeCutPlan(p) });
    const head = new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()).slice(0, 5));
    expect(head).toBe("%PDF-");
    expect(blob.size).toBeGreaterThan(5000);
    expect((await cutPlanPdf(computeCutPlan(p), "x").arrayBuffer()).byteLength).toBeGreaterThan(2000);
  });
  it("PDF character set", () => {
    expect(pdfSafe("≥ 30 % → LiFePO₄ äöüß €")).toBe(">= 30 % -> LiFePO4 äöüß €");
  });
});

describe("Share via link", () => {
  it("round trip including planning data", async () => {
    const p = buildPresetProject("laengssofa");
    p.planning = { weight: { axleFrontMaxKg: 1250 }, registration: { fixed: true } };
    const code = await encodeShare(p);
    const url = shareUrl("https://example.org/VanForge3D.html#alt", code);
    expect(url).toMatch(/#vf-[A-Za-z0-9-]+$/);
    const back = await decodeShare(extractShareCode(url)!);
    expect(back.nodes.length).toBe(p.nodes.length);
    expect(back.planning?.weight?.axleFrontMaxKg).toBe(1250);
    expect(back.planning?.registration?.fixed).toBe(true);
    expect(code.length).toBeLessThan(60000);
  });
  it("fragment encoding", () => {
    const c = "ab-_cd__-x";
    expect(fragmentToCode(codeToFragment(c))).toBe(c);
    expect(extractShareCode("nichts")).toBeNull();
  });
  it("project file keeps planning data", () => {
    const p = createProject();
    p.planning = { power: { solarW: 100, consumers: [] }, cut: { kerf: 3 } };
    const back = parseProjectFile(serializeProject(p));
    expect(back.planning?.power?.solarW).toBe(100);
    expect(back.planning?.cut?.kerf).toBe(3);
  });
});
