import { defaultLayers } from "../vehicle/geometry";
import { PROACE_CITY } from "../vehicle/resolve";
import { generateCabinet } from "./generators";
import { newId } from "./ids";
import { defaultMaterials } from "./materials";
import type { CabinetParams, GroupNode, PartNode, Project, SceneNode, Transform, Vec3 } from "./model";
import { descendantIds, matrixToTransform, nodeLocalMatrix, transformToMatrix } from "./transforms";

export const APP_VERSION = "0.1.0";
export const SCHEMA_VERSION = 1;

export function createProject(name = "Neues Projekt"): Project {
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
        "weight.gvw": { value: 2400, status: "GEMESSEN", tolerance: 0, verifiedAt: "2026-12-08T14:40:54Z", note: "Zulassungsbescheinigung Feld F.2" },
        "weight.empty": { value: 1692, status: "GEMESSEN", tolerance: 0, verifiedAt: "2026-12-08T14:40:54Z", note: "Zulassungsbescheinigung Feld G: 1.505–1.692 kg; konservativ der Höchstwert (kleinste Zuladung). Tatsächliches Fahrzeug wiegen!" },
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

export function addPanel(project: Project, opts: { name?: string; size?: Vec3; position?: Vec3; materialId?: string; parentId?: string | null; thicknessAxis?: "x" | "y" | "z" } = {}): PartNode {
  const node: PartNode = {
    id: newId("p"),
    type: "part",
    name: opts.name ?? "Holzplatte",
    parentId: opts.parentId ?? null,
    partNo: nextPartNo(project),
    category: "panel",
    transform: { position: opts.position ?? { x: 0, y: 500, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
    size: opts.size ?? { x: 600, y: 400, z: 15 },
    thicknessAxis: opts.thicknessAxis ?? "z",
    materialId: opts.materialId ?? "birch",
    grain: "length",
    edges: { front: false, back: false, left: false, right: false },
    visible: true,
    locked: false,
  };
  project.nodes.push(node);
  return node;
}

export function addSolid(project: Project, opts: { name?: string; size?: Vec3; position?: Vec3; materialId?: string; productId?: string } = {}): PartNode {
  const { productId, ...rest } = opts;
  const n = addPanel(project, { ...rest, name: opts.name ?? "Quader", size: opts.size ?? { x: 300, y: 300, z: 300 }, materialId: opts.materialId ?? "plastic" });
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
    name: opts.name ?? (params.drawerCount > 0 ? "Schubladenschrank" : "Korpus"),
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

/** Erzeugt die generierten Kinder einer parametrischen Baugruppe neu. Liefert Hinweise. */
export function regenerate(project: Project, groupId: string) {
  const group = project.nodes.find((n) => n.id === groupId);
  if (!group || group.type !== "group" || !group.generator) return [];
  const oldJointValues = new Map<string, number>();
  const generated = descendantIds(project.nodes, groupId);
  for (const n of project.nodes) if (generated.has(n.id) && n.type === "group" && n.joint) oldJointValues.set(n.id, n.joint.value);
  const resolver = partNoResolver(project);
  const result = generateCabinet(group, group.generator, resolver);
  project.nodes = project.nodes.filter((n) => !generated.has(n.id));
  for (const c of result.children) {
    if (c.type === "group" && c.joint) {
      const old = oldJointValues.get(c.id);
      if (old !== undefined) c.joint.value = Math.min(c.joint.max, Math.max(c.joint.min, old));
    }
    project.nodes.push(c);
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
export function groupNodes(project: Project, ids: string[], name = "Baugruppe"): string | null {
  const nodes = ids.map((i) => findNode(project, i)).filter((n): n is SceneNode => !!n);
  if (nodes.length === 0) return null;
  const parentId = nodes[0]!.parentId;
  if (nodes.some((n) => n.parentId !== parentId)) throw new Error("Nur Elemente derselben Ebene können gruppiert werden.");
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
  else return false;
  const th = (n.transform.rotation.z * Math.PI) / 180;
  const p = n.transform.position;
  n.transform.position = { x: -p.x - width * Math.cos(th), y: p.y + width * Math.sin(th), z: p.z };
  n.transform.rotation = { x: 0, y: 0, z: n.transform.rotation.z === 0 ? 0 : -n.transform.rotation.z };
  return true;
}

export function setTransform(project: Project, id: string, t: Transform): void {
  const n = findNode(project, id);
  if (n) n.transform = structuredClone(t);
}
