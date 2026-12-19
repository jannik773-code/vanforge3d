import { Vector3 } from "three";
import type { Material, PartNode, Project, SceneNode, Vec3 } from "./model";
import { findProduct } from "./products";
import { descendantIds, indexNodes, worldMatrix, type NodeIndex } from "./transforms";
import { numberLocale, tr } from "./i18n";

/**
 * Assembly of one piece of furniture: numbered parts, the order of assembly in stages, exploded offsets and an
 * isometric line drawing (used by the step player in the UI and by the PDF manual).
 *
 * The order follows how cabinets and frames are built in a workshop: base and frame first, then sides, dividers,
 * back, shelves and top; fittings before drawers; fronts, handles, cushions and appliances last. Each part's role is
 * read from its orientation and position inside the piece, with its name as a hint.
 */

export type PartRole = "base" | "frame" | "side" | "divider" | "back" | "shelf" | "top" | "fitting" | "drawer" | "front" | "handle" | "cushion" | "product";

const ROLE_ORDER: PartRole[] = ["base", "frame", "side", "divider", "back", "shelf", "top", "fitting", "drawer", "front", "handle", "cushion", "product"];

export interface AssemblyPart {
  id: string;
  /** Position number inside this piece (1, 2, 3 …), shown in balloons and the parts table. */
  pos: number;
  partNo: string;
  name: string;
  /** Sorted dimensions, largest first, mm. */
  dims: [number, number, number];
  material: string;
  role: PartRole;
  /** World box of the part (assembled). */
  min: Vec3;
  max: Vec3;
  /** Group the part moves with in the exploded view (drawer box), else its own id. */
  cluster: string;
}

export interface AssemblyStage {
  no: number;
  role: PartRole;
  title: string;
  text: string;
  partIds: string[];
}

export interface FurnitureAssembly {
  groupId: string;
  name: string;
  parts: AssemblyPart[];
  stages: AssemblyStage[];
  /** Bounding box of the assembled piece. */
  min: Vec3;
  max: Vec3;
}

const fmt = (v: number) => v.toLocaleString(numberLocale(), { maximumFractionDigits: 1, useGrouping: false });

function partsOf(project: Project, groupId: string): PartNode[] {
  const ids = descendantIds(project.nodes, groupId);
  return project.nodes.filter((n): n is PartNode => n.type === "part" && ids.has(n.id) && n.modeOnly !== "day" && !n.fastenerId && n.visible !== false);
}

function worldBox(n: PartNode, index: NodeIndex): { min: Vector3; max: Vector3 } {
  const m = worldMatrix(n.id, index);
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  const v = new Vector3();
  for (const cx of [0, 1]) for (const cy of [0, 1]) for (const cz of [0, 1]) {
    v.set(cx * n.size.x, cy * n.size.y, cz * n.size.z).applyMatrix4(m);
    min.min(v);
    max.max(v);
  }
  return { min, max };
}

/** Nearest ancestor (below the piece) that has a joint: a drawer, flap or pull-out moves as one cluster. */
function jointAncestor(n: SceneNode, index: NodeIndex, stop: string): string | null {
  let cur = n.parentId ? index.get(n.parentId) : undefined;
  while (cur && cur.id !== stop) {
    if (cur.type === "group" && cur.joint) return cur.id;
    cur = cur.parentId ? index.get(cur.parentId) : undefined;
  }
  return null;
}

function classify(n: PartNode, box: { min: Vector3; max: Vector3 }, piece: { min: Vector3; max: Vector3 }, inJoint: boolean, mats: Map<string, Material>): PartRole {
  const name = n.name.toLowerCase();
  if (findProduct(n.productId)) return "product";
  if (n.isHandle) return "handle";
  if (n.category === "hardware") return "fitting";
  const kind = mats.get(n.materialId)?.kind;
  if ((kind === "textile" || kind === "foam") && /polster|matratze|kissen|lehne|rolle/.test(name)) return "cushion";
  if (/front|blende|klappe|tür/.test(name)) return "front";
  if (inJoint) return "drawer";
  const size = box.max.clone().sub(box.min);
  const ext = piece.max.clone().sub(piece.min);
  if (/latte|lamelle|balken|träger|leiste|fuß|bein|stütz|rahmen|kufe/.test(name) || n.category === "solid") return "frame";
  const thin = size.z <= Math.min(size.x, size.y) ? "z" : size.x <= size.y ? "x" : "y";
  if (thin === "z") {
    const zc = (box.min.z + box.max.z) / 2 - piece.min.z;
    if (/boden|sockel/.test(name) && zc < ext.z * 0.5) return "base";
    if (zc < ext.z * 0.25) return "base";
    if (box.max.z > piece.max.z - Math.max(30, ext.z * 0.1)) return "top";
    return "shelf";
  }
  if (/rück|back/.test(name)) return "back";
  if (thin === "x") {
    const nearEdge = box.min.x < piece.min.x + Math.max(25, ext.x * 0.08) || box.max.x > piece.max.x - Math.max(25, ext.x * 0.08);
    return nearEdge ? "side" : "divider";
  }
  const nearEdge = box.min.y < piece.min.y + Math.max(25, ext.y * 0.08) || box.max.y > piece.max.y - Math.max(25, ext.y * 0.08);
  return nearEdge ? (/seite/.test(name) ? "side" : "back") : "divider";
}

const STAGE_TEXT: Record<PartRole, { title: string; text: string }> = {
  base: { title: tr("Boden und Sockel"), text: tr("Bodenplatte(n) mit der Innenseite nach oben auf eine ebene Fläche legen, Bauteilnummern lesbar. Bohrungen für die Seiten anzeichnen (Abstand 8 mm vom Rand, alle 15–20 cm)." ) },
  frame: { title: tr("Rahmen, Leisten und Füße"), text: tr("Leisten, Latten, Träger und Füße anzeichnen, vorbohren, verleimen und verschrauben. Rahmen auf Winkel prüfen (Diagonalen gleich lang).") },
  side: { title: tr("Seitenwände"), text: tr("Seitenwände an den Boden stellen, mit Zwingen halten, 2,5 mm vorbohren, Leim auf die Kante und verschrauben (Kopf versenken).") },
  divider: { title: tr("Mittel- und Zwischenwände"), text: tr("Zwischenwände nach Maß einsetzen (Abstandsklötze in Fachbreite), rechtwinklig ausrichten und verschrauben.") },
  back: { title: tr("Rückwand"), text: tr("Rückwand auflegen und erst dann festschrauben, wenn die Diagonalen des Korpus gleich lang sind – sie hält ihn im Winkel.") },
  shelf: { title: tr("Fachböden"), text: tr("Fachböden auf Höhe anzeichnen, mit Abstandsklötzen einsetzen und von außen verschrauben.") },
  top: { title: tr("Deckel und Auflagen"), text: tr("Deckel, Arbeitsplatte oder Liegefläche auflegen, Überstand prüfen, von unten bzw. durch die Seiten verschrauben.") },
  fitting: { title: tr("Beschläge"), text: tr("Auszugsschienen, Scharniere und Schienen parallel und auf gleicher Höhe montieren (Abstandsklotz, Wasserwaage). Erst die Korpusseite, dann die bewegliche Seite.") },
  drawer: { title: tr("Schubkästen und Auszüge"), text: tr("Schubkästen aus Zargen, Vorder-, Hinterstück und Boden bauen, im Winkel verleimen, Schienenteile anschrauben und einhängen. Leichtgängigkeit über den ganzen Weg prüfen.") },
  front: { title: tr("Fronten und Klappen"), text: tr("Fronten mit 2–3 mm Fuge ausrichten (Unterlegkeile), mit doppelseitigem Klebeband anheften, Schubkasten öffnen und von innen verschrauben.") },
  handle: { title: tr("Griffe und Verschlüsse"), text: tr("Griffbohrungen mit Bohrlehre anzeichnen, mit Holz-Opferplatte dahinter bohren, Griffe und Push-Locks montieren.") },
  cushion: { title: tr("Polster"), text: tr("Polster einlegen; bei beweglichen Teilen Klettband gegen Verrutschen.") },
  product: { title: tr("Geräte einsetzen"), text: tr("Geräte einsetzen und gegen Verrutschen sichern (Gurt, Halteleisten). Lüftungsabstände laut Hersteller einhalten.") },
};

/** Assembly of one top-level group (or any group). */
export function furnitureAssembly(project: Project, groupId: string): FurnitureAssembly | null {
  const index = indexNodes(project.nodes);
  const group = index.get(groupId);
  if (!group) return null;
  const parts = partsOf(project, groupId);
  if (!parts.length) return null;
  const mats = new Map(project.materials.map((m) => [m.id, m]));
  const boxes = new Map(parts.map((p) => [p.id, worldBox(p, index)]));
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const b of boxes.values()) {
    min.min(b.min);
    max.max(b.max);
  }
  const piece = { min, max };
  const raw = parts.map((p) => {
    const b = boxes.get(p.id)!;
    const joint = jointAncestor(p, index, groupId);
    const role = classify(p, b, piece, !!joint, mats);
    const product = findProduct(p.productId);
    const dims = [p.size.x, p.size.y, p.size.z].sort((a, c) => c - a) as [number, number, number];
    return {
      id: p.id,
      partNo: p.partNo,
      name: tr(p.name),
      dims,
      material: product ? `${tr(product.manufacturer)} ${tr(product.model)}` : tr(mats.get(p.materialId)?.name ?? p.materialId),
      role,
      min: { x: b.min.x, y: b.min.y, z: b.min.z },
      max: { x: b.max.x, y: b.max.y, z: b.max.z },
      cluster: role === "drawer" || role === "front" || role === "handle" ? joint ?? p.id : p.id,
    };
  });
  // Numbering: stage order, then bottom to top, rear to front, left to right
  raw.sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.min.z - b.min.z || a.min.y - b.min.y || a.min.x - b.min.x);
  const out: AssemblyPart[] = raw.map((r, i) => ({ ...r, pos: i + 1 }));
  const stages: AssemblyStage[] = [];
  for (const role of ROLE_ORDER) {
    const ps = out.filter((p) => p.role === role);
    if (!ps.length) continue;
    const posText = ps.length > 6 ? `${ps[0]!.pos}–${ps.at(-1)!.pos}` : ps.map((p) => p.pos).join(", ");
    stages.push({ no: stages.length + 1, role, title: STAGE_TEXT[role].title, text: `${tr("Pos. {0}", posText)}: ${STAGE_TEXT[role].text}`, partIds: ps.map((p) => p.id) });
  }
  return { groupId, name: tr(group.name), parts: out, stages, min: piece.min, max: piece.max };
}

/** All pieces of furniture of a project that have parts to build (top-level groups, rear to front). */
export function furnitureAssemblies(project: Project): FurnitureAssembly[] {
  const out: FurnitureAssembly[] = [];
  for (const n of project.nodes) {
    if (n.parentId !== null || n.type !== "group" || /fenster|decke/i.test(n.name)) continue;
    const a = furnitureAssembly(project, n.id);
    if (a && a.parts.some((p) => p.role !== "product" && p.role !== "cushion")) out.push(a);
  }
  return out.sort((a, b) => a.min.y - b.min.y);
}

/**
 * Exploded offset of every part (mm, world): each cluster moves away from the centre of the piece, and every stage
 * lifts its parts a little more, so later stages float above earlier ones. `factor` 0 = assembled, 1 = exploded.
 */
export function explodedOffsets(a: FurnitureAssembly, factor: number): Map<string, Vec3> {
  const c = { x: (a.min.x + a.max.x) / 2, y: (a.min.y + a.max.y) / 2, z: (a.min.z + a.max.z) / 2 };
  const size = Math.max(a.max.x - a.min.x, a.max.y - a.min.y, a.max.z - a.min.z);
  const clusterCenter = new Map<string, Vec3>();
  for (const id of new Set(a.parts.map((p) => p.cluster))) {
    const ps = a.parts.filter((p) => p.cluster === id);
    const lo = { x: Math.min(...ps.map((p) => p.min.x)), y: Math.min(...ps.map((p) => p.min.y)), z: Math.min(...ps.map((p) => p.min.z)) };
    const hi = { x: Math.max(...ps.map((p) => p.max.x)), y: Math.max(...ps.map((p) => p.max.y)), z: Math.max(...ps.map((p) => p.max.z)) };
    clusterCenter.set(id, { x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2, z: (lo.z + hi.z) / 2 });
  }
  const stageOf = new Map(a.stages.flatMap((s) => s.partIds.map((id) => [id, s.no] as const)));
  const out = new Map<string, Vec3>();
  for (const p of a.parts) {
    const cc = clusterCenter.get(p.cluster)!;
    const lift = ((stageOf.get(p.id) ?? 1) - 1) * size * 0.06;
    out.set(p.id, { x: (cc.x - c.x) * 0.45 * factor, y: (cc.y - c.y) * 0.45 * factor, z: ((cc.z - c.z) * 0.6 + lift) * factor });
  }
  return out;
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Isometric drawing                                                                                            */
/* ------------------------------------------------------------------------------------------------------------ */

export type DrawState = "done" | "new" | "ghost";

export interface IsoFace {
  partId: string;
  /** Screen points (mm of the model, y down). */
  pts: [number, number][];
  /** Fill colour as #rrggbb. */
  fill: string;
  state: DrawState;
}

export interface IsoBalloon {
  text: string;
  /** Anchor on the part and balloon centre, screen coordinates. */
  ax: number;
  ay: number;
  x: number;
  y: number;
}

export interface IsoDrawing {
  faces: IsoFace[];
  balloons: IsoBalloon[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** View from the rear left, above (the rear doors are where furniture is usually built in from). */
const VIEW = (() => {
  const f = new Vector3(0.75, 0.9, -0.62).normalize();
  const right = new Vector3().crossVectors(f, new Vector3(0, 0, 1)).normalize();
  const up = new Vector3().crossVectors(right, f).normalize();
  return { f, right, up };
})();

const LIGHT = new Vector3(-0.3, -0.5, 1).normalize();

function shade(hex: string, k: number, mix: [number, number, number] | null, mixK = 0): string {
  const n = Number.parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  let rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  if (mix) rgb = rgb.map((c, i) => c * (1 - mixK) + mix[i]! * mixK);
  return `#${rgb.map((c) => Math.max(0, Math.min(255, Math.round(c * k))).toString(16).padStart(2, "0")).join("")}`;
}

const FACES: [number, number, number, number][] = [
  [0, 1, 3, 2], // x = 0
  [4, 6, 7, 5], // x = 1
  [0, 4, 5, 1], // y = 0
  [2, 3, 7, 6], // y = 1
  [0, 2, 6, 4], // z = 0
  [1, 5, 7, 3], // z = 1
];

/**
 * Isometric drawing of parts as shaded boxes (painter's algorithm per face). `states` decides which parts are drawn
 * and how: done = material colour, new = highlighted, ghost = pale outline of what comes later. Parts not in
 * `states` are left out. `balloons` adds position numbers for the listed parts.
 */
export function isoDrawing(project: Project, states: ReadonlyMap<string, DrawState>, offsets: ReadonlyMap<string, Vec3> = new Map(), balloons: ReadonlyMap<string, string> = new Map()): IsoDrawing {
  const index = indexNodes(project.nodes);
  const mats = new Map(project.materials.map((m) => [m.id, m]));
  const faces: (IsoFace & { depth: number })[] = [];
  const anchors: { id: string; text: string; x: number; y: number }[] = [];
  const proj = (v: Vector3): [number, number] => [v.dot(VIEW.right), -v.dot(VIEW.up)];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const corner = new Vector3();
  for (const [id, state] of states) {
    const n = index.get(id);
    if (!n || n.type !== "part") continue;
    const m = worldMatrix(id, index);
    const off = offsets.get(id) ?? { x: 0, y: 0, z: 0 };
    const pts: Vector3[] = [];
    for (const cx of [0, 1]) for (const cy of [0, 1]) for (const cz of [0, 1]) {
      corner.set(cx * n.size.x, cy * n.size.y, cz * n.size.z).applyMatrix4(m);
      pts.push(new Vector3(corner.x + off.x, corner.y + off.y, corner.z + off.z));
    }
    const product = findProduct(n.productId);
    const base = product?.color ?? mats.get(n.materialId)?.color ?? "#cccccc";
    const centre = pts.reduce((s, p) => s.add(p), new Vector3()).multiplyScalar(1 / 8);
    for (const f of FACES) {
      const a = pts[f[0]]!;
      const b = pts[f[1]]!;
      const c = pts[f[3]]!;
      const normal = new Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
      // Corner order is consistent only for right-handed transforms; orient the normal away from the centre
      const fc = f.reduce((s, i) => s.add(pts[i]!), new Vector3()).multiplyScalar(0.25);
      if (normal.dot(fc.clone().sub(centre)) < 0) normal.negate();
      if (normal.dot(VIEW.f) >= -1e-6) continue; // back face
      const light = 0.62 + 0.38 * Math.max(0, normal.dot(LIGHT));
      const fill = state === "ghost" ? shade("#e8ebef", 0.9 + 0.1 * light, null) : state === "new" ? shade(base, light, [245, 150, 40], 0.45) : shade(base, light, null);
      const sp = f.map((i) => proj(pts[i]!));
      for (const [x, y] of sp) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
      faces.push({ partId: id, pts: sp, fill, state, depth: fc.dot(VIEW.f) });
    }
    const label = balloons.get(id);
    if (label) {
      const top = new Vector3(centre.x, centre.y, Math.max(...pts.map((p) => p.z)));
      const [x, y] = proj(top.lerp(centre, 0.3));
      anchors.push({ id, text: label, x, y });
    }
  }
  faces.sort((a, b) => b.depth - a.depth);
  // Balloons: pushed outwards from the drawing centre, then spread so they do not overlap
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const size = Math.max(maxX - minX, maxY - minY, 1);
  const r = size * 0.03;
  const placed: IsoBalloon[] = [];
  for (const a of anchors) {
    let dx = a.x - cx;
    let dy = a.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    let dist = size * 0.12;
    let bx = a.x + dx * dist;
    let by = a.y + dy * dist;
    for (let k = 0; k < 12 && placed.some((p) => Math.hypot(p.x - bx, p.y - by) < r * 2.3); k++) {
      dist += r * 1.6;
      bx = a.x + dx * dist;
      by = a.y + dy * dist;
    }
    placed.push({ text: a.text, ax: a.x, ay: a.y, x: bx, y: by });
    minX = Math.min(minX, bx - r);
    maxX = Math.max(maxX, bx + r);
    minY = Math.min(minY, by - r);
    maxY = Math.max(maxY, by + r);
  }
  if (!Number.isFinite(minX)) return { faces: [], balloons: [], minX: 0, minY: 0, maxX: 1, maxY: 1 };
  return { faces: faces.map(({ depth: _d, ...f }) => f), balloons: placed, minX, minY, maxX, maxY };
}

/** Drawing of one stage: earlier stages assembled, this stage highlighted (optionally flying in), later ones ghosted. */
export function stageDrawing(project: Project, a: FurnitureAssembly, stageNo: number, opts: { fly?: number; ghost?: boolean; balloons?: boolean } = {}): IsoDrawing {
  const states = new Map<string, DrawState>();
  const offsets = new Map<string, Vec3>();
  const fly = opts.fly ?? 0;
  const lift = Math.max(a.max.z - a.min.z, 200) * 0.6 * fly;
  for (const s of a.stages) {
    for (const id of s.partIds) {
      if (s.no < stageNo) states.set(id, "done");
      else if (s.no === stageNo) {
        states.set(id, "new");
        if (fly > 0) offsets.set(id, { x: 0, y: 0, z: lift });
      } else if (opts.ghost) states.set(id, "ghost");
    }
  }
  const stage = a.stages.find((s) => s.no === stageNo);
  const labels = new Map<string, string>();
  if (opts.balloons !== false && stage) for (const p of a.parts) if (stage.partIds.includes(p.id) && stage.partIds.length <= 24) labels.set(p.id, String(p.pos));
  return isoDrawing(project, states, offsets, labels);
}

/** Exploded drawing of the whole piece with position balloons. */
export function explodedDrawing(project: Project, a: FurnitureAssembly, factor = 1): IsoDrawing {
  const states = new Map<string, DrawState>(a.parts.map((p) => [p.id, "done"]));
  const labels = new Map<string, string>();
  // One balloon per cluster of identical parts would be nicer; for long slat rows label the first and last only
  const byStage = new Map(a.stages.map((s) => [s.no, s.partIds]));
  for (const ids of byStage.values()) {
    const list = ids.length > 8 ? [ids[0]!, ids.at(-1)!] : ids;
    for (const id of list) labels.set(id, String(a.parts.find((p) => p.id === id)!.pos));
  }
  return isoDrawing(project, states, explodedOffsets(a, factor), labels);
}

/** Parts table rows of a piece: identical parts (same name stem, dimensions, material) are merged. */
export function partsTable(a: FurnitureAssembly): { pos: string; partNos: string; name: string; dims: string; material: string; count: number }[] {
  const rows: { pos: number[]; partNos: string[]; name: string; dims: string; material: string }[] = [];
  for (const p of a.parts) {
    const name = p.name.replace(/\s*\d+$/, "");
    const dims = `${fmt(p.dims[0])} × ${fmt(p.dims[1])} × ${fmt(p.dims[2])}`;
    const row = rows.find((r) => r.name === name && r.dims === dims && r.material === p.material);
    if (row) {
      row.pos.push(p.pos);
      row.partNos.push(p.partNo);
    } else rows.push({ pos: [p.pos], partNos: [p.partNo], name, dims, material: p.material });
  }
  const span = (v: number[]) => (v.length > 2 && v.at(-1)! - v[0]! === v.length - 1 ? `${v[0]}–${v.at(-1)}` : v.join(", "));
  return rows.map((r) => ({ pos: span(r.pos), partNos: r.partNos.length > 3 ? `${r.partNos[0]} … ${r.partNos.at(-1)}` : r.partNos.join(", "), name: r.name, dims: r.dims, material: r.material, count: r.pos.length }));
}
