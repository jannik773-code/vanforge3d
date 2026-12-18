import { Vector3 } from "three";
import type { VehicleGeometry } from "../vehicle/geometry";
import type { ResolvedMeasurement } from "../vehicle/types";
import type { PartNode, Project } from "./model";
import { applyMode, isActiveInMode } from "./modes";
import { findProduct } from "./products";
import { indexNodes, worldMatrix } from "./transforms";
import { computeWeight } from "./weight";
import { numberLocale, tr } from "./i18n";

/**
 * Wohnmobil-Zulassungs-Check (Fahrzeugklasse M1, Aufbau „Wohnmobil“ – in Deutschland Einzelabnahme nach § 21 StVZO).
 * Pflichtausstattung laut Anhang I Teil A Nr. 5.1 VO (EU) 2018/858 bzw. FZMO 740 (TÜV):
 * Sitze und Tisch, Schlafgelegenheit (darf aus Sitzen umgebaut werden), Kochgelegenheit, Stauraum –
 * alles fest im Wohnteil angebracht (der Tisch darf leicht abnehmbar sein).
 * Zuladung: PM ≥ 10 · (n + L) kg zusätzlich zu 75 kg je Sitzplatz; Vorderachse ≥ 30 % der Gesamtmasse.
 * Die Prüfung ist eine Vorabprüfung – entscheidend ist die Prüforganisation (TÜV, DEKRA, GTÜ …).
 */

export type CheckStatus = "ok" | "fail" | "check";

export interface RegCheck {
  id: string;
  title: string;
  required: boolean;
  status: CheckStatus;
  detail: string;
  /** Kann/muss vom Nutzer bestätigt werden */
  manual?: boolean;
}

const fmt = (v: number, d = 0) => v.toLocaleString(numberLocale(), { maximumFractionDigits: d });

interface WBox {
  node: PartNode;
  min: Vector3;
  max: Vector3;
}

function boxes(project: Project, mode: "day" | "night"): WBox[] {
  const p = structuredClone(project);
  applyMode(p, mode, true);
  const index = indexNodes(p.nodes);
  const out: WBox[] = [];
  const v = new Vector3();
  for (const n of p.nodes) {
    if (n.type !== "part" || !n.visible || !isActiveInMode(n, index, mode)) continue;
    const m = worldMatrix(n.id, index);
    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const cx of [0, 1]) for (const cy of [0, 1]) for (const cz of [0, 1]) {
      v.set(cx * n.size.x, cy * n.size.y, cz * n.size.z).applyMatrix4(m);
      min.min(v);
      max.max(v);
    }
    out.push({ node: n, min, max });
  }
  return out;
}

const isCushion = (n: PartNode) => /cushion|upholstery/.test(n.materialId) || /matratze|polster/i.test(n.name);

/** Liegefläche im Nachtmodus: zusammenhängende Polster auf ähnlicher Höhe (±60 mm) – größte Fläche. */
export function bedSurface(project: Project): { length: number; width: number; topZ: number } | null {
  const cushions = boxes(project, "night").filter((b) => isCushion(b.node) && b.max.x - b.min.x > 250 && b.max.y - b.min.y > 250 && b.max.z - b.min.z < 250);
  if (!cushions.length) return null;
  let best: { length: number; width: number; topZ: number; area: number } | null = null;
  for (const ref of cushions) {
    const same = cushions.filter((c) => Math.abs(c.max.z - ref.max.z) <= 60);
    const minX = Math.min(...same.map((c) => c.min.x));
    const maxX = Math.max(...same.map((c) => c.max.x));
    const minY = Math.min(...same.map((c) => c.min.y));
    const maxY = Math.max(...same.map((c) => c.max.y));
    const area = same.reduce((s, c) => s + (c.max.x - c.min.x) * (c.max.y - c.min.y), 0);
    const a = maxX - minX;
    const b = maxY - minY;
    if (!best || area > best.area) best = { length: Math.max(a, b), width: Math.min(a, b), topZ: ref.max.z, area };
  }
  return best && { length: best.length, width: best.width, topZ: best.topZ };
}

export function seatingGroup(project: Project): { seatZ: number; tableZ: number; distance: number; tableName: string } | null {
  const day = boxes(project, "day");
  const seats = day.filter((b) => isCushion(b.node) && b.max.z >= 380 && b.max.z <= 620 && b.max.x - b.min.x >= 350 && b.max.y - b.min.y >= 300);
  const tables = day.filter((b) => /tisch/i.test(b.node.name) && b.node.category === "panel" && b.max.z >= 600 && b.max.z <= 900 && b.max.x - b.min.x >= 300 && b.max.y - b.min.y >= 300);
  let best: { seatZ: number; tableZ: number; distance: number; tableName: string } | null = null;
  for (const s of seats)
    for (const t of tables) {
      const dx = Math.max(0, t.min.x - s.max.x, s.min.x - t.max.x);
      const dy = Math.max(0, t.min.y - s.max.y, s.min.y - t.max.y);
      const d = Math.hypot(dx, dy);
      if (!best || d < best.distance) best = { seatZ: s.max.z, tableZ: t.max.z, distance: d, tableName: t.node.name };
    }
  return best;
}

export const MANUAL_CHECKS = {
  fixed: tr("Alle Möbel, Kochfeld und Tisch sind fest mit der Karosserie verbunden (verschraubt, Zurrpunkte/Nutensteine) – Ladungssicherung nach DIN 75410-1/-3 empfohlen"),
  electrics: tr("Elektroinstallation fachgerecht (Sicherungen, Querschnitte, 230-V-Teil nach VDE 0100-721) – Nachweis/Rechnung bereithalten"),
  seatsBelts: tr("Sitzplätze laut Fahrzeugschein bleiben unverändert (keine zusätzlichen Sitzplätze ohne Gurt-/Sitzgutachten)"),
  weighed: tr("Fahrzeug nach dem Ausbau gewogen (Achslasten einzeln) und Werte im Reiter Gewicht eingetragen"),
} as const;

export function computeRegistration(project: Project, ms: Map<string, ResolvedMeasurement>, geom: VehicleGeometry | null): RegCheck[] {
  const manual = project.planning?.registration ?? {};
  const checks: RegCheck[] = [];

  const sg = seatingGroup(project);
  checks.push({
    id: "seating",
    title: tr("Sitzgruppe mit Tisch"),
    required: true,
    status: sg && sg.distance <= 700 ? "ok" : sg ? "check" : "fail",
    detail: sg
      ? tr("Sitzpolster Oberkante {0} mm, „{1}“ Oberkante {2} mm, Abstand {3} mm{4}. Der Tisch darf abnehmbar sein, muss aber im Fahrzeug eine feste Halterung haben.", fmt(sg.seatZ), sg.tableName, fmt(sg.tableZ), fmt(sg.distance), sg.distance > 700 ? tr(" – Tisch ist vom Sitz aus kaum erreichbar") : "")
      : tr("Im Tagmodus wurde kein Sitzpolster (Oberkante 38–62 cm) mit einem Tisch (Bauteilname „Tisch“, Oberkante 60–90 cm) gefunden."),
  });

  const bed = bedSurface(project);
  checks.push({
    id: "bed",
    title: tr("Schlafgelegenheit"),
    required: true,
    status: bed && bed.length >= 1800 && bed.width >= 600 ? "ok" : bed ? "check" : "fail",
    detail: bed
      ? tr("Liegefläche im Nachtmodus ca. {0} × {1} mm (Oberkante {2} mm). Darf aus Sitzen umgebaut werden. Empfehlung der Prüfer: mind. 1.800 × 600 mm je Person.", fmt(bed.length), fmt(bed.width), fmt(bed.topZ))
      : tr("Keine Liegefläche aus Polstern/Matratze im Nachtmodus gefunden."),
  });

  const cook =
    project.nodes.find((n) => n.type === "part" && findProduct(n.productId)?.kind === "cooking") ??
    project.nodes.find((n) => n.type === "part" && n.category !== "hardware" && /kochfeld|kocher|induktion/i.test(n.name) && !/auszug|front|zarge|boden/i.test(n.name));
  checks.push({
    id: "cooking",
    title: tr("Kochgelegenheit"),
    required: true,
    status: cook ? "ok" : "fail",
    detail: cook ? tr("„{0}“ – muss fest eingebaut sein (auch auf einem Auszug). Ein loser Gaskocher zählt nicht.", tr(cook.name)) : tr("Kein Kochfeld/Kocher im Ausbau."),
  });

  const storage = project.nodes.filter((n) => n.type === "group" && (n.generator || n.furniture || (n.joint && n.joint.type === "prismatic" && /auszug|schublade/i.test(`${n.joint.label ?? ""} ${n.name}`))));
  checks.push({
    id: "storage",
    title: tr("Stauraum"),
    required: true,
    status: storage.length > 0 ? "ok" : "fail",
    detail: storage.length > 0 ? tr("{0} Schubladen/Auszüge bzw. Schränke.", storage.length) : tr("Keine Schränke oder Schubladen gefunden."),
  });

  checks.push({ id: "fixed", title: tr("Feste Verbindung mit dem Fahrzeug"), required: true, status: manual.fixed ? "ok" : "check", detail: MANUAL_CHECKS.fixed, manual: true });

  const w = computeWeight(project, ms, geom);
  if (w.gvwKg != null && w.emptyKg != null) {
    const pm = w.gvwKg - w.emptyKg - w.buildKg - w.layersKg - Math.max(0, w.seats - 1) * 75;
    checks.push({
      id: "payload",
      title: tr("Mindestzuladung 10 · (n + L)"),
      required: true,
      status: pm >= w.minPayloadKg ? "ok" : "fail",
      detail: tr("Nach Ausbau und {0} Personen à 75 kg (Fahrer in G enthalten) bleiben {1} kg; nötig sind mindestens {2} kg (n = {3}, L = {4} m).{5}", w.seats, fmt(pm), fmt(w.minPayloadKg), w.seats, fmt(w.minPayloadKg / 10 - w.seats, 2), w.emptyKg ? tr(" Grundlage Leermasse G ") + fmt(w.emptyKg) + tr(" kg – Fahrzeug wiegen!") : ""),
    });
  } else checks.push({ id: "payload", title: tr("Mindestzuladung 10 · (n + L)"), required: true, status: "check", detail: tr("F.2 und G fehlen (Reiter Fahrzeug → Gewicht).") });

  if (w.frontSharePct != null) {
    checks.push({
      id: "frontaxle",
      title: tr("Vorderachslast ≥ 30 %"),
      required: true,
      status: w.frontSharePct >= 30 ? "ok" : "fail",
      detail: tr("Vorderachse trägt ca. {0} % (mit Beladung){1}.", fmt(w.frontSharePct, 1), w.emptyFrontEstimated ? tr(" – Achslastverteilung des leeren Fahrzeugs GESCHÄTZT") : ""),
    });
    const over = [w.front, w.rear].some((a) => a.pct != null && a.pct > 100);
    checks.push({
      id: "axles",
      title: tr("Achslasten eingehalten"),
      required: true,
      status: over ? "fail" : "ok",
      detail: tr("Vorne {0} / {1} kg, hinten {2} / {3} kg (mit Beladung){4}.", fmt(w.front.kg), fmt(w.front.maxKg ?? 0), fmt(w.rear.kg), fmt(w.rear.maxKg ?? 0), w.emptyFrontEstimated ? tr(" – Achslastverteilung des leeren Fahrzeugs GESCHÄTZT, nach dem Wiegen eintragen") : ""),
    });
  }

  checks.push({ id: "seatsBelts", title: tr("Sitzplätze unverändert"), required: true, status: manual.seatsBelts ? "ok" : "check", detail: MANUAL_CHECKS.seatsBelts, manual: true });
  checks.push({ id: "electrics", title: tr("Elektrik"), required: false, status: manual.electrics ? "ok" : "check", detail: MANUAL_CHECKS.electrics, manual: true });
  checks.push({ id: "weighed", title: tr("Gewogen"), required: false, status: manual.weighed ? "ok" : "check", detail: MANUAL_CHECKS.weighed, manual: true });

  const has = (kind: string) => project.nodes.some((n) => n.type === "part" && findProduct(n.productId)?.kind === kind);
  checks.push({ id: "window", title: tr("Fenster im Wohnteil"), required: false, status: has("window") ? "ok" : "check", detail: has("window") ? tr("Fenster vorhanden.") : tr("Kein Fenster – manche Prüfer verlangen Tageslicht und Lüftung im Wohnteil.") });
  checks.push({ id: "vent", title: tr("Lüftung"), required: false, status: has("vent") || has("window") ? "ok" : "check", detail: has("vent") ? tr("Dachhaube vorhanden.") : tr("Dachhaube oder Zwangslüftung empfohlen, besonders beim Kochen.") });
  checks.push({ id: "water", title: tr("Wasser/Spüle"), required: false, status: has("sink") || has("water") ? "ok" : "check", detail: has("sink") ? tr("Spüle vorhanden.") : tr("Keine Spüle – nicht vorgeschrieben, aber üblich.") });
  return checks;
}
