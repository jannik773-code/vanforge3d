import type { CabinetParams, GroupNode, PartNode, SceneNode, Vec3 } from "./model";
import { tr } from "./i18n";
import { flapJoint } from "./flapJoint";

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
    /** Anzahl Schubladen gesamt (Reihen × Spalten) */
    drawerTotal: number;
    /** tatsächliche Schienenlänge */
    slideLength: number;
    /** lichte Breite je Spalte */
    columnWidth: number;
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
    issues.push({ level: "error", message: tr("Außenmaße sind kleiner als die Summe der Plattenstärken.") });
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
  const hasTop = p.topPanel !== false;
  const innerH = hasTop ? H - 2 * t : H - t;
  const innerD = D - p.backThickness;
  const cols = Math.min(3, Math.max(1, Math.floor(p.drawerColumns ?? 1)));
  const overlay = p.frontStyle === "overlay";
  const frontMat = p.frontMaterialId ?? p.materialId;
  const handleStyle = p.handleStyle ?? "bar";
  const slide = p.slideType ?? "telescopic-side";

  children.push(part("side-left", "Seitenwand links", gid, { x: 0, y: 0, z: 0 }, { x: t, y: D, z: H }, "x", p.materialId, { edges: { front: true, back: false, left: false, right: false } }));
  children.push(part("side-right", "Seitenwand rechts", gid, { x: W - t, y: 0, z: 0 }, { x: t, y: D, z: H }, "x", p.materialId, { edges: { front: true, back: false, left: false, right: false } }));
  children.push(part("bottom", "Boden", gid, { x: t, y: 0, z: 0 }, { x: innerW, y: innerD, z: t }, "z", p.materialId));
  if (hasTop) children.push(part("top", "Deckel", gid, { x: t, y: 0, z: H - t }, { x: innerW, y: innerD, z: t }, "z", p.materialId, { edges: { front: true, back: false, left: false, right: false } }));
  children.push(part("back", "Rückwand", gid, { x: t, y: D - p.backThickness, z: t }, { x: innerW, y: p.backThickness, z: innerH }, "y", p.materialId));

  // Spalten (Schubladen nebeneinander) mit Mittelwänden in Korpusstärke
  const colW = (innerW - (cols - 1) * t) / cols;
  const colX = (c: number) => t + c * (colW + t);
  for (let c = 1; c < cols; c++) {
    children.push(part(`divider-${c}`, `Mittelwand ${c}`, gid, { x: colX(c) - t, y: 0, z: t }, { x: t, y: innerD, z: innerH }, "x", p.materialId, { edges: { front: true, back: false, left: false, right: false } }));
  }

  const n = Math.max(0, Math.floor(p.drawerCount));
  // Reihenhöhen: Verhältnisse von oben nach unten; Reihe 0 = unten
  const ratiosTopDown = p.drawerRatios && p.drawerRatios.length === n && p.drawerRatios.every((r) => r > 0) ? p.drawerRatios : null;
  const sumR = ratiosTopDown ? ratiosTopDown.reduce((a, b) => a + b, 0) : n;
  const rowH = (i: number) => (n === 0 ? 0 : ratiosTopDown ? (innerH * ratiosTopDown[n - 1 - i]!) / sumR : innerH / n);
  const rowZ = (i: number) => {
    let z = t;
    for (let k = 0; k < i; k++) z += rowH(k);
    return z;
  };
  const boxW = colW - 2 * p.runnerClearance;
  const by = overlay ? 0 : p.frontThickness;
  const maxBoxD = innerD - by - 5; // 5 mm Luft zur Rückwand
  const boxD = Math.min(p.drawerDepth, maxBoxD);
  const boxHFor = (slotH: number) => (p.drawerBoxHeight > 0 ? Math.min(p.drawerBoxHeight, slotH - 20) : Math.max(0, slotH - 2 * p.frontGap - 30));
  const ds = p.drawerSideThickness;
  const db = p.drawerBottomThickness;
  const maxSlide = innerD - by;
  let slideLen = boxD;
  if (p.slideLength && p.slideLength > 0) {
    slideLen = Math.min(p.slideLength, maxSlide);
    if (n > 0 && p.slideLength > maxSlide) issues.push({ level: "warning", message: tr("Schienenlänge {0} mm passt nicht in die Innentiefe – auf {1} mm begrenzt.", p.slideLength, maxSlide.toFixed(1)) });
  }
  const minSlotH = n > 0 ? Math.min(...Array.from({ length: n }, (_, i) => rowH(i))) : 0;
  const frontH0 = rowH(0) - 2 * p.frontGap;
  const boxH0 = boxHFor(rowH(0));

  if (n > 0) {
    if (p.drawerDepth > maxBoxD) issues.push({ level: "warning", message: tr("Schubladentiefe auf {0} mm begrenzt (verfügbare Innentiefe).", maxBoxD.toFixed(1)) });
    if (boxW <= 2 * ds) issues.push({ level: "error", message: tr("Schubladenkasten zu schmal für die Seitenstärke.") });
    if (minSlotH - 2 * p.frontGap <= 0 || boxHFor(minSlotH) <= db) issues.push({ level: "error", message: tr("Schubladenhöhe zu gering.") });
    if (p.extension > boxD + p.frontThickness) issues.push({ level: "warning", message: tr("Auszug {0} mm ist länger als der Schubladenkasten (Überauszug) – nur mit geeigneter Führung möglich.", p.extension) });
    else if (p.slideLength && p.slideLength > 0 && p.extension > slideLen + 1) issues.push({ level: "warning", message: tr("Auszug {0} mm ist länger als die Schiene ({1} mm) – dafür ist ein Überauszug nötig.", p.extension, slideLen.toFixed(0)) });
  }

  const RUNNER_NAME: Record<string, string> = { "telescopic-side": tr("Führung"), "heavy-duty": tr("Schwerlastführung"), undermount: tr("Unterflurführung") };
  const runnerName = RUNNER_NAME[slide] ?? tr("Führung");

  for (let i = 0; i < n; i++) {
    const z0 = rowZ(i);
    const slotH = rowH(i);
    const boxH = boxHFor(slotH);
    for (let c = 0; c < cols; c++) {
      const k = i * cols + c + 1;
      const did = `${gid}:drawer${k}`;
      const x0 = colX(c);
      const drawer: GroupNode = {
        id: did,
        type: "group",
        name: `Schublade ${k}`,
        parentId: gid,
        role: `drawer${k}`,
        transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
        visible: true,
        locked: false,
        joint: { type: "prismatic", axis: { x: 0, y: -1, z: 0 }, pivot: { x: 0, y: 0, z: 0 }, min: 0, max: p.extension, value: 0, label: "Auszug" },
      };
      children.push(drawer);
      let fx: number, fz: number, fw: number, fh: number, fy: number;
      if (overlay) {
        const left = c === 0 ? 0 : x0 - t / 2;
        const right = c === cols - 1 ? W : x0 + colW + t / 2;
        const bottom = i === 0 ? 0 : z0;
        const top = i === n - 1 ? H : z0 + slotH;
        fx = left + p.frontGap / 2;
        fw = right - left - p.frontGap;
        fz = bottom + p.frontGap / 2;
        fh = top - bottom - p.frontGap;
        fy = -p.frontThickness;
      } else {
        fx = x0 + p.frontGap;
        fw = colW - 2 * p.frontGap;
        fz = z0 + p.frontGap;
        fh = slotH - 2 * p.frontGap;
        fy = 0;
      }
      children.push(part("front", `Front Schublade ${k}`, did, { x: fx, y: fy, z: fz }, { x: fw, y: p.frontThickness, z: fh }, "y", frontMat, { edges: { front: true, back: true, left: true, right: true } }));
      const bx = x0 + p.runnerClearance;
      const bz = z0 + Math.max(p.frontGap, 10);
      children.push(part("box-left", `Zarge links S${k}`, did, { x: bx, y: by, z: bz }, { x: ds, y: boxD, z: boxH }, "x", p.drawerMaterialId));
      children.push(part("box-right", `Zarge rechts S${k}`, did, { x: bx + boxW - ds, y: by, z: bz }, { x: ds, y: boxD, z: boxH }, "x", p.drawerMaterialId));
      children.push(part("box-back", `Hinterstück S${k}`, did, { x: bx + ds, y: by + boxD - ds, z: bz }, { x: boxW - 2 * ds, y: ds, z: boxH }, "y", p.drawerMaterialId));
      children.push(part("box-bottom", `Schubladenboden S${k}`, did, { x: bx + ds, y: by, z: bz }, { x: boxW - 2 * ds, y: boxD - ds, z: db }, "z", p.drawerMaterialId));
      const hz = fz + fh - Math.min(40, fh / 3);
      if (handleStyle === "bar") {
        const gw = Math.min(160, fw * 0.4);
        children.push(part("handle", `Griff S${k}`, did, { x: fx + (fw - gw) / 2, y: fy - 25, z: hz }, { x: gw, y: 25, z: 12 }, "z", "alu", { category: "hardware", isHandle: true }));
      } else if (handleStyle === "knob") {
        children.push(part("handle", `Knopf S${k}`, did, { x: fx + (fw - 30) / 2, y: fy - 25, z: Math.max(fz, hz - 9) }, { x: 30, y: 25, z: 30 }, "z", "alu", { category: "hardware", isHandle: true }));
      } else if (handleStyle === "pushlock") {
        children.push(part("handle", `Push-Lock S${k}`, did, { x: fx + (fw - 38) / 2, y: fy - 12, z: Math.max(fz, hz - 13) }, { x: 38, y: 12, z: 38 }, "z", "steel", { category: "hardware", isHandle: true }));
      }
      // Führungsschienen (feststehend, Teil des Korpus)
      if (slide === "undermount") {
        const rw = Math.min(40, boxW / 3);
        children.push(part(`runner-left-${k}`, `${runnerName} links S${k}`, gid, { x: bx, y: by, z: bz - 10 }, { x: rw, y: slideLen, z: 10 }, "z", "steel", { category: "hardware" }));
        children.push(part(`runner-right-${k}`, `${runnerName} rechts S${k}`, gid, { x: bx + boxW - rw, y: by, z: bz - 10 }, { x: rw, y: slideLen, z: 10 }, "z", "steel", { category: "hardware" }));
      } else {
        const rh = Math.min(slide === "heavy-duty" ? 70 : 45, boxH);
        const rz = slide === "heavy-duty" ? bz + Math.max(0, Math.min(10, boxH - rh)) : bz + 10;
        children.push(part(`runner-left-${k}`, `${runnerName} links S${k}`, gid, { x: x0, y: by, z: rz }, { x: p.runnerClearance, y: slideLen, z: rh }, "x", "steel", { category: "hardware" }));
        children.push(part(`runner-right-${k}`, `${runnerName} rechts S${k}`, gid, { x: x0 + colW - p.runnerClearance, y: by, z: rz }, { x: p.runnerClearance, y: slideLen, z: rh }, "x", "steel", { category: "hardware" }));
      }
    }
  }

  // Cabinet without drawers: one flap over the whole opening
  if (n === 0 && p.flap) {
    const did = `${gid}:flap`;
    const ft = p.frontThickness;
    const top = hasTop ? H - t : H;
    const size = overlay ? { x: W - p.frontGap, y: ft, z: H - p.frontGap } : { x: innerW - 2 * p.frontGap, y: ft, z: top - t - 2 * p.frontGap };
    const at = overlay ? { x: p.frontGap / 2, y: -ft, z: p.frontGap / 2 } : { x: t + p.frontGap, y: 0, z: t + p.frontGap };
    if (size.x <= 0 || size.z <= 0) issues.push({ level: "error", message: tr("Außenmaße sind kleiner als die Summe der Plattenstärken.") });
    children.push({
      id: did,
      type: "group",
      name: "Klappe",
      parentId: gid,
      role: "flap",
      transform: { position: at, rotation: { x: 0, y: 0, z: 0 } },
      visible: true,
      locked: false,
      joint: flapJoint(size, { axis: "y", sign: -1 }, p.flap),
    });
    children.push(part("front", "Front Klappe", did, { x: 0, y: 0, z: 0 }, size, "y", frontMat, { edges: { front: true, back: true, left: true, right: true } }));
    // The handle sits on the free edge: below on a flap that opens upwards, above on one that opens downwards
    const handle = (name: string, w: number, d: number, h: number, material: string) => {
      const inset = Math.min(20, Math.max(0, (size.z - h) / 2));
      children.push(part("handle", name, did, { x: (size.x - w) / 2, y: -d, z: p.flap === "up" ? inset : size.z - inset - h }, { x: w, y: d, z: h }, "z", material, { category: "hardware", isHandle: true }));
    };
    if (handleStyle === "bar") handle("Griff Klappe", Math.min(160, size.x * 0.4), 25, 12, "alu");
    else if (handleStyle === "knob") handle("Knopf Klappe", 30, 25, 30, "alu");
    else if (handleStyle === "pushlock") handle("Push-Lock Klappe", 38, 12, 38, "steel");
  }

  return {
    children,
    issues,
    derived: { innerWidth: innerW, innerHeight: innerH, innerDepth: innerD, drawerBoxWidth: boxW, drawerBoxDepth: boxD, drawerBoxHeight: boxH0, frontHeight: frontH0, drawerTotal: n * cols, slideLength: slideLen, columnWidth: colW },
  };
}
