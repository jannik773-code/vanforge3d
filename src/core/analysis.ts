import { findProduct } from "./products";
import { Matrix4 } from "three";
import { cutBoxes } from "./panelCut";
import type { VehicleGeometry, VehicleSolid } from "../vehicle/geometry";
import { isUnconfirmed, STATUS_LABEL } from "../vehicle/types";
import { aabbOfObb, aabbOverlap, obbFromBox, satObb, type AABB, type OBB } from "./collision";
import type { GroupNode, PartNode, Project, SceneNode } from "./model";
import { isActiveInMode, projectMode } from "./modes";
import { descendantIds, indexNodes, topLevelAncestor, worldMatrix, type NodeIndex } from "./transforms";
import { numberLocale, tr } from "./i18n";

export type IssueKind = "overlap" | "clearance" | "opening" | "uncertain" | "motion" | "service";

export interface CollisionIssue {
  key: string;
  kind: IssueKind;
  severity: "error" | "warning";
  nodeId: string;
  otherNodeId?: string;
  otherSolidId?: string;
  depth?: number;
  gap?: number;
  jointId?: string;
  jointValue?: number;
  message: string;
}

export interface MotionResult {
  jointId: string;
  jointName: string;
  /** Largest joint value from min that is reachable without an overlap */
  freeUntil: number;
  max: number;
  blocked: boolean;
  firstHit?: { value: number; partId: string; partName: string; otherLabel: string; depth: number; doorLeaf?: "rear" | "slide" };
  samples: number;
}

interface PartBox {
  node: PartNode;
  topId: string;
  /** nearest ancestor with a joint (rigid body), otherwise topId */
  bodyId: string;
  obb: OBB;
  aabb: AABB;
}

interface ObstacleBox {
  label: string;
  obb: OBB;
  aabb: AABB;
  solid?: VehicleSolid;
  node?: PartNode;
  topId?: string;
}

const fmt = (v: number) => v.toLocaleString(numberLocale(), { maximumFractionDigits: 1, minimumFractionDigits: 1 });

export function partLabel(node: PartNode, index: NodeIndex): string {
  const top = index.get(topLevelAncestor(node.id, index));
  return top && top.id !== node.id ? `${tr(node.name)} (${tr(top.name)})` : tr(node.name);
}

function rigidBodyId(id: string, index: NodeIndex): string {
  let cur = index.get(id);
  while (cur) {
    if (cur.type === "group" && cur.joint) return cur.id;
    if (!cur.parentId) return cur.id;
    cur = index.get(cur.parentId);
  }
  return id;
}

function partBoxes(project: Project, index: NodeIndex, overrides?: ReadonlyMap<string, number>, filter?: (p: PartNode) => boolean): PartBox[] {
  const out: PartBox[] = [];
  const mode = projectMode(project);
  for (const n of project.nodes) {
    if (n.type !== "part") continue;
    // Screws/rivets sit in the part or the sheet metal on purpose: no collision check
    if (n.fastenerId) continue;
    // Cushions etc. that only exist in the other living mode take no part
    if (!isActiveInMode(n, index, mode)) continue;
    if (filter && !filter(n)) continue;
    const m: Matrix4 = worldMatrix(n.id, index, overrides);
    const topId = topLevelAncestor(n.id, index);
    const bodyId = rigidBodyId(n.id, index);
    if (n.category === "panel" && n.cut) {
      // Shaped panel: contour as a few boxes (notches and cut-outs stay free)
      for (const b of cutBoxes(n)) {
        const obb = obbFromBox(m.clone().multiply(new Matrix4().makeTranslation(b.min.x, b.min.y, b.min.z)), b.size);
        out.push({ node: n, topId, bodyId, obb, aabb: aabbOfObb(obb) });
      }
      continue;
    }
    const obb = obbFromBox(m, n.size);
    out.push({ node: n, topId, bodyId, obb, aabb: aabbOfObb(obb) });
  }
  return out;
}

function solidBoxes(geom: VehicleGeometry): ObstacleBox[] {
  return geom.solids
    .filter((s) => s.collides)
    .map((s) => {
      const obb = obbFromBox(s.matrix, s.size);
      return { label: s.label, obb, aabb: aabbOfObb(obb), solid: s };
    });
}

/** Static check of all parts against the vehicle and against parts of other assemblies. */
export function analyzeStatic(project: Project, geom: VehicleGeometry): CollisionIssue[] {
  const index = indexNodes(project.nodes);
  const parts = partBoxes(project, index);
  const solids = solidBoxes(geom);
  const issues: CollisionIssue[] = [];
  const margin = project.settings.minClearanceBody;

  // Merge clearance/uncertainty hints per assembly and vehicle part (the smallest gap counts)
  const soft = new Map<string, CollisionIssue>();
  const addSoft = (key: string, issue: CollisionIssue) => {
    const cur = soft.get(key);
    if (!cur || (issue.gap ?? Infinity) < (cur.gap ?? Infinity)) soft.set(key, issue);
  };
  for (const p of parts) {
    const label = partLabel(p.node, index);
    const top = index.get(p.topId);
    const groupLabel = top && top.id !== p.node.id ? tr(top.name) : label;
    const isMoving = p.bodyId !== p.topId && index.get(p.bodyId)?.type === "group";
    const isWindow = p.node.type === "part" && findProduct(p.node.productId)?.kind === "window";
    // Solar modules stand on brackets on the outside of the roof on purpose
    const isRoofModule = p.node.type === "part" && findProduct(p.node.productId)?.kind === "solar";
    for (const s of solids) {
      const sol = s.solid!;
      // Door leaves only matter along motion paths (a closed door stops a pull-out at the back)
      if (sol.doorLeaf) continue;
      const tol = isUnconfirmed(sol.status) ? sol.tolerance : 0;
      const m = sol.kind === "opening" ? 0 : margin;
      if (!aabbOverlap(p.aabb, s.aabb, m + tol)) continue;
      const r = satObb(p.obb, s.obb);
      const unc = isUnconfirmed(sol.status) ? tr(" Fahrzeuggeometrie {0} (±{1} mm).", STATUS_LABEL[sol.status], fmt(sol.tolerance)) : "";
      if (sol.kind === "service") {
        // Wiring looms, vents and connectors: may be lined around, but access and airflow must stay free
        if (r.intersects) addSoft(`${p.topId}|${sol.id}`, { key: `${p.topId}|${sol.id}`, kind: "service", severity: "warning", nodeId: p.node.id, otherSolidId: sol.id, depth: r.depth, message: tr("„{0}“ verdeckt {1} (Lage geschätzt). Zugang, Kabel und Entlüftung freihalten und am Fahrzeug prüfen.", groupLabel, tr(sol.label)) });
        continue;
      }
      if (sol.kind === "opening") {
        // Extended moving parts (e.g. a rear pull-out with the door open) may reach into openings;
        // windows sit in the door itself and move with it when it opens
        if (r.intersects && !isMoving && !isWindow) issues.push({ key: `${p.node.id}|${sol.id}`, kind: "opening", severity: "error", nodeId: p.node.id, otherSolidId: sol.id, depth: r.depth, message: tr("„{0}“ ragt um {1} mm in die {2}.{3}", label, fmt(r.depth), tr(sol.label), unc) });
        continue;
      }
      // Wall lining etc. rests on the sheet metal on purpose: touching is intended, only real penetration counts
      const onBody = (p.node.mount === "body" || isRoofModule) && sol.kind !== "layer";
      if (onBody && (!r.intersects || r.depth <= 2)) continue;
      if (r.intersects) {
        issues.push({ key: `${p.node.id}|${sol.id}`, kind: "overlap", severity: "error", nodeId: p.node.id, otherSolidId: sol.id, depth: r.depth, message: tr("„{0}“ überschneidet sich um {1} mm mit {2}.{3}", label, fmt(r.depth), tr(sol.label), unc) });
      } else if (sol.support) {
        // Standing on the floor is intended: no minimum clearance
        continue;
      } else if (r.gap < margin - 1e-6) {
        addSoft(`${p.topId}|${sol.id}`, { key: `${p.topId}|${sol.id}`, kind: "clearance", severity: "warning", nodeId: p.node.id, otherSolidId: sol.id, gap: r.gap, message: tr("„{0}“: Abstand zu {1} {2} mm < Mindestabstand {3} mm (engste Stelle: {4}).{5}", groupLabel, tr(sol.label), fmt(r.gap), fmt(margin), tr(p.node.name), unc) });
      } else if (tol > 0 && r.gap < margin + tol) {
        addSoft(`${p.topId}|${sol.id}`, { key: `${p.topId}|${sol.id}`, kind: "uncertain", severity: "warning", nodeId: p.node.id, otherSolidId: sol.id, gap: r.gap, message: tr("„{0}“: möglicher Konflikt mit {1} – Abstand {2} mm liegt innerhalb der Unsicherheit.{3} Bitte am Fahrzeug messen.", groupLabel, tr(sol.label), fmt(r.gap), unc) });
      }
    }
  }

  issues.push(...soft.values());
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i]!;
      const b = parts[j]!;
      // Parts of the same rigid body touch by design -> no check.
      if (a.topId === b.topId && a.bodyId === b.bodyId) continue;
      const sameAssembly = a.topId === b.topId; // z. B. Schublade gegen Korpus oder gegen andere Schublade
      if (!aabbOverlap(a.aabb, b.aabb, sameAssembly ? 0 : margin)) continue;
      const r = satObb(a.obb, b.obb);
      const la = partLabel(a.node, index);
      const lb = partLabel(b.node, index);
      if (r.intersects) {
        issues.push({ key: `${a.node.id}|${b.node.id}`, kind: "overlap", severity: "error", nodeId: a.node.id, otherNodeId: b.node.id, depth: r.depth, message: tr("„{0}“ überschneidet sich um {1} mm mit „{2}“.", la, fmt(r.depth), lb) });
      } else if (!sameAssembly && r.gap < margin - 1e-6 && r.gap > 1e-3 && a.node.mount !== "body" && b.node.mount !== "body") {
        issues.push({ key: `${a.node.id}|${b.node.id}`, kind: "clearance", severity: "warning", nodeId: a.node.id, otherNodeId: b.node.id, gap: r.gap, message: tr("„{0}“ und „{1}“: Abstand {2} mm < Mindestabstand {3} mm.", la, lb, fmt(r.gap), fmt(margin)) });
      }
    }
  }
  // Shaped panels consist of several check boxes: report only the deepest overlap per pair
  const seen = new Map<string, number>();
  const out: CollisionIssue[] = [];
  for (const iss of issues) {
    const prev = seen.get(iss.key);
    if (prev === undefined) {
      seen.set(iss.key, out.length);
      out.push(iss);
    } else {
      const cur = out[prev]!;
      if ((iss.kind === "overlap" && cur.kind !== "overlap") || (iss.depth ?? 0) > (cur.depth ?? 0) || (iss.gap ?? Infinity) < (cur.gap ?? Infinity)) out[prev] = iss;
    }
  }
  return out;
}

/** Checks the motion path of a joint in steps (including intermediate positions) from the lower limit. */
export function analyzeMotion(project: Project, geom: VehicleGeometry, jointId: string): MotionResult | null {
  const index = indexNodes(project.nodes);
  const jn = index.get(jointId);
  if (!jn || jn.type !== "group" || !jn.joint) return null;
  const j = jn.joint;
  const moving = descendantIds(project.nodes, jointId);
  const solids = solidBoxes(geom).filter((s) => s.solid!.kind !== "opening" && s.solid!.kind !== "service");
  // Day ↔ night conversion: cushions are moved by hand, mode-dependent parts do not count for the conversion path
  // Lids and flaps: loose cushions lying on them are lifted off before opening, they do not block the swing
  const liftedOff = (p: PartNode) => j.type === "revolute" && p.category === "solid" && !p.productId && (/cushion|upholstery/.test(p.materialId) || /matratze|polster/i.test(p.name));
  // Mode-dependent parts (the part or one of its groups exists in one mode only) are moved by hand during the conversion
  const modeOnly = (n: SceneNode | undefined): boolean => !!n && (!!n.modeOnly || modeOnly(n.parentId ? index.get(n.parentId) : undefined));
  const byHand = (p: PartNode) => !!j.modes && modeOnly(p);
  const stat = partBoxes(project, index, undefined, (p) => !moving.has(p.id) && !byHand(p) && !liftedOff(p)).map<ObstacleBox>((p) => ({ label: partLabel(p.node, index), obb: p.obb, aabb: p.aabb, node: p.node, topId: p.topId }));
  const obstacles = [...solids, ...stat];
  const step = Math.max(0.5, project.settings.motionStep);
  const range = j.max - j.min;
  const n = Math.max(1, Math.ceil(range / step));
  let freeUntil = j.min;
  let firstHit: MotionResult["firstHit"];
  for (let i = 0; i <= n; i++) {
    const v = i === n ? j.max : j.min + i * step;
    const ov = new Map([[jointId, v]]);
    const movingBoxes = partBoxes(project, index, ov, (p) => moving.has(p.id) && !byHand(p));
    let hit: MotionResult["firstHit"];
    for (const m of movingBoxes) {
      for (const o of obstacles) {
        if (!aabbOverlap(m.aabb, o.aabb)) continue;
        const r = satObb(m.obb, o.obb);
        if (r.intersects && (!hit || r.depth > hit.depth)) {
          hit = { value: v, partId: m.node.id, partName: partLabel(m.node, index), otherLabel: o.label, depth: r.depth, ...(o.solid?.doorLeaf ? { doorLeaf: o.solid.doorLeaf } : {}) };
        }
      }
    }
    if (hit) {
      firstHit = hit;
      break;
    }
    freeUntil = v;
  }
  return { jointId, jointName: jn.name, freeUntil, max: j.max, blocked: !!firstHit, samples: n + 1, ...(firstHit ? { firstHit } : {}) };
}

export function motionIssues(project: Project, geom: VehicleGeometry): { results: MotionResult[]; issues: CollisionIssue[] } {
  const results: MotionResult[] = [];
  const issues: CollisionIssue[] = [];
  const index = indexNodes(project.nodes);
  for (const n of project.nodes) {
    if (n.type !== "group" || !n.joint) continue;
    const r = analyzeMotion(project, geom, n.id);
    if (!r) continue;
    results.push(r);
    if (r.firstHit) {
      const unit = (n as GroupNode).joint!.type === "prismatic" ? "mm" : "°";
      const top = index.get(topLevelAncestor(n.id, index));
      if (r.firstHit.doorLeaf) {
        // Blocked only by a closed door: usable once the door is open, so a hint rather than an error
        const door = r.firstHit.doorLeaf === "rear" ? tr("bei geöffneten Hecktüren") : tr("bei geöffneter Schiebetür");
        issues.push({
          key: `motion|${n.id}`,
          kind: "motion",
          severity: "warning",
          nodeId: r.firstHit.partId,
          jointId: n.id,
          jointValue: r.firstHit.value,
          depth: r.firstHit.depth,
          message: tr("„{0}“{1} geht nur {2} ganz auf: bei {3} {4} stößt „{5}“ an {6}.", tr(n.name), top && top.id !== n.id ? ` (${tr(top.name)})` : "", door, fmt(r.firstHit.value), unit, tr(r.firstHit.partName), r.firstHit.otherLabel),
        });
        continue;
      }
      issues.push({
        key: `motion|${n.id}`,
        kind: "motion",
        severity: "error",
        nodeId: r.firstHit.partId,
        jointId: n.id,
        jointValue: r.firstHit.value,
        depth: r.firstHit.depth,
        message: tr("Bewegung „{0}“{1} blockiert: bei {2} {3} stößt „{4}“ an {5} (Eindringtiefe {6} mm). Frei bis {7} {8} von {9} {10}.", tr(n.name), top && top.id !== n.id ? ` (${tr(top.name)})` : "", fmt(r.firstHit.value), unit, tr(r.firstHit.partName), r.firstHit.otherLabel, fmt(r.firstHit.depth), fmt(r.freeUntil), unit, fmt(r.max), unit),
      });
    }
  }
  return { results, issues };
}
