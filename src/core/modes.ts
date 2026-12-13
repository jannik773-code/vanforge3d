import type { LivingMode, Project, SceneNode } from "./model";
import type { NodeIndex } from "./transforms";

/** Aktueller Wohnmodus des Projekts (Standard: Tag). */
export function projectMode(project: Pick<Project, "mode">): LivingMode {
  return project.mode ?? "day";
}

/** Ist der Knoten (inkl. aller Vorfahren) im angegebenen Modus vorhanden? */
export function isActiveInMode(node: SceneNode, index: NodeIndex | ReadonlyMap<string, SceneNode>, mode: LivingMode): boolean {
  let cur: SceneNode | undefined = node;
  while (cur) {
    if (cur.modeOnly && cur.modeOnly !== mode) return false;
    cur = cur.parentId ? index.get(cur.parentId) : undefined;
  }
  return true;
}

/** Hat das Projekt einen Tag-/Nachtumbau (Gelenke mit Moduswerten, Lagen je Modus oder modusabhängige Teile)? */
export function hasLivingModes(project: Project): boolean {
  return project.nodes.some((n) => !!n.modeOnly || !!n.modeTransforms || (n.type === "group" && !!n.joint?.modes));
}

/** Nimmt die aktuelle Lage/Stellung aller umbaubaren Elemente als Stand des aktuellen Modus auf (Mutation). */
export function rememberCurrentMode(project: Project): void {
  const cur = projectMode(project);
  for (const n of project.nodes) {
    if (n.modeTransforms) n.modeTransforms[cur] = structuredClone(n.transform);
    if (n.type === "group" && n.joint?.modes) n.joint.modes[cur] = n.joint.value;
  }
}

/**
 * Wechselt den Modus (Mutation): merkt sich vorher den aktuellen Stand, übernimmt dann die Lagen des Zielmodus.
 * Gelenke werden nur gesetzt, wenn setJoints true ist (in der App fahren sie animiert).
 */
export function applyMode(project: Project, mode: LivingMode, setJoints = true): void {
  if (project.mode !== mode) rememberCurrentMode(project);
  project.mode = mode;
  for (const n of project.nodes) {
    const t = n.modeTransforms?.[mode];
    if (t) n.transform = structuredClone(t);
    if (setJoints && n.type === "group" && n.joint?.modes) n.joint.value = Math.min(n.joint.max, Math.max(n.joint.min, n.joint.modes[mode]));
  }
}

export function otherMode(mode: LivingMode): LivingMode {
  return mode === "day" ? "night" : "day";
}

function sameTransform(a: SceneNode["transform"], b: SceneNode["transform"]): boolean {
  const k = ["x", "y", "z"] as const;
  return k.every((c) => Math.abs(a.position[c] - b.position[c]) < 1e-6 && Math.abs(a.rotation[c] - b.rotation[c]) < 1e-6);
}

/**
 * „Tag und Nacht getrennt bearbeiten“ (Mutation von after): Eine Bearbeitung gilt nur für den aktuellen Modus.
 *  - verschoben/gedreht: Der andere Modus behält die alte Lage (Knoten bekommt eigene Lage je Modus).
 *  - neu eingefügt: gibt es nur im aktuellen Modus.
 *  - gelöscht: bleibt im anderen Modus erhalten (nur dort vorhanden), sofern es nicht ohnehin nur hier existierte.
 * Teile, die ein Generator verwaltet (role), sind ausgenommen.
 */
export function splitModeEdit(before: Project, after: Project): void {
  const mode = projectMode(after);
  if (projectMode(before) !== mode) return;
  const other = otherMode(mode);
  const prev = new Map(before.nodes.map((n) => [n.id, n]));
  const next = new Map(after.nodes.map((n) => [n.id, n]));
  for (const n of after.nodes) {
    const o = prev.get(n.id);
    if (!o) {
      // neu: oberster neuer Knoten bekommt den Modus, Kinder erben ihn
      if (n.role || n.modeOnly || (n.parentId && !prev.has(n.parentId))) continue;
      n.modeOnly = mode;
      continue;
    }
    if (n.role || n.modeOnly || sameTransform(o.transform, n.transform)) continue;
    const mt = n.modeTransforms ?? {};
    if (!mt[other]) mt[other] = structuredClone(o.modeTransforms?.[other] ?? o.transform);
    mt[mode] = structuredClone(n.transform);
    n.modeTransforms = mt;
  }
  // gelöscht: im anderen Modus behalten
  const removed = before.nodes.filter((n) => !next.has(n.id));
  const removedIds = new Set(removed.map((n) => n.id));
  for (const top of removed) {
    if (top.parentId && removedIds.has(top.parentId)) continue;
    if (top.role || top.modeOnly === mode) continue;
    if (top.parentId && !next.has(top.parentId)) continue;
    const keep = [top, ...removed.filter((n) => n !== top && descends(n, top.id, prev))].map((n) => structuredClone(n));
    keep[0]!.modeOnly = other;
    if (keep[0]!.modeTransforms) {
      keep[0]!.transform = structuredClone(keep[0]!.modeTransforms[other] ?? keep[0]!.transform);
      delete keep[0]!.modeTransforms;
    }
    after.nodes.push(...keep);
  }
}

function descends(n: SceneNode, ancestorId: string, index: ReadonlyMap<string, SceneNode>): boolean {
  let cur = n.parentId ? index.get(n.parentId) : undefined;
  while (cur) {
    if (cur.id === ancestorId) return true;
    cur = cur.parentId ? index.get(cur.parentId) : undefined;
  }
  return false;
}
