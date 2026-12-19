/// <reference types="node" />
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { AnimationMixer, Box3, type Group, type Mesh, type Object3D, Quaternion, Vector3, type AnimationClip } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { addCabinet, addPanel, createProject, findNode } from "../src/core/project";
import { defaultCabinetParams } from "../src/core/generators";
import { analyzeStatic, motionIssues } from "../src/core/analysis";
import { parseProjectFile, serializeProject } from "../src/core/serialization";
import type { GroupNode, Project } from "../src/core/model";
import { bodyModelOf, buildVehicleGeometry, defaultLayers, type GeometryOptions } from "../src/vehicle/geometry";
import { PROACE_CITY, resolveMeasurements } from "../src/vehicle/resolve";
import { buildContour, clearanceToBody, CONTOUR_CAL_HEIGHTS, CONTOUR_FILE, contourKey, datumDistance, minHalfWidth, modelWidthAt, wallCells, widthAtHeight } from "../src/vehicle/contour";
import { COMPONENT_GROUP_TOGGLE, DOOR_NODES, doorClipTime, isOuterSkin, partToggle } from "../src/vehicle/modelParts";
import manifest from "../src/assets/vehicle/manifest.json";

const ASSET_DIR = "assets/vehicles/proace-city-l2/v1.0";
const geom = (p: Project, opts: GeometryOptions = {}) => buildVehicleGeometry(resolveMeasurements(PROACE_CITY, p.vehicle.variant, p.vehicle.overrides), p.layers, { bodyModel: bodyModelOf(p), ...opts });
const contourProject = () => {
  const p = createProject();
  p.vehicle.bodyModel = "contour";
  return p;
};

async function loadGlb(path: string): Promise<{ scene: Group; animations: AnimationClip[] }> {
  const buf = readFileSync(path);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return new Promise((resolve, reject) => loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "", resolve, reject));
}

const world = (o: Object3D) => o.getWorldPosition(new Vector3());

describe.each(["browser", "detailed"] as const)("Runtime vehicle model %s", (variant) => {
  let scene: Group;
  let animations: AnimationClip[];
  beforeAll(async () => {
    ({ scene, animations } = await loadGlb(`src/assets/vehicle/proace-city-l2-${variant}.glb`));
    scene.updateMatrixWorld(true);
  });

  it("keeps the scale: datum distances 1229 / 2167 / 2975 mm", () => {
    const d = (a: string, b: string) => world(scene.getObjectByName(a)!).distanceTo(world(scene.getObjectByName(b)!)) * 1000;
    expect(d("DATUM_WHEEL_CLEAR_LEFT", "DATUM_WHEEL_CLEAR_RIGHT")).toBeCloseTo(1229, 0);
    expect(d("DATUM_REAR_FLOOR_CENTER", "DATUM_CARGO_FRONT")).toBeCloseTo(2167, 0);
    expect(d("DATUM_REAR_AXLE", "DATUM_FRONT_AXLE")).toBeCloseTo(2975, 0);
    // Origin at the rear sill on the raw floor; forward is -Z in glTF
    expect(world(scene.getObjectByName("DATUM_REAR_FLOOR_CENTER")!).length()).toBeLessThan(1e-6);
    expect(world(scene.getObjectByName("DATUM_CARGO_FRONT")!).z).toBeCloseTo(-2.167, 6);
  });

  it("every mesh belongs to a known component group with a visibility toggle", () => {
    const groups = new Set<string>();
    scene.traverse((o) => {
      if (!(o as Mesh).isMesh) return;
      const g = o.userData.component_group as string;
      groups.add(g);
      expect(COMPONENT_GROUP_TOGGLE[g], o.name).toBeDefined();
    });
    const exterior = ["09_LEFT_OUTER", "10_RIGHT_OUTER", "11_OUTER_FRONT_REAR", "13_WHEELS", "14_ROOF_RACK"];
    for (const g of exterior) expect(groups.has(g)).toBe(variant === "detailed");
  });

  it("door parents carry the door toggle for all their children", () => {
    for (const [name, def] of Object.entries(DOOR_NODES)) {
      const door = scene.getObjectByName(name)!;
      expect(door.children.length).toBeGreaterThan(0);
      door.traverse((o) => {
        if (!(o as Mesh).isMesh) return;
        const ancestors: string[] = [];
        for (let p = o.parent; p; p = p.parent) ancestors.push(p.name);
        expect(partToggle(o.userData.component_group, ancestors)).toBe(def.toggle);
      });
    }
  });

  it("door clips: closed at 0, modelled end position at 1 (95° / 105 + 780 mm)", () => {
    const mixer = new AnimationMixer(scene);
    const actions = Object.values(DOOR_NODES).map((d) => {
      const a = mixer.clipAction(animations.find((c) => c.name === d.clip)!);
      a.play();
      a.paused = true;
      return a;
    });
    const left = scene.getObjectByName("DOOR_REAR_LEFT")!;
    const slide = scene.getObjectByName("DOOR_SLIDE_RIGHT")!;
    const at = (f: number) => {
      for (const a of actions) a.time = doorClipTime(f);
      mixer.update(0);
    };
    at(0);
    const closedQ = left.quaternion.clone();
    const closedP = slide.position.clone();
    at(1);
    const angle = (2 * Math.acos(Math.min(1, Math.abs(new Quaternion().copy(closedQ).invert().multiply(left.quaternion).w))) * 180) / Math.PI;
    expect(angle).toBeCloseTo(95, 0);
    const move = slide.position.clone().sub(closedP);
    expect(move.x * 1000).toBeCloseTo(105, 0);
    expect(move.z * 1000).toBeCloseTo(780, 0); // +Z in glTF = rearward
  });

  it("shape corrections: closed doors meet the body with panel gaps of a few millimetres", () => {
    const box = (n: string) => new Box3().setFromObject(scene.getObjectByName(n)!);
    // The moulded overhead shelf replaces the flat box in both variants and stays below the headliner
    expect(scene.getObjectByName("Cab_overhead_package_shelf")).toBeUndefined();
    const shelf = box("Cab_overhead_shelf_moulded_tray");
    expect(shelf.max.y).toBeLessThan(box("Cab_headliner_contour").max.y);
    expect(shelf.max.x - shelf.min.x).toBeGreaterThan(1.35);
    if (variant !== "detailed") return;
    // Sliding door: 5 mm to the rear quarter, 4 mm to the cab door (glTF -Z = forward)
    const slider = box("Slider_outer_pressed_panel");
    expect((box("Right_outer_rear_quarter").min.z - slider.max.z) * 1000).toBeCloseTo(5, 0);
    expect((slider.min.z - box("Right_CabDoor_lower_exterior").max.z) * 1000).toBeCloseTo(4, 0);
    // Rear corners reach back to the plane of the closed doors; the door edges move with the leaves
    const door = box("LEFT_rear_door_outer_white_skin");
    for (const side of ["left", "right"]) expect(box(`Rear_corner_outer_pillar_cap_${side}`).max.z).toBeGreaterThan(door.max.z - 0.02);
    expect(door.max.y).toBeLessThan(box("OuterRoof_curved_vehicle_shell").max.y);
    for (const name of ["LEFT_rear_door_edge_closing", "RIGHT_rear_door_edge_closing"]) expect(scene.getObjectByName(name)!.parent!.name).toMatch(/^DOOR_REAR_/);
  });

  it("outer skin is recognised (transparent with the body slider)", () => {
    let outer = 0;
    scene.traverse((o) => {
      if ((o as Mesh).isMesh && isOuterSkin(o.userData.component_group, o.name)) outer++;
    });
    if (variant === "detailed") expect(outer).toBeGreaterThan(100);
    expect(isOuterSkin("02_LEFT_INNER", "Left_rear_sculpted_inner_pressing")).toBe(false);
  });
});

describe("Versioned source package", () => {
  it("runtime files are built from the unchanged source files (sha256)", () => {
    const sha = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");
    for (const v of Object.values(manifest.variants)) {
      expect(sha(`${ASSET_DIR}/${v.source}`)).toBe(v.sourceSha256);
      expect(sha(`src/assets/vehicle/${v.runtime}`)).toBe(v.sha256);
    }
    expect(sha(`${ASSET_DIR}/Proace_City_L2_Detailed.glb`)).toBe(CONTOUR_FILE.source.sha256);
  });
});

describe("Body contour from the model", () => {
  const c = buildContour();
  it("datum checks of the extracted contour", () => {
    expect(datumDistance(c, "DATUM_WHEEL_CLEAR_LEFT", "DATUM_WHEEL_CLEAR_RIGHT")).toBeCloseTo(1229, 6);
    expect(datumDistance(c, "DATUM_REAR_FLOOR_CENTER", "DATUM_CARGO_FRONT")).toBe(2167);
  });
  it("default values of the width measurements are the model widths (status ESTIMATED)", () => {
    const ms = resolveMeasurements(PROACE_CITY, "L2", {});
    for (const z of CONTOUR_CAL_HEIGHTS) {
      const m = ms.get(contourKey(z))!;
      expect(m.value).toBe(modelWidthAt(CONTOUR_FILE, z));
      expect(m.status).toBe("GESCHAETZT");
    }
  });
  it("no single width: narrow at the pillars, wide in the pressed fields, tapering toward the roof", () => {
    const r250 = widthAtHeight(c, 250);
    const r800 = widthAtHeight(c, 800);
    const r1000 = widthAtHeight(c, 1000);
    expect(r800.min!).toBeLessThan(r800.typical! - 100); // pillar mid-wall
    expect(r800.max!).toBeLessThanOrEqual(1640); // never wider than the nominal 1,630 mm + tolerance
    expect(r250.typical!).toBeLessThan(r800.typical!);
    expect(r1000.typical!).toBeLessThan(r800.typical!);
  });
  it("a measured width moves the walls at its height and fades in between", () => {
    const ms = resolveMeasurements(PROACE_CITY, "L2", { [contourKey(800)]: { value: 1580, status: "GEMESSEN", tolerance: 2, verifiedAt: "2026-12-18T00:00:00Z" } });
    const cal = buildContour(ms);
    const h = c.heights.indexOf(800);
    expect(cal.correction[h]).toBeCloseTo((1580 - modelWidthAt(CONTOUR_FILE, 800)) / 2, 6);
    const i = c.stations.indexOf(625);
    expect(cal.left[i]![h]! - c.left[i]![h]!).toBeCloseTo(cal.correction[h]!, 6);
    expect(widthAtHeight(cal, 800).typical!).toBeCloseTo(1580, -1);
  });
  it("merged wall boxes are conservative: no sample lies inside the wall box", () => {
    for (const grid of [c.left, c.rightOpen]) {
      const cells = wallCells(c, grid);
      c.stations.forEach((y, i) =>
        c.heights.forEach((z, h) => {
          const v = grid[i]![h];
          if (v == null) return;
          const cell = cells.find((k) => y > k.y0 && y < k.y1 && z > k.z0 && z < k.z1);
          expect(cell, `${y}/${z}`).toBeDefined();
          expect(cell!.x).toBeLessThanOrEqual(v);
        }),
      );
      expect(cells.length).toBeLessThan(300);
    }
  });
  it("clearance of a box to walls and ceiling", () => {
    const g = clearanceToBody(c, { x: -600, y: 1500, z: 400 }, { x: 600, y: 1900, z: 900 });
    expect(g.left).toBe(minHalfWidth(c, "left", 1500, 1900, 400, 900)! - 600);
    expect(g.ceiling!).toBeGreaterThan(100);
  });
});

describe("Collision model 'contour'", () => {
  it("is used only for L2 and only when chosen; old files stay nominal", () => {
    const p = createProject();
    expect(bodyModelOf(p)).toBe("nominal");
    p.vehicle.bodyModel = "contour";
    expect(bodyModelOf(p)).toBe("contour");
    expect(bodyModelOf({ vehicle: { ...p.vehicle, variant: "L1" } })).toBe("nominal");
    const back = parseProjectFile(serializeProject(p));
    expect(back.vehicle.bodyModel).toBe("contour");
    const old = JSON.parse(serializeProject(createProject())) as { project?: { vehicle: Record<string, unknown> } } & { vehicle?: Record<string, unknown> };
    const v = old.project?.vehicle ?? old.vehicle!;
    delete v.bodyModel;
    expect(bodyModelOf(parseProjectFile(JSON.stringify(old)))).toBe("nominal");
  });

  it("replaces the flat walls and roof by contour boxes and uses the modelled wheel housings", () => {
    const g = geom(contourProject());
    expect(g.bodyModel).toBe("contour");
    expect(g.solids.some((s) => s.id === "wall-left" || s.id === "roof")).toBe(false);
    expect(g.solids.filter((s) => s.id.startsWith("wall-left-c")).length).toBeGreaterThan(20);
    expect(g.solids.filter((s) => s.id.startsWith("roof-c")).length).toBeGreaterThan(10);
    const arch = g.solids.find((s) => s.id === "arch-left")!;
    expect(arch.size.z).toBe(334);
    expect(arch.matrix.elements[13]).toBe(364);
    expect(arch.matrix.elements[12] + arch.size.x).toBeCloseTo(-614.5, 6); // 1229 mm between the arches stays
    expect(g.usable.widthByHeight).toHaveLength(6);
  });

  it("a box that fits the nominal width hits the pillar of the contour", () => {
    const place = (p: Project) => addPanel(p, { name: "Regal", size: { x: 120, y: 200, z: 300 }, position: { x: -800, y: 1150, z: 600 } });
    const nominal = createProject();
    place(nominal);
    expect(analyzeStatic(nominal, geom(nominal)).filter((i) => i.kind === "overlap")).toHaveLength(0);
    const contour = contourProject();
    place(contour);
    const hits = analyzeStatic(contour, geom(contour)).filter((i) => i.kind === "overlap");
    expect(hits.some((i) => i.otherSolidId?.startsWith("wall-left-c"))).toBe(true);
  });

  it("covering a wiring loom or vent is a warning (keep access free), not an error", () => {
    const p = contourProject();
    addPanel(p, { name: "Kiste", size: { x: 300, y: 200, z: 200 }, position: { x: -740, y: 120, z: 150 } });
    const iss = analyzeStatic(p, geom(p));
    const svc = iss.filter((i) => i.kind === "service");
    expect(svc.length).toBeGreaterThan(0);
    expect(svc.every((i) => i.severity === "warning")).toBe(true);
  });

  it("wall lining follows the contour inward and never lies outside it", () => {
    const p = contourProject();
    p.layers = defaultLayers().map((l) => ({ ...l, enabled: l.zone === "wall" }));
    const g = geom(p);
    const c = g.contour!;
    const lining = g.solids.filter((s) => s.layerId === "lining-wall" && s.id.includes("-L-"));
    expect(lining.length).toBeGreaterThan(1);
    for (const s of lining) {
      const x = s.matrix.elements[12]!;
      const y0 = s.matrix.elements[13]!;
      const z0 = s.matrix.elements[14]!;
      const wall = minHalfWidth(c, "left", y0 + 1, y0 + s.size.y - 1, z0 + 1, z0 + s.size.z - 1)!;
      expect(-x).toBeLessThanOrEqual(wall - 19 + 1e-6); // insulation (19 mm) sits between wall and lining
    }
  });
});

describe("Doors in the motion check", () => {
  const rearSlide = (p: Project) => {
    const rear = addCabinet(p, { ...defaultCabinetParams(), width: 1100, depth: 900, height: 280, extension: 600, drawerDepth: 800 }, { position: { x: -550, y: 80, z: 0 } });
    return `${rear.id}:drawer1`;
  };
  it("closed rear doors stop a rear pull-out: warning that it only opens with open doors", () => {
    const p = createProject();
    const id = rearSlide(p);
    const closed = motionIssues(p, geom(p, { doors: { slideOpen: false, rearOpen: false } })).issues.find((i) => i.jointId === id);
    expect(closed?.severity).toBe("warning");
    expect(closed?.message).toMatch(/bei geöffneten Hecktüren ganz auf/);
    // deliberately opened: the opened leaves stand beside the opening, the pull-out runs free
    expect(motionIssues(p, geom(p, { doors: { slideOpen: false, rearOpen: true } })).issues.filter((i) => i.jointId === id)).toEqual([]);
    // legacy (no door state given): as before
    expect(motionIssues(p, geom(p)).issues.filter((i) => i.jointId === id)).toEqual([]);
  });
  it("door leaves never count in the static check (hidden or not)", () => {
    const p = createProject();
    const id = rearSlide(p);
    (findNode(p, id) as GroupNode).joint!.value = 600;
    expect(analyzeStatic(p, geom(p, { doors: { slideOpen: false, rearOpen: false } })).filter((i) => i.otherSolidId?.startsWith("door-"))).toEqual([]);
  });
});
