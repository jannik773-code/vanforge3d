import type { LivingMode, ModeAnimation, ModeAnimStep, PartNode, Project, SceneNode, Transform } from "./model";
import { isActiveInMode, rememberCurrentMode } from "./modes";
import { aabbOfObb, obbFromBox, type AABB } from "./collision";
import { indexNodes, worldMatrix, type NodeIndex } from "./transforms";

/**
 * Umbau-Animation Tag ↔ Nacht, automatisch aus dem Unterschied der beiden Aufbauten erzeugt.
 *
 * Drei Phasen je Richtung:
 *  1. „out“: Teile, die es nur im Ausgangsmodus gibt, heben sich etwas an und blenden aus (obere zuerst).
 *  2. „move“/„joint“: Teile mit eigener Lage je Modus und Gelenke mit Moduswerten fahren an ihren Platz.
 *     Reihenfolge in Wellen: Ein Teil startet erst, wenn sein Zielplatz von anderen bewegten Teilen geräumt ist,
 *     und Stapel werden von oben abgebaut bzw. von unten aufgebaut. Würde der direkte Weg ein festes Teil
 *     schneiden, wird das Teil angehoben, darüber hinweg bewegt und wieder abgesenkt („lift“).
 *  3. „in“: Teile, die es nur im Zielmodus gibt, senken sich von oben ein und blenden ein (untere zuerst).
 *
 * Gespeichert wird nur Reihenfolge/Zeit/Hub je Knoten; Start- und Endlage kommen beim Abspielen aus dem Projekt.
 */

const FADE_MS = 500;
const MOVE_MS = 800;
const LIFT_MOVE_MS = 1300;
const JOINT_MS = 900;
const LIFTS = [40, 80, 150, 250, 400, 600];
/** Höchste Unterkante beim Anheben (Fahrzeugsystem, unter der Decke) */
const MAX_LIFT_Z = 1000;

function stateFor(base: Project, mode: LivingMode): Project {
  const p = structuredClone(base);
  p.mode = mode;
  for (const n of p.nodes) {
    const t = n.modeTransforms?.[mode];
    if (t) n.transform = structuredClone(t);
    if (n.type === "group" && n.joint?.modes) n.joint.value = Math.min(n.joint.max, Math.max(n.joint.min, n.joint.modes[mode]));
  }
  return p;
}

function union(a: AABB | null, b: AABB): AABB {
  if (!a) return { min: { ...b.min }, max: { ...b.max } };
  return {
    min: { x: Math.min(a.min.x, b.min.x), y: Math.min(a.min.y, b.min.y), z: Math.min(a.min.z, b.min.z) },
    max: { x: Math.max(a.max.x, b.max.x), y: Math.max(a.max.y, b.max.y), z: Math.max(a.max.z, b.max.z) },
  };
}

/** Überlappung mit Toleranz (Berührung zählt nicht). */
function overlap(a: AABB, b: AABB, tol = 2): boolean {
  return a.min.x < b.max.x - tol && a.max.x > b.min.x + tol && a.min.y < b.max.y - tol && a.max.y > b.min.y + tol && a.min.z < b.max.z - tol && a.max.z > b.min.z + tol;
}

function overlapXY(a: AABB, b: AABB, tol = 2): boolean {
  return a.min.x < b.max.x - tol && a.max.x > b.min.x + tol && a.min.y < b.max.y - tol && a.max.y > b.min.y + tol;
}

/** a liegt auf b auf (Unterkante a ≈ Oberkante b, Grundrisse überlappen) */
function restsOn(a: AABB, b: AABB): boolean {
  return overlapXY(a, b) && a.min.z >= b.max.z - 3 && a.min.z <= b.max.z + 30;
}

function shift(a: AABB, dx: number, dy: number, dz: number): AABB {
  return { min: { x: a.min.x + dx, y: a.min.y + dy, z: a.min.z + dz }, max: { x: a.max.x + dx, y: a.max.y + dy, z: a.max.z + dz } };
}

function subtreeParts(nodes: readonly SceneNode[], rootId: string): PartNode[] {
  const kids = new Map<string, SceneNode[]>();
  for (const n of nodes) if (n.parentId) (kids.get(n.parentId) ?? kids.set(n.parentId, []).get(n.parentId)!).push(n);
  const out: PartNode[] = [];
  const stack = [rootId];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  while (stack.length) {
    const id = stack.pop()!;
    const n = byId.get(id);
    if (!n) continue;
    if (n.type === "part") out.push(n);
    for (const k of kids.get(id) ?? []) stack.push(k.id);
  }
  return out;
}

function boxOf(p: Project, index: NodeIndex, rootId: string, mode: LivingMode): AABB | null {
  let box: AABB | null = null;
  for (const part of subtreeParts(p.nodes, rootId)) {
    if (!isActiveInMode(part, index, mode)) continue;
    box = union(box, aabbOfObb(obbFromBox(worldMatrix(part.id, index), part.size)));
  }
  return box;
}

function sameTransform(a: Transform, b: Transform): boolean {
  const k = ["x", "y", "z"] as const;
  return k.every((c) => Math.abs(a.position[c] - b.position[c]) < 0.01 && Math.abs(a.rotation[c] - b.rotation[c]) < 0.01);
}

function hasAncestorIn(n: SceneNode, index: NodeIndex, ids: ReadonlySet<string>): boolean {
  let cur = n.parentId ? index.get(n.parentId) : undefined;
  while (cur) {
    if (ids.has(cur.id)) return true;
    cur = cur.parentId ? index.get(cur.parentId) : undefined;
  }
  return false;
}

interface Mover {
  id: string;
  kind: "move" | "joint";
  start: AABB;
  end: AABB;
  lift: number;
}

/** Plan für eine Richtung (from → to). */
export function planDirection(project: Project, from: LivingMode, to: LivingMode): ModeAnimStep[] {
  const base = structuredClone(project);
  rememberCurrentMode(base);
  const pa = stateFor(base, from);
  const pb = stateFor(base, to);
  const ia = indexNodes(pa.nodes);
  const ib = indexNodes(pb.nodes);

  // Phase 1/3: wegfallende und neu erscheinende Teile (jeweils oberster betroffener Knoten)
  const vanishing = (mode: LivingMode, other: LivingMode, p: Project, idx: NodeIndex) =>
    p.nodes.filter((n) => n.visible && n.modeOnly === mode && isActiveInMode(n, idx, mode) && (!n.parentId || isActiveInMode(idx.get(n.parentId)!, idx, other)));
  const outs = vanishing(from, to, pa, ia)
    .map((n) => ({ id: n.id, box: boxOf(pa, ia, n.id, from) }))
    .filter((o): o is { id: string; box: AABB } => !!o.box);
  const ins = vanishing(to, from, pb, ib)
    .map((n) => ({ id: n.id, box: boxOf(pb, ib, n.id, to) }))
    .filter((o): o is { id: string; box: AABB } => !!o.box);

  // Phase 2: bewegte Knoten (eigene Lage je Modus) und Gelenke mit Moduswerten
  const movers: Mover[] = [];
  for (const a of pa.nodes) {
    const b = ib.get(a.id);
    if (!b || !isActiveInMode(a, ia, from) || !isActiveInMode(b, ib, to)) continue;
    const moved = !!a.modeTransforms && !sameTransform(a.transform, b.transform);
    const jointMoved = a.type === "group" && b.type === "group" && !!a.joint?.modes && Math.abs(a.joint.value - b.joint!.value) > 1e-3;
    if (!moved && !jointMoved) continue;
    const s = boxOf(pa, ia, a.id, from);
    const e = boxOf(pb, ib, a.id, to);
    if (!s || !e) continue;
    movers.push({ id: a.id, kind: moved ? "move" : "joint", start: s, end: e, lift: 0 });
  }
  const moverIds = new Set(movers.map((m) => m.id));
  const vanishIds = new Set([...outs, ...ins].map((o) => o.id));

  // feste Hindernisse: Teile, die in beiden Modi da sind und sich nicht bewegen
  const obstacles: AABB[] = [];
  for (const n of pb.nodes) {
    if (n.type !== "part" || !isActiveInMode(n, ib, to) || !isActiveInMode(ia.get(n.id) ?? n, ia, from)) continue;
    if (moverIds.has(n.id) || vanishIds.has(n.id) || hasAncestorIn(n, ib, moverIds)) continue;
    obstacles.push(aabbOfObb(obbFromBox(worldMatrix(n.id, ib), n.size)));
  }

  // Hub für verschobene Teile, deren direkter Weg ein festes Teil schneiden würde
  const blocked = (m: Mover, lift: number): boolean => {
    const dx = m.end.min.x - m.start.min.x;
    const dy = m.end.min.y - m.start.min.y;
    const top = Math.max(m.start.min.z, m.end.min.z) + lift;
    const samples = 16;
    for (let i = 1; i < samples; i++) {
      const t = i / samples;
      let box: AABB;
      if (lift === 0) box = shift(m.start, dx * t, dy * t, (m.end.min.z - m.start.min.z) * t);
      else if (t < 1 / 3) box = shift(m.start, 0, 0, (top - m.start.min.z) * t * 3);
      else if (t < 2 / 3) box = shift(m.start, dx * (t - 1 / 3) * 3, dy * (t - 1 / 3) * 3, top - m.start.min.z);
      else box = shift(m.start, dx, dy, top - m.start.min.z + (m.end.min.z - top) * (t - 2 / 3) * 3);
      if (obstacles.some((o) => overlap(box, o) && !overlap(m.start, o) && !overlap(m.end, o))) return true;
    }
    return false;
  };
  for (const m of movers) {
    if (m.kind !== "move" || !blocked(m, 0)) continue;
    const ok = LIFTS.find((l) => Math.max(m.start.min.z, m.end.min.z) + l <= MAX_LIFT_Z && !blocked(m, l));
    m.lift = ok ?? 0;
  }

  // Abhängigkeiten: B vor A, wenn A dorthin will, wo B noch steht, oder Stapelreihenfolge
  const deps = new Map<string, Set<string>>(movers.map((m) => [m.id, new Set<string>()]));
  for (const a of movers)
    for (const b of movers) {
      if (a === b) continue;
      if (hasAncestorIn(ib.get(a.id)!, ib, new Set([b.id])) || hasAncestorIn(ib.get(b.id)!, ib, new Set([a.id]))) continue;
      const waitFor = overlap(a.end, b.start) || restsOn(a.end, b.end) || restsOn(b.start, a.start);
      if (waitFor) deps.get(a.id)!.add(b.id);
    }
  const wave = new Map<string, number>();
  for (let guard = 0; guard < movers.length + 2 && wave.size < movers.length; guard++) {
    for (const m of movers) {
      if (wave.has(m.id)) continue;
      const d = [...deps.get(m.id)!];
      if (d.every((x) => wave.has(x))) wave.set(m.id, d.length ? Math.max(...d.map((x) => wave.get(x)!)) + 1 : 0);
    }
  }
  // Zyklen: Rest in eine letzte Welle
  const maxWave = Math.max(-1, ...wave.values());
  for (const m of movers) if (!wave.has(m.id)) wave.set(m.id, maxWave + 1);

  const steps: ModeAnimStep[] = [];
  let t = 0;
  // Phase 1: obere Teile zuerst
  outs.sort((a, b) => b.box.max.z - a.box.max.z);
  const outGap = outs.length > 1 ? Math.min(120, 900 / (outs.length - 1)) : 0;
  outs.forEach((o, i) => steps.push({ nodeId: o.id, kind: "out", start: Math.round(i * outGap), duration: FADE_MS }));
  if (outs.length) t = Math.round((outs.length - 1) * outGap + FADE_MS - 150);

  // Phase 2: Wellen nacheinander
  const waves = Math.max(-1, ...wave.values()) + 1;
  for (let w = 0; w < waves; w++) {
    const inWave = movers.filter((m) => wave.get(m.id) === w);
    let end = t;
    for (const m of inWave) {
      const duration = m.kind === "joint" ? JOINT_MS : m.lift > 0 ? LIFT_MOVE_MS : MOVE_MS;
      steps.push({ nodeId: m.id, kind: m.kind, start: t, duration, ...(m.lift > 0 ? { lift: m.lift } : {}) });
      end = Math.max(end, t + duration);
    }
    t = end - 100;
  }
  if (waves > 0) t += 100;

  // Phase 3: untere Teile zuerst
  ins.sort((a, b) => a.box.min.z - b.box.min.z);
  const inGap = ins.length > 1 ? Math.min(120, 900 / (ins.length - 1)) : 0;
  ins.forEach((o, i) => steps.push({ nodeId: o.id, kind: "in", start: Math.round(t + i * inGap), duration: FADE_MS }));
  return steps;
}

/** Erzeugt die Umbau-Animation für beide Richtungen. */
export function generateModeAnimation(project: Project): ModeAnimation {
  return {
    dayToNight: planDirection(project, "day", "night"),
    nightToDay: planDirection(project, "night", "day"),
    generatedAt: new Date().toISOString(),
  };
}

export function stepsFor(anim: ModeAnimation, from: LivingMode): ModeAnimStep[] {
  return from === "day" ? anim.dayToNight : anim.nightToDay;
}

/** Passt die gespeicherte Animation noch zum Aufbau? (gleiche betroffene Knoten in beiden Richtungen) */
export function modeAnimationOutdated(project: Project): boolean {
  const a = project.modeAnimation;
  if (!a) return false;
  const fresh = generateModeAnimation(project);
  const key = (s: ModeAnimStep[]) => s.map((x) => `${x.nodeId}:${x.kind}`).sort().join("|");
  return key(a.dayToNight) !== key(fresh.dayToNight) || key(a.nightToDay) !== key(fresh.nightToDay);
}

export function animationLength(steps: readonly ModeAnimStep[]): number {
  return steps.reduce((m, s) => Math.max(m, s.start + s.duration), 0);
}

