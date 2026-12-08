import type { CabinetParams, GroupNode, PartNode, SceneNode, Vec3 } from "./model";

export interface GeneratorIssue {
  level: "error" | "warning";
  message: string;
}

export interface GeneratedCabinet {
  children: SceneNode[];
  issues: GeneratorIssue[];
  derived: {
    innerWidth: number;
    innerHeight: number;
    innerDepth: number;
    drawerBoxWidth: number;
    drawerBoxDepth: number;
    drawerBoxHeight: number;
    frontHeight: number;
  };
}

export function defaultCabinetParams(): CabinetParams {
  return {
    kind: "cabinet",
    width: 600,
    depth: 500,
    height: 450,
    thickness: 15,
    backThickness: 9,
    materialId: "birch",
    drawerCount: 1,
    drawerSideThickness: 12,
    drawerBottomThickness: 9,
    drawerMaterialId: "birch",
    drawerDepth: 450,
    drawerBoxHeight: 0,
    extension: 400,
    runnerClearance: 12.5,
    frontGap: 3,
    frontThickness: 15,
    slideType: "telescopic-side",
  };
}

const NO_EDGES = { front: false, back: false, left: false, right: false };

/**
 * Erzeugt die Bauteile eines Korpus mit 0..n Schubladen.
 * Lokales System: Bezugsecke hinten? Nein – Ursprung = vordere untere linke Ecke,
 * X = Breite, Y = Tiefe (Front bei Y=0, Rückwand bei Y=depth), Z = Höhe.
 * Schubladen öffnen entlang −Y (aus der Front heraus).
 * Außenmaße sind fixiert: Änderungen der Plattenstärken verändern nur Innenmaße.
 * IDs sind stabil (groupId + Rolle), damit Auswahl und Bezüge eine Neuberechnung überstehen.
 */
export function generateCabinet(group: Pick<GroupNode, "id" | "name">, p: CabinetParams, partNo: (role: string) => string): GeneratedCabinet {
  const issues: GeneratorIssue[] = [];
  const t = p.thickness;
  const W = p.width;
  const D = p.depth;
  const H = p.height;
  const children: SceneNode[] = [];
  const gid = group.id;

  if (W <= 2 * t + 1 || H <= 2 * t + 1 || D <= p.backThickness + 1) {
    issues.push({ level: "error", message: "Außenmaße sind kleiner als die Summe der Plattenstärken." });
  }

  const part = (role: string, name: string, parentId: string, pos: Vec3, size: Vec3, thicknessAxis: "x" | "y" | "z", materialId: string, extra: Partial<PartNode> = {}): PartNode => ({
    id: `${parentId}:${role}`,
    type: "part",
    name,
    parentId,
    role,
    partNo: partNo(`${parentId}:${role}`),
    category: "panel",
    transform: { position: pos, rotation: { x: 0, y: 0, z: 0 } },
    size,
    thicknessAxis,
    materialId,
    grain: "length",
    edges: { ...NO_EDGES },
    visible: true,
    locked: false,
    ...extra,
  });

  const innerW = W - 2 * t;
  const innerH = H - 2 * t;
  const innerD = D - p.backThickness;

  children.push(part("side-left", "Seitenwand links", gid, { x: 0, y: 0, z: 0 }, { x: t, y: D, z: H }, "x", p.materialId, { edges: { front: true, back: false, left: false, right: false } }));
  children.push(part("side-right", "Seitenwand rechts", gid, { x: W - t, y: 0, z: 0 }, { x: t, y: D, z: H }, "x", p.materialId, { edges: { front: true, back: false, left: false, right: false } }));
  children.push(part("bottom", "Boden", gid, { x: t, y: 0, z: 0 }, { x: innerW, y: innerD, z: t }, "z", p.materialId));
  children.push(part("top", "Deckel", gid, { x: t, y: 0, z: H - t }, { x: innerW, y: innerD, z: t }, "z", p.materialId, { edges: { front: true, back: false, left: false, right: false } }));
  children.push(part("back", "Rückwand", gid, { x: t, y: D - p.backThickness, z: t }, { x: innerW, y: p.backThickness, z: innerH }, "y", p.materialId));

  const n = Math.max(0, Math.floor(p.drawerCount));
  const slotH = n > 0 ? innerH / n : 0;
  const frontH = slotH - 2 * p.frontGap;
  const boxW = innerW - 2 * p.runnerClearance;
  const maxBoxD = innerD - p.frontThickness - 5; // 5 mm Luft zur Rückwand
  const boxD = Math.min(p.drawerDepth, maxBoxD);
  const boxH = p.drawerBoxHeight > 0 ? Math.min(p.drawerBoxHeight, slotH - 20) : Math.max(0, frontH - 30);
  const ds = p.drawerSideThickness;
  const db = p.drawerBottomThickness;

  if (n > 0) {
    if (p.drawerDepth > maxBoxD) issues.push({ level: "warning", message: `Schubladentiefe auf ${maxBoxD.toFixed(1)} mm begrenzt (verfügbare Innentiefe).` });
    if (boxW <= 2 * ds) issues.push({ level: "error", message: "Schubladenkasten zu schmal für die Seitenstärke." });
    if (frontH <= 0 || boxH <= db) issues.push({ level: "error", message: "Schubladenhöhe zu gering." });
    if (p.extension > boxD + p.frontThickness) issues.push({ level: "warning", message: `Auszug ${p.extension} mm ist länger als der Schubladenkasten (Überauszug) – nur mit geeigneter Führung möglich.` });
  }

  for (let i = 0; i < n; i++) {
    const did = `${gid}:drawer${i + 1}`;
    const z0 = t + i * slotH;
    const drawer: GroupNode = {
      id: did,
      type: "group",
      name: `Schublade ${i + 1}`,
      parentId: gid,
      role: `drawer${i + 1}`,
      transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
      visible: true,
      locked: false,
      joint: { type: "prismatic", axis: { x: 0, y: -1, z: 0 }, pivot: { x: 0, y: 0, z: 0 }, min: 0, max: p.extension, value: 0, label: "Auszug" },
    };
    children.push(drawer);
    const fx = t + p.frontGap;
    const fz = z0 + p.frontGap;
    children.push(part("front", `Front Schublade ${i + 1}`, did, { x: fx, y: 0, z: fz }, { x: innerW - 2 * p.frontGap, y: p.frontThickness, z: frontH }, "y", p.materialId, { edges: { front: true, back: true, left: true, right: true } }));
    const bx = t + p.runnerClearance;
    const by = p.frontThickness;
    const bz = z0 + Math.max(p.frontGap, 10);
    children.push(part("box-left", `Zarge links S${i + 1}`, did, { x: bx, y: by, z: bz }, { x: ds, y: boxD, z: boxH }, "x", p.drawerMaterialId));
    children.push(part("box-right", `Zarge rechts S${i + 1}`, did, { x: bx + boxW - ds, y: by, z: bz }, { x: ds, y: boxD, z: boxH }, "x", p.drawerMaterialId));
    children.push(part("box-back", `Hinterstück S${i + 1}`, did, { x: bx + ds, y: by + boxD - ds, z: bz }, { x: boxW - 2 * ds, y: ds, z: boxH }, "y", p.drawerMaterialId));
    children.push(part("box-bottom", `Schubladenboden S${i + 1}`, did, { x: bx + ds, y: by, z: bz }, { x: boxW - 2 * ds, y: boxD - ds, z: db }, "z", p.drawerMaterialId));
    const gw = Math.min(160, (innerW - 2 * p.frontGap) * 0.4);
    children.push(part("handle", `Griff S${i + 1}`, did, { x: fx + (innerW - 2 * p.frontGap - gw) / 2, y: -25, z: fz + frontH - Math.min(40, frontH / 3) }, { x: gw, y: 25, z: 12 }, "z", "alu", { category: "hardware", isHandle: true }));
    // Führungsschienen (feststehend, Teil des Korpus)
    const rh = Math.min(45, boxH);
    children.push(part(`runner-left-${i + 1}`, `Führung links S${i + 1}`, gid, { x: t, y: p.frontThickness, z: bz + 10 }, { x: p.runnerClearance, y: boxD, z: rh }, "x", "steel", { category: "hardware" }));
    children.push(part(`runner-right-${i + 1}`, `Führung rechts S${i + 1}`, gid, { x: W - t - p.runnerClearance, y: p.frontThickness, z: bz + 10 }, { x: p.runnerClearance, y: boxD, z: rh }, "x", "steel", { category: "hardware" }));
  }

  return {
    children,
    issues,
    derived: { innerWidth: innerW, innerHeight: innerH, innerDepth: innerD, drawerBoxWidth: boxW, drawerBoxDepth: boxD, drawerBoxHeight: boxH, frontHeight: frontH },
  };
}
