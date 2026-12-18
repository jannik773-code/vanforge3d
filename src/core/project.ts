import { defaultLayers } from "../vehicle/geometry";
import { PROACE_CITY } from "../vehicle/resolve";
import { generateCabinet } from "./generators";
import { generateFurniture, type FurnitureParams, type KitContext } from "./furnitureKit";
import { newId } from "./ids";
import { defaultMaterials } from "./materials";
import type { Axis, CabinetParams, GroupNode, PanelCut, PartNode, Project, SceneNode, Transform, Vec3 } from "./model";
import { isPlainRect, normalizeCut, planeAxes, planeOffset, scaleCut } from "./panelCut";
import { descendantIds, indexNodes, matrixToTransform, nodeLocalMatrix, transformToMatrix, worldMatrix } from "./transforms";
import { fastenerEmbed, fastenerSize, findFastener, type FastenerSpec } from "./fasteners";
import { Matrix4, Quaternion, Vector3 } from "three";
import { tr } from "./i18n";

export const APP_VERSION = "0.2.0";
export const SCHEMA_VERSION = 1;

export function createProject(name = tr("Neues Projekt")): Project {
  const now = new Date().toISOString();
  return {
    schemaVersion: SCHEMA_VERSION,
    meta: { name, createdAt: now, modifiedAt: now, appVersion: APP_VERSION, notes: "" },
    vehicle: {
      definitionId: PROACE_CITY.id,
      definitionVersion: PROACE_CITY.version,
      // L2 laut Zulassungsbescheinigung Feld 18 (4.753 mm) des Nutzerfahrzeugs
      variant: "L2",
      overrides: {
        "weight.gvw": { value: 2400, status: "GEMESSEN", tolerance: 0, verifiedAt: "2026-12-08T14:40:54Z", note: tr("Zulassungsbescheinigung Feld F.2") },
        "weight.empty": { value: 1692, status: "GEMESSEN", tolerance: 0, verifiedAt: "2026-12-08T14:40:54Z", note: tr("Zulassungsbescheinigung Feld G: 1.505–1.692 kg; konservativ der Höchstwert (kleinste Zuladung). Tatsächliches Fahrzeug wiegen!") },
      },
    },
    layers: defaultLayers(),
    materials: defaultMaterials(),
    settings: {
      minClearanceBody: 5,
      minClearanceMoving: 3,
      gridMm: 10,
      snapEnabled: true,
      rotationSnapDeg: 15,
      motionStep: 5,
      manufacturingTolerance: 0.5,
    },
    nodes: [],
    sketches: [],
    counters: { part: 0 },
  };
}

/** Vergibt fortlaufende, eindeutige Bauteilnummern (P-0001 …). Mutiert project.counters. */
export function nextPartNo(project: Project): string {
  project.counters.part += 1;
  return `P-${String(project.counters.part).padStart(4, "0")}`;
}

export function addPanel(project: Project, opts: { name?: string; size?: Vec3; position?: Vec3; materialId?: string; parentId?: string | null; thicknessAxis?: "x" | "y" | "z"; cut?: PanelCut; mount?: "body"; grain?: PartNode["grain"] } = {}): PartNode {
  const node: PartNode = {
    id: newId("p"),
    type: "part",
    name: opts.name ?? tr("Holzplatte"),
    parentId: opts.parentId ?? null,
    partNo: nextPartNo(project),
    category: "panel",
    transform: { position: opts.position ?? { x: 0, y: 500, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
    size: opts.size ?? { x: 600, y: 400, z: 15 },
    thicknessAxis: opts.thicknessAxis ?? "z",
    materialId: opts.materialId ?? "birch",
    grain: opts.grain ?? "length",
    edges: { front: false, back: false, left: false, right: false },
    visible: true,
    locked: false,
    ...(opts.cut ? { cut: opts.cut } : {}),
    ...(opts.mount ? { mount: opts.mount } : {}),
  };
  project.nodes.push(node);
  return node;
}

export function addSolid(project: Project, opts: { name?: string; size?: Vec3; position?: Vec3; materialId?: string; productId?: string } = {}): PartNode {
  const { productId, ...rest } = opts;
  const n = addPanel(project, { ...rest, name: opts.name ?? tr("Quader"), size: opts.size ?? { x: 300, y: 300, z: 300 }, materialId: opts.materialId ?? "plastic" });
  n.category = "solid";
  if (productId) n.productId = productId;
  return n;
}

/** Bauteilnummern generierter Teile bleiben über Neuberechnungen stabil. */
function partNoResolver(project: Project): (stableId: string) => string {
  const existing = new Map(project.nodes.filter((n): n is PartNode => n.type === "part").map((n) => [n.id, n.partNo]));
  return (stableId) => existing.get(stableId) ?? nextPartNo(project);
}

export function addCabinet(project: Project, params: CabinetParams, opts: { name?: string; position?: Vec3; rotationZ?: number } = {}): GroupNode {
  const group: GroupNode = {
    id: newId("g"),
    type: "group",
    name: opts.name ?? (params.drawerCount > 0 ? tr("Schubladenschrank") : tr("Korpus")),
    parentId: null,
    generator: structuredClone(params),
    transform: { position: opts.position ?? { x: 0, y: 600, z: 0 }, rotation: { x: 0, y: 0, z: opts.rotationZ ?? 0 } },
    visible: true,
    locked: false,
  };
  project.nodes.push(group);
  regenerate(project, group.id);
  return group;
}

/** Adds a furniture kit group (core/furnitureKit.ts) and generates its parts. */
export function addFurniture(project: Project, params: FurnitureParams, opts: { name: string; position: Vec3; rotationZ?: number }): GroupNode {
  const group: GroupNode = {
    id: newId("g"),
    type: "group",
    name: opts.name,
    parentId: null,
    furniture: structuredClone(params),
    transform: { position: opts.position, rotation: { x: 0, y: 0, z: opts.rotationZ ?? 0 } },
    visible: true,
    locked: false,
  };
  project.nodes.push(group);
  regenerate(project, group.id);
  return group;
}

/** Regenerates the generated children of a parametric group (cabinet or furniture kit). Returns the issues. */
export function regenerate(project: Project, groupId: string, ctx: KitContext = {}): { level: "error" | "warning" | "info"; message: string }[] {
  const group = project.nodes.find((n) => n.id === groupId);
  if (!group || group.type !== "group" || (!group.generator && !group.furniture)) return [];
  const oldJointValues = new Map<string, number>();
  const generated = descendantIds(project.nodes, groupId);
  for (const n of project.nodes) if (generated.has(n.id) && n.type === "group" && n.joint) oldJointValues.set(n.id, n.joint.value);
  const resolver = partNoResolver(project);
  const result = group.furniture ? generateFurniture(group, group.furniture, resolver, { materials: project.materials, ...ctx }) : generateCabinet(group, group.generator!, resolver);
  // Gesetzte Befestiger bleiben erhalten: sie hängen an generierten Teilen mit stabiler ID.
  // Verschwindet ihr Teil (z. B. weniger Schubladen), wandern sie mit gleicher Lage an die Baugruppe.
  const index = indexNodes(project.nodes);
  const groupInv = worldMatrix(groupId, index).invert();
  const kept = project.nodes.filter((n): n is PartNode => generated.has(n.id) && n.type === "part" && !!n.fastenerId);
  const keptRel = new Map(kept.map((f) => [f.id, groupInv.clone().multiply(worldMatrix(f.id, index))]));
  project.nodes = project.nodes.filter((n) => !generated.has(n.id) || kept.includes(n as PartNode));
  for (const c of result.children) {
    if (c.type === "group" && c.joint) {
      const old = oldJointValues.get(c.id);
      if (old !== undefined) c.joint.value = Math.min(c.joint.max, Math.max(c.joint.min, old));
    }
    project.nodes.push(c);
  }
  const ids = new Set(project.nodes.map((n) => n.id));
  for (const f of kept) {
    if (f.parentId && ids.has(f.parentId)) continue;
    f.parentId = groupId;
    f.transform = matrixToTransform(keptRel.get(f.id)!);
  }
  return result.issues;
}

export function findNode(project: Project, id: string): SceneNode | undefined {
  return project.nodes.find((n) => n.id === id);
}

export function deleteNodes(project: Project, ids: string[]): void {
  const all = new Set<string>();
  for (const id of ids) {
    all.add(id);
    for (const d of descendantIds(project.nodes, id)) all.add(d);
  }
  project.nodes = project.nodes.filter((n) => !all.has(n.id));
}

/** Kopiert Teilbaum mit neuen IDs/Bauteilnummern, versetzt um offset (Elternsystem). */
export function duplicateNode(project: Project, id: string, offset: Vec3 = { x: 50, y: 50, z: 0 }): string | null {
  const root = findNode(project, id);
  if (!root) return null;
  const ids = [id, ...descendantIds(project.nodes, id)];
  const map = new Map<string, string>();
  for (const old of ids) map.set(old, newId(old.startsWith("g") ? "g" : "n"));
  // Generierte Kinder behalten das Schema groupId:role
  const rootNew = map.get(id)!;
  for (const old of ids) if (old !== id && old.startsWith(`${id}:`)) map.set(old, rootNew + old.slice(id.length));
  const copies: SceneNode[] = [];
  for (const old of ids) {
    const n = structuredClone(findNode(project, old)!);
    n.id = map.get(old)!;
    n.parentId = old === id ? root.parentId : map.get(n.parentId!) ?? null;
    if (n.type === "part") n.partNo = nextPartNo(project);
    if (old === id) {
      n.name = `${n.name} (Kopie)`;
      n.transform.position = { x: n.transform.position.x + offset.x, y: n.transform.position.y + offset.y, z: n.transform.position.z + offset.z };
    }
    copies.push(n);
  }
  project.nodes.push(...copies);
  return rootNew;
}

/** Fasst Knoten mit gleichem Elternknoten zu einer Baugruppe zusammen; Weltlagen bleiben erhalten. */
export function groupNodes(project: Project, ids: string[], name = tr("Baugruppe")): string | null {
  const nodes = ids.map((i) => findNode(project, i)).filter((n): n is SceneNode => !!n);
  if (nodes.length === 0) return null;
  const parentId = nodes[0]!.parentId;
  if (nodes.some((n) => n.parentId !== parentId)) throw new Error(tr("Nur Elemente derselben Ebene können gruppiert werden."));
  const g: GroupNode = { id: newId("g"), type: "group", name, parentId, transform: { position: { ...nodes[0]!.transform.position }, rotation: { x: 0, y: 0, z: 0 } }, visible: true, locked: false };
  const gInv = transformToMatrix(g.transform).invert();
  for (const n of nodes) {
    const local = gInv.clone().multiply(transformToMatrix(n.transform));
    n.transform = matrixToTransform(local);
    n.parentId = g.id;
  }
  project.nodes.push(g);
  return g.id;
}

/** Löst eine Baugruppe auf; Kinder behalten ihre Weltlage. Parametrische Baugruppen werden dabei zu freien Teilen. */
export function ungroup(project: Project, groupId: string): string[] {
  const g = findNode(project, groupId);
  if (!g || g.type !== "group") return [];
  const gm = nodeLocalMatrix(g);
  const kids = project.nodes.filter((n) => n.parentId === groupId);
  for (const k of kids) {
    k.transform = matrixToTransform(gm.clone().multiply(transformToMatrix(k.transform)));
    k.parentId = g.parentId;
  }
  project.nodes = project.nodes.filter((n) => n.id !== groupId);
  return kids.map((k) => k.id);
}

/**
 * Spiegelt Lage und Ausrichtung eines Teils bzw. einer parametrischen Baugruppe an der
 * Fahrzeugmittelebene (X = 0). Nur für Elemente auf Wurzelebene, die ausschließlich um Z gedreht sind.
 * Die Bauteilgeometrie selbst ist symmetrisch (Quader/Korpus), daher genügt die Lageänderung.
 * Liefert false, wenn das Element nicht spiegelbar ist.
 */
export function mirrorAcrossCenter(project: Project, id: string): boolean {
  const n = findNode(project, id);
  if (!n || n.parentId !== null) return false;
  if (Math.abs(n.transform.rotation.x) > 1e-9 || Math.abs(n.transform.rotation.y) > 1e-9) return false;
  let width: number;
  if (n.type === "part") width = n.size.x;
  else if (n.generator) width = n.generator.width;
  else if (n.furniture) width = generateFurniture(n, n.furniture).envelope.x;
  else return false;
  const th = (n.transform.rotation.z * Math.PI) / 180;
  const p = n.transform.position;
  n.transform.position = { x: -p.x - width * Math.cos(th), y: p.y + width * Math.sin(th), z: p.z };
  n.transform.rotation = { x: 0, y: 0, z: n.transform.rotation.z === 0 ? 0 : -n.transform.rotation.z };
  // Zuschnitt spiegeln, wenn die Plattenebene die X-Achse enthält
  if (n.type === "part" && n.cut && n.thicknessAxis !== "x") n.cut = mirrorCutU(n.cut, n.size.x);
  return true;
}

/**
 * Setzt den freien Zuschnitt einer Platte. Die Kontur wird auf ihr Hüllrechteck normiert; das Bauteil wird so
 * verschoben und in der Plattenebene neu bemessen, dass die Kontur im Raum dort bleibt, wo sie gezeichnet wurde.
 * cut = null oder volles Rechteck -> normale Platte.
 */
export function setPanelCut(n: PartNode, cut: PanelCut | null): void {
  if (!cut) {
    delete n.cut;
    return;
  }
  const norm = normalizeCut(cut);
  if (norm.du !== 0 || norm.dv !== 0) {
    const off = planeOffset(n.thicknessAxis, norm.du, norm.dv);
    const q = new Quaternion().setFromRotationMatrix(transformToMatrix(n.transform));
    const v = new Vector3(off.x, off.y, off.z).applyQuaternion(q);
    const r = (x: number) => Math.round(x * 1000) / 1000;
    n.transform.position = { x: r(n.transform.position.x + v.x), y: r(n.transform.position.y + v.y), z: r(n.transform.position.z + v.z) };
  }
  const [a, b] = planeAxes(n.thicknessAxis);
  n.size[a] = norm.w;
  n.size[b] = norm.h;
  if (isPlainRect(norm.cut, norm.w, norm.h)) delete n.cut;
  else n.cut = norm.cut;
}

/** Maß einer Platte ändern; ein vorhandener Zuschnitt wird in der Plattenebene proportional mitgeführt. */
export function resizePart(n: PartNode, axis: Axis, value: number): void {
  const old = n.size[axis];
  n.size[axis] = value;
  if (!n.cut || axis === n.thicknessAxis || old <= 0) return;
  const [a] = planeAxes(n.thicknessAxis);
  const k = value / old;
  n.cut = axis === a ? scaleCut(n.cut, k, 1) : scaleCut(n.cut, 1, k);
}

function mirrorCutU(cut: PanelCut, w: number): PanelCut {
  return {
    outline: [...cut.outline].reverse().map((p) => ({ ...p, u: w - p.u })),
    ...(cut.holes?.length ? { holes: cut.holes.map((h) => ({ ...h, u: w - h.u })) } : {}),
  };
}

export function setTransform(project: Project, id: string, t: Transform): void {
  const n = findNode(project, id);
  if (n) n.transform = structuredClone(t);
}

/**
 * Lage eines Befestigers, dessen Achse in Richtung normal (aus der Fläche heraus) zeigt und dessen
 * Achspunkt auf Oberflächenhöhe im Punkt at liegt. at/normal im System des Elternknotens.
 */
export function fastenerTransformAt(f: FastenerSpec, at: Vec3, normal: Vec3, spin = 0): Transform {
  const n = new Vector3(normal.x, normal.y, normal.z);
  if (n.lengthSq() < 1e-12) n.set(0, 0, 1);
  n.normalize();
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), n);
  if (spin) q.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), (spin * Math.PI) / 180));
  const size = fastenerSize(f);
  const c = new Vector3(size.x / 2, size.y / 2, fastenerEmbed(f)).applyQuaternion(q);
  const m = new Matrix4().compose(new Vector3(at.x - c.x, at.y - c.y, at.z - c.z), q, new Vector3(1, 1, 1));
  return matrixToTransform(m);
}

/** Achspunkt auf Oberflächenhöhe und Achsrichtung eines gesetzten Befestigers (im Elternsystem). */
export function fastenerAnchor(node: PartNode): { at: Vec3; normal: Vec3 } | null {
  const f = findFastener(node.fastenerId);
  if (!f) return null;
  const m = transformToMatrix(node.transform);
  const at = new Vector3(node.size.x / 2, node.size.y / 2, fastenerEmbed(f)).applyMatrix4(m);
  const normal = new Vector3(0, 0, 1).transformDirection(m);
  return { at: { x: at.x, y: at.y, z: at.z }, normal: { x: normal.x, y: normal.y, z: normal.z } };
}

/**
 * Setzt einen Befestiger. parentId = Bauteil/Baugruppe, auf dem er sitzt (bewegt sich mit), null = Karosserie.
 * at/normal in Fahrzeugkoordinaten (Welt); werden ins Elternsystem umgerechnet.
 */
export function addFastener(project: Project, fastenerId: string, opts: { parentId: string | null; at: Vec3; normal: Vec3 }): PartNode | null {
  const f = findFastener(fastenerId);
  if (!f) return null;
  let at = opts.at;
  let normal = opts.normal;
  if (opts.parentId) {
    const index = indexNodes(project.nodes);
    if (!index.has(opts.parentId)) return null;
    const inv = worldMatrix(opts.parentId, index).invert();
    const p = new Vector3(at.x, at.y, at.z).applyMatrix4(inv);
    const d = new Vector3(normal.x, normal.y, normal.z).transformDirection(inv);
    at = { x: p.x, y: p.y, z: p.z };
    normal = { x: d.x, y: d.y, z: d.z };
  }
  const node: PartNode = {
    id: newId("f"),
    type: "part",
    name: f.label,
    parentId: opts.parentId,
    partNo: nextPartNo(project),
    category: "hardware",
    transform: fastenerTransformAt(f, at, normal),
    size: fastenerSize(f),
    thicknessAxis: "z",
    materialId: f.finish === "alu" ? "alu" : "steel",
    grain: "none",
    edges: { front: false, back: false, left: false, right: false },
    visible: true,
    locked: false,
    fastenerId: f.id,
  };
  project.nodes.push(node);
  return node;
}

/** Tauscht den Befestigertyp; der Sitz auf der Fläche (Achspunkt, Richtung) bleibt gleich. */
export function changeFastener(project: Project, id: string, fastenerId: string): boolean {
  const n = findNode(project, id);
  const f = findFastener(fastenerId);
  if (!n || n.type !== "part" || !f) return false;
  const a = fastenerAnchor(n);
  if (!a) return false;
  n.fastenerId = f.id;
  n.name = f.label;
  n.size = fastenerSize(f);
  n.materialId = f.finish === "alu" ? "alu" : "steel";
  n.transform = fastenerTransformAt(f, a.at, a.normal);
  return true;
}

/**
 * Reihe: legt count − 1 Kopien des Befestigers im Abstand spacing entlang einer Richtung in der Fläche an
 * (dir "u" bzw. "v" = lokale X- bzw. Y-Achse des Befestigers). Liefert die neuen IDs.
 */
export function fastenerRow(project: Project, id: string, count: number, spacing: number, dir: "u" | "v"): string[] {
  const n = findNode(project, id);
  if (!n || n.type !== "part" || !n.fastenerId) return [];
  const m = transformToMatrix(n.transform);
  const axis = new Vector3(dir === "u" ? 1 : 0, dir === "v" ? 1 : 0, 0).transformDirection(m);
  const out: string[] = [];
  for (let i = 1; i < Math.max(1, Math.min(500, Math.round(count))); i++) {
    const c = structuredClone(n);
    c.id = newId("f");
    c.partNo = nextPartNo(project);
    const p = n.transform.position;
    c.transform.position = { x: p.x + axis.x * spacing * i, y: p.y + axis.y * spacing * i, z: p.z + axis.z * spacing * i };
    project.nodes.push(c);
    out.push(c.id);
  }
  return out;
}
