import { Vector3 } from "three";
import { computeBom } from "./bom";
import type { Project, SceneNode } from "./model";
import { computePower } from "./power";
import { findProduct, productName } from "./products";
import { computeRegistration } from "./registration";
import { indexNodes, worldMatrix, descendantIds } from "./transforms";
import { computeWeight } from "./weight";
import type { CollisionIssue } from "./analysis";
import type { VehicleGeometry } from "../vehicle/geometry";
import { vehicleName } from "../vehicle/resolve";
import type { ResolvedMeasurement } from "../vehicle/types";

const r = (v: number) => Math.round(v);
const de = (v: number, d = 0) => v.toLocaleString("de-DE", { maximumFractionDigits: d });

interface Box {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

/** Achsparallele Hülle eines Knotens (Gruppe = alle sichtbaren Teile darunter) in Fahrzeugkoordinaten. */
export function worldBox(project: Project, id: string): Box | null {
  const index = indexNodes(project.nodes);
  const ids = [id, ...descendantIds(project.nodes, id)];
  const mode = project.mode ?? "day";
  let box: Box | null = null;
  for (const nid of ids) {
    const n = index.get(nid);
    if (!n || n.type !== "part" || !n.visible) continue;
    if (n.modeOnly && n.modeOnly !== mode) continue;
    const m = worldMatrix(nid, index);
    for (let i = 0; i < 8; i++) {
      const p = new Vector3(i & 1 ? n.size.x : 0, i & 2 ? n.size.y : 0, i & 4 ? n.size.z : 0).applyMatrix4(m);
      if (!box) box = { min: { x: p.x, y: p.y, z: p.z }, max: { x: p.x, y: p.y, z: p.z } };
      else {
        box.min = { x: Math.min(box.min.x, p.x), y: Math.min(box.min.y, p.y), z: Math.min(box.min.z, p.z) };
        box.max = { x: Math.max(box.max.x, p.x), y: Math.max(box.max.y, p.y), z: Math.max(box.max.z, p.z) };
      }
    }
  }
  return box;
}

function boxText(b: Box | null): string {
  if (!b) return "keine sichtbaren Teile";
  const s = (a: number, c: number) => `${r(a)}…${r(c)}`;
  return `${r(b.max.x - b.min.x)}×${r(b.max.y - b.min.y)}×${r(b.max.z - b.min.z)} mm (B×L×H); X ${s(b.min.x, b.max.x)}, Y ${s(b.min.y, b.max.y)}, Z ${s(b.min.z, b.max.z)}`;
}

function nodeLine(project: Project, n: SceneNode): string {
  const parts: string[] = [`„${n.name}“ [id ${n.id}]`];
  if (n.type === "part") {
    const p = findProduct(n.productId);
    if (p) parts.push(`Kaufteil ${productName(p)} (${p.spec}, ${de(p.weightKg, 1)} kg${p.priceEur ? `, ca. ${de(p.priceEur)} €` : ""})`);
    else parts.push(`Teil ${n.partNo}, Material ${project.materials.find((m) => m.id === n.materialId)?.name ?? n.materialId}`);
  } else {
    const count = descendantIds(project.nodes, n.id).size;
    parts.push(n.furniture ? `Möbelbaukasten ${n.furniture.type} (${count} Teile; Parameter ${Object.entries(n.furniture.values).map(([k, v]) => `${k}=${r(v)}`).join(", ")}; Material ${n.furniture.materialId})` : n.generator ? `Korpus/Baugruppe (${count} Teile)` : `Baugruppe (${count} Teile)`);
  }
  if (n.modeOnly) parts.push(`nur im ${n.modeOnly === "day" ? "Tag" : "Nacht"}-Modus`);
  if (!n.visible) parts.push("ausgeblendet");
  parts.push(boxText(worldBox(project, n.id)));
  return parts.join(" · ");
}

export interface AiContextInput {
  project: Project;
  measurements: Map<string, ResolvedMeasurement>;
  geometry: VehicleGeometry | null;
  issues: CollisionIssue[];
  selection: string[];
}

/** Text-Zusammenfassung des aktuellen Ausbaus für den KI-Chat (wird als Systemanweisung mitgeschickt). */
export function buildAiContext({ project, measurements, geometry, issues, selection }: AiContextInput): string {
  const L: string[] = [];
  const mode = project.mode ?? "day";
  L.push(`Projekt: „${project.meta.name}“ · Fahrzeug: ${vehicleName(project.vehicle)} · aktueller Wohnmodus: ${mode === "day" ? "Tag (Sitzen)" : "Nacht (Bett)"}`);
  L.push("Koordinaten in mm: X = Breite (0 = Fahrzeugmitte, + = rechts/Schiebetürseite), Y = Länge (0 = hintere Ladekante, + = nach vorne), Z = Höhe (0 = Laderaumboden-Blech).");
  if (geometry) {
    const u = geometry.usable;
    L.push(
      `Nutzbarer Innenraum nach Dämmung/Verkleidung: Länge ${r(u.cargoLength)} mm, Breite max. ${r(u.clearWidthMax)} mm, zwischen Radkästen ${r(u.clearWidthBetweenArches)} mm, lichte Höhe ${r(u.clearHeight)} mm in der Mitte und ${r(u.clearHeightEdge)} mm am Dachrand, fertiger Boden auf Z = ${r(u.finishedFloorZ)} mm (Unsicherheit ±${r(u.uncertainty)} mm).`,
    );
  }
  const unconfirmed = [...measurements.values()].filter((m) => m.usedInGeometry && (m.status === "GESCHAETZT" || m.status === "UNBEKANNT"));
  if (unconfirmed.length) L.push(`Noch geschätzte Fahrzeugmaße (nicht nachgemessen): ${unconfirmed.slice(0, 12).map((m) => `${m.label} ${m.value ?? "?"} ${m.unit}`).join("; ")}.`);
  if (project.layers.length) L.push(`Ausbauschichten: ${project.layers.map((l) => `${l.label} (${l.zone}, ${l.thickness} mm)`).join("; ")}.`);

  const top = project.nodes.filter((n) => n.parentId === null && !(n.type === "part" && n.fastenerId));
  L.push("", `Möbel und Teile auf oberster Ebene (${top.length}):`);
  for (const n of top.slice(0, 60)) {
    L.push(`- ${nodeLine(project, n)}`);
    // eine Ebene tiefer: Unterbaugruppen und Kaufteile (z. B. Küche, Auszüge, Powerstation im Heckmodul)
    const kids = project.nodes.filter((k) => k.parentId === n.id && (k.type === "group" || !!k.productId));
    for (const k of kids.slice(0, 20)) L.push(`  - ${nodeLine(project, k)}`);
    if (kids.length > 20) L.push(`  - … und ${kids.length - 20} weitere`);
  }
  if (top.length > 60) L.push(`- … und ${top.length - 60} weitere`);

  if (selection.length) {
    const index = indexNodes(project.nodes);
    L.push("", "Aktuell ausgewählt:");
    for (const id of selection.slice(0, 8)) {
      const n = index.get(id);
      if (n) L.push(`- ${nodeLine(project, n)}`);
    }
  }

  const bom = computeBom(project);
  const bought = project.nodes.filter((n) => n.type === "part" && n.modeOnly !== "day" && findProduct(n.productId)?.priceEur);
  const boughtSum = bought.reduce((s, n) => s + (findProduct((n as { productId?: string }).productId)!.priceEur ?? 0), 0);
  L.push("", `Stückliste: ${bom.rows.length} Positionen, Ausbaugewicht geschätzt ${de(bom.totalWeightKgEstimated, 1)} kg. Kaufteile mit Preis: ${de(boughtSum)} €.`);
  if (bom.fasteners.length) L.push(`Gesetzte Befestiger: ${bom.fasteners.map((f) => `${f.count}× ${f.spec.label} (${f.where.join(", ")})`).join("; ")}.`);
  if (bom.materialAreas.length) L.push(`Plattenbedarf: ${bom.materialAreas.map((m) => `${m.materialName} ${m.thickness} mm: ${de(m.areaM2, 2)} m²${m.sheets ? ` (${m.sheets} Platten)` : ""}`).join("; ")}.`);
  if (project.meta.notes.trim()) L.push(`Projektnotizen: ${project.meta.notes.trim().slice(0, 3000)}`);

  try {
    const w = computeWeight(project, measurements, geometry);
    const ax = (name: string, a: typeof w.front) => `${name} ${de(a.kg)} kg${a.maxKg ? ` von ${de(a.maxKg)} kg (${de(a.pct ?? 0)} %)` : ""}`;
    L.push(
      "",
      `Gewicht: Ausbau ${de(w.buildKg)} kg, Schichten ${de(w.layersKg)} kg, Beladung ${de(w.loadKg)} kg; Gesamt ${w.totalKg != null ? de(w.totalKg) : "?"} kg von zul. ${w.gvwKg ?? "?"} kg; Restzuladung ${w.remainingKg != null ? de(w.remainingKg) : "?"} kg (Wohnmobil-Mindestzuladung ${de(w.minPayloadKg)} kg bei ${w.seats} Sitzplätzen).`,
      `Achslasten: ${ax("vorne", w.front)}; ${ax("hinten", w.rear)}${w.emptyFrontEstimated ? " (Leergewichtsverteilung geschätzt, nicht gewogen)" : ""}.`,
    );
  } catch {
    /* Gewicht nicht berechenbar – weglassen */
  }
  try {
    const p = computePower(project);
    L.push(
      `Strom: Speicher ${de(p.settings.batteryWh)} Wh (${p.settings.kind === "fixed" ? `fest eingebaut, ${p.settings.batterySource}` : "Powerstation"}, nutzbar ${de(p.usableWh)} Wh), Wechselrichter ${de(p.settings.inverterW)} W, Solar ${de(p.settings.solarW)} W; Verbrauch ${de(p.dailyWh)} Wh/Tag, Ertrag ${de(p.gainWhPerDay)} Wh/Tag; Autarkie ${Number.isFinite(p.autonomyDays) ? `${de(p.autonomyDays, 1)} Tage` : "unbegrenzt"}. Verbraucher: ${p.settings.consumers.filter((c) => c.enabled).map((c) => `${c.label} ${c.watts} W/${c.voltage} V`).join(", ") || "keine"}.`,
    );
    const pi = p.issues.filter((i) => i.level !== "ok");
    if (pi.length) L.push(`Strom-Hinweise: ${pi.map((i) => i.text).join(" ")}`);
  } catch {
    /* weglassen */
  }
  try {
    const reg = computeRegistration(project, measurements, geometry);
    L.push(`Wohnmobil-Zulassung (Check): ${reg.map((c) => `${c.title}: ${c.status === "ok" ? "erfüllt" : c.status === "fail" ? "NICHT erfüllt" : "prüfen"}`).join("; ")}.`);
  } catch {
    /* weglassen */
  }
  const errs = issues.filter((i) => i.severity === "error");
  const warns = issues.filter((i) => i.severity === "warning");
  L.push(`Kollisionsprüfung: ${errs.length} Konflikte, ${warns.length} Warnungen.${errs.length ? ` Konflikte: ${errs.slice(0, 10).map((i) => i.message).join(" | ")}` : ""}`);
  return L.join("\n");
}

export const AI_SYSTEM_PROMPT = [
  "Du bist der Ausbau-Assistent in VanForge 3D, einem 3D-Planer für den Camper-Ausbau von Kastenwagen und Hochdachkombis. Das Fahrzeug steht in der Projektbeschreibung.",
  "Antworte auf Deutsch, knapp und praktisch. Nutze Millimeter für Maße. Rechne nach, wenn es um Maße, Gewicht oder Strom geht.",
  "Wenn Angaben im Ausbau als geschätzt markiert sind, weise darauf hin, dass nachgemessen werden sollte.",
  "Bei Sicherheit (Elektrik, Gas, Befestigung, Zulassung) nenne die relevanten Regeln und empfiehl im Zweifel eine Fachperson bzw. Prüfstelle.",
  "Du kannst den Ausbau nur über einen Änderungsvorschlag im vorgegebenen Format verändern (falls unten beschrieben); sonst beschreibe, was der Nutzer in VanForge einstellen soll.",
].join(" ");
