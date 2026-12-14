import type { PartNode, Project, SceneNode } from "./model";
import { computePower } from "./power";
import { findProduct } from "./products";
import { FINISH_LABEL, findFastener } from "./fasteners";
import { descendantIds, indexNodes, worldMatrix } from "./transforms";
import { Vector3 } from "three";
import { battenCuts, type BattenCut } from "./floorBuild";
import { buildVehicleGeometry } from "../vehicle/geometry";
import { getDefinition, resolveMeasurements } from "../vehicle/resolve";

/**
 * Bauanleitung: Reihenfolge von der Vorbereitung über Dämmung und Verkleidung bis zu den Möbeln,
 * mit Teilen und GESCHÄTZTEM Kleinteilebedarf je Schritt.
 */

export interface StepPart {
  partNos: string[];
  name: string;
  count: number;
  dims: string;
  material: string;
}

export interface BuildStep {
  no: number;
  title: string;
  phase: "Vorbereitung" | "Karosserie" | "Elektrik" | "Dämmung" | "Verkleidung" | "Möbel" | "Abschluss";
  text: string[];
  parts: StepPart[];
  hardware: { label: string; qty: string }[];
  /** Knoten-IDs, die in diesem Schritt eingebaut werden (für die Hervorhebung) */
  nodeIds: string[];
}

const fmt = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 1, useGrouping: false });

function dimsOf(n: PartNode): string {
  const s = [n.size.x, n.size.y, n.size.z].sort((a, b) => b - a);
  return `${fmt(s[0]!)} × ${fmt(s[1]!)} × ${fmt(s[2]!)}`;
}

function groupParts(parts: PartNode[], project: Project): StepPart[] {
  const mats = new Map(project.materials.map((m) => [m.id, m.name]));
  const map = new Map<string, StepPart>();
  for (const p of parts) {
    const pr = findProduct(p.productId);
    const name = p.name.replace(/\s*\d+$/, "");
    const key = `${name}|${dimsOf(p)}|${p.materialId}`;
    const cur = map.get(key);
    if (cur) {
      cur.count += 1;
      cur.partNos.push(p.partNo);
    } else map.set(key, { partNos: [p.partNo], name, count: 1, dims: dimsOf(p), material: pr ? `${pr.manufacturer} ${pr.model}` : mats.get(p.materialId) ?? p.materialId });
  }
  return [...map.values()];
}

/** Im Plan gesetzte Befestiger als Kleinteile-Zeilen (exakte Anzahl) */
function placedFasteners(parts: PartNode[]): { label: string; qty: string }[] {
  const map = new Map<string, { label: string; n: number }>();
  for (const p of parts) {
    const f = findFastener(p.fastenerId);
    if (!f) continue;
    const cur = map.get(f.id) ?? { label: `${f.label} (${f.norm}, ${FINISH_LABEL[f.finish]})${f.drill ? ` – Bohrung Ø ${fmt(f.drill)} mm` : ""}`, n: 0 };
    cur.n += 1;
    map.set(f.id, cur);
  }
  return [...map.values()].map((v) => ({ label: v.label, qty: `${v.n} Stück (im Plan gesetzt)` }));
}

/** Grobe Kleinteile-Schätzung für eine Baugruppe aus Platten, Auszügen und Griffen. */
export function estimateHardware(parts: PartNode[], isFloorStanding: boolean): { label: string; qty: string }[] {
  const panels = parts.filter((p) => p.category === "panel");
  const thick = panels.filter((p) => p.size[p.thicknessAxis] >= 12);
  const slides = parts.filter((p) => /vollauszug|auszugsschiene|schiene/i.test(p.name) && p.category === "hardware").length;
  const handles = parts.filter((p) => p.isHandle).length;
  const out: { label: string; qty: string }[] = [];
  if (thick.length) {
    const screws = Math.ceil((thick.length * 6) / 10) * 10;
    out.push({ label: "Spanplattenschrauben 4 × 35 (Korpus, 15 mm)", qty: `ca. ${screws} Stück` });
    out.push({ label: "Holzleim D3", qty: "nach Bedarf" });
  }
  const thin = panels.length - thick.length;
  if (thin > 0) out.push({ label: "Schrauben 3,5 × 16 (Böden, Rückwände)", qty: `ca. ${Math.ceil((thin * 8) / 10) * 10} Stück` });
  if (slides) {
    out.push({ label: "Schrauben 4 × 16 für Auszugsschienen", qty: `${slides * 6} Stück` });
  }
  if (handles) out.push({ label: "Griffschrauben M4 (Länge = Frontstärke + 10 mm)", qty: `${handles * 2} Stück` });
  if (isFloorStanding && panels.length) {
    out.push({ label: "Stahlwinkel 40 × 40 + Schrauben 5 × 30 (Möbel ↔ Boden/Wand)", qty: "4–6 Stück" });
    out.push({ label: "Befestigung in der Karosserie: Einnietmuttern M6 bzw. Zurrpunkte nutzen", qty: "4 Stück" });
  }
  return out;
}

function partsUnder(project: Project, id: string): PartNode[] {
  const ids = descendantIds(project.nodes, id);
  ids.add(id);
  return project.nodes.filter((n): n is PartNode => n.type === "part" && ids.has(n.id) && n.modeOnly !== "day");
}

function minY(project: Project, id: string): number {
  const index = indexNodes(project.nodes);
  let m = Infinity;
  const v = new Vector3();
  for (const p of partsUnder(project, id)) {
    v.set(0, 0, 0).applyMatrix4(worldMatrix(p.id, index));
    m = Math.min(m, v.y);
  }
  return m;
}

export function buildInstructions(project: Project): BuildStep[] {
  const steps: Omit<BuildStep, "no">[] = [];
  const layers = project.layers.filter((l) => l.enabled);
  const mats = new Map(project.materials.map((m) => [m.id, m]));
  const topGroups = project.nodes.filter((n): n is SceneNode => n.parentId === null && !(n.type === "part" && n.fastenerId));
  const productsOf = (kind: string) => project.nodes.filter((n): n is PartNode => n.type === "part" && findProduct(n.productId)?.kind === kind);

  steps.push({
    title: "Laderaum vorbereiten",
    phase: "Vorbereitung",
    text: [
      "Laderaum vollständig ausräumen, vorhandene Trennwand, Bodenmatte und Verkleidungen ausbauen (Schrauben aufbewahren).",
      "Blech reinigen und entfetten (Silikonentferner/Isopropanol). Roststellen behandeln, Bohrspäne immer sofort entfernen.",
      "Maße am Fahrzeug nachmessen, besonders die in VanForge als GESCHÄTZT markierten (Radkästen, Schiebetürlage, Wandkrümmung) und im Messassistenten eintragen.",
    ],
    parts: [],
    hardware: [{ label: "Silikonentferner, Rostschutz/Zinkspray, Kantenschutz", qty: "1 Set" }],
    nodeIds: [],
  });

  const openings = [...productsOf("window"), ...productsOf("vent")];
  if (openings.length) {
    steps.push({
      title: "Fenster und Dachhaube einbauen",
      phase: "Karosserie",
      text: [
        "Ausschnitte nach Herstellerschablone anzeichnen, Lage zwischen Sicken und Dachspriegeln prüfen.",
        "Vorbohren, mit Stichsäge (Metallblatt) oder Knabber ausschneiden, Kanten entgraten und mit Zinkspray/Lack schützen.",
        "Einbaurahmen (Holz/Alu) einkleben, Fenster bzw. Haube mit Dichtmasse (z. B. Dekalin/Sikaflex) einsetzen und nach Anleitung verschrauben.",
      ],
      parts: groupParts(openings, project),
      hardware: [
        { label: "Dichtmasse/Karosseriekleber", qty: `${openings.length} Kartusche(n)` },
        { label: "Holz-Einbaurahmen", qty: `${openings.length} Stück` },
      ],
      nodeIds: openings.map((n) => n.id),
    });
  }

  // Befestiger direkt an der Karosserie (z. B. Einnietmuttern für Möbel und Latten)
  const bodyFasteners = project.nodes.filter((n): n is PartNode => n.type === "part" && n.parentId === null && !!n.fastenerId);
  if (bodyFasteners.length) {
    steps.push({
      title: "Befestigungspunkte in der Karosserie setzen",
      phase: "Karosserie",
      text: [
        "Punkte laut VanForge am Fahrzeug anzeichnen (Maß ab Ladekante/Fahrzeugmitte), nur in Streben/Doppelblech, nie in Kabelbäume oder Tank-/Bremsleitungen bohren – vorher hinter das Blech schauen.",
        "Klein vorbohren, auf Enddurchmesser aufbohren, entgraten, Bohrloch mit Zinkspray/Lack schützen und trocknen lassen.",
        "Einnietmuttern mit Setzwerkzeug setzen bzw. Nieten mit Nietzange setzen; Sitz prüfen (Mutter darf sich nicht mitdrehen).",
      ],
      parts: [],
      hardware: [...placedFasteners(bodyFasteners), { label: "Zinkspray/Rostschutz, Entgrater, Setzwerkzeug für Einnietmuttern bzw. Nietzange", qty: "1 Set" }],
      nodeIds: bodyFasteners.map((n) => n.id),
    });
  }

  const power = computePower(project);
  if (power.cables.length) {
    steps.push({
      title: "Leitungen verlegen (vor Dämmung und Verkleidung)",
      phase: "Elektrik",
      text: [
        "Leitungswege festlegen und Leerrohre/Wellrohr verlegen, damit später nachgezogen werden kann.",
        "Durchführungen durch Blech immer mit Kantenschutz bzw. Kabeltülle. Leitungen alle 30 cm befestigen.",
        ...power.cables.map((c) => `${c.label}: ${fmt(c.areaMm2)} mm², Sicherung ${fmt(c.fuseA)} A (${fmt(c.currentA)} A, ${fmt(c.lengthM)} m einfach).`),
      ],
      parts: [],
      hardware: [
        { label: "Fahrzeugleitung FLRY (rot/schwarz) laut Liste", qty: `${fmt(power.cables.reduce((s, c) => s + c.lengthM * 2, 0) + 2)} m gesamt` },
        { label: "Leerrohr/Wellrohr NW 10–17", qty: "ca. 10 m" },
        { label: "Aderendhülsen, Kabelschuhe, Schrumpfschlauch", qty: "1 Set" },
      ],
      nodeIds: [],
    });
  }

  const byKind = (pred: (matId: string) => boolean) => layers.filter((l) => pred(l.materialId));
  const butyl = byKind((m) => m === "alubutyl");
  if (butyl.length)
    steps.push({
      title: "Entdröhnen",
      phase: "Dämmung",
      text: ["Alubutyl auf 30–50 % der großen Blechfelder kleben und mit der Andrückrolle blasenfrei anrollen (nicht vollflächig – spart Gewicht).", ...butyl.map((l) => `${l.label} (${fmt(l.thickness)} mm)`)],
      parts: [],
      hardware: [{ label: "Andrückrolle, Cutter", qty: "1" }],
      nodeIds: [],
    });
  const insul = layers.filter((l) => mats.get(l.materialId)?.kind === "foam" && l.materialId !== "alubutyl" && !l.battens);
  const battenLayers = layers.filter((l) => l.zone === "floor" && l.battens);
  if (insul.length)
    steps.push({
      title: "Dämmen",
      phase: "Dämmung",
      text: ["Dämmung vollflächig und ohne Luftspalt kleben (Armaflex-Kleber 520, beide Seiten einstreichen, ablüften lassen). Stöße verkleben – keine Hohlräume, sonst Kondenswasser.", ...insul.map((l) => `${l.label} (${fmt(l.thickness)} mm)`)],
      parts: [],
      hardware: [{ label: "Kontaktkleber (z. B. Armaflex 520)", qty: "ca. 1 l je 4 m²" }],
      nodeIds: [],
    });
  if (battenLayers.length) {
    let cuts: BattenCut[] = [];
    try {
      const ms = resolveMeasurements(getDefinition(project.vehicle.definitionId), project.vehicle.variant, project.vehicle.overrides);
      cuts = battenCuts(project, buildVehicleGeometry(ms, project.layers).solids);
    } catch {
      cuts = [];
    }
    const lenText = (c: BattenCut) => {
      const counts = new Map<number, number>();
      for (const v of c.lengths) counts.set(v, (counts.get(v) ?? 0) + 1);
      return [...counts.entries()].map(([v, n]) => `${n} × ${fmt(v)} mm`).join(", ");
    };
    steps.push({
      title: "Bodenunterkonstruktion: Latten und Armaflex",
      phase: "Dämmung",
      text: [
        "Latten quer zur Fahrtrichtung auf die Sickenkuppen legen (nicht in die Täler), Randlatten direkt an Ladekante, Radkästen und Trennwandebene. Mit Karosseriekleber (z. B. Sikaflex) kleben – nicht ins Blech schrauben.",
        "Armaflex passgenau zwischen die Latten kleben (Kleber 520), Stöße dicht. Leitungen vorher in Leerrohr zwischen den Latten führen.",
        "Danach liegt die Bodenplatte vollflächig auf Latten und Dämmung auf; über den Latten mit der Platte verschrauben.",
        ...battenLayers.map((l) => `${l.label}: Latten ${fmt(l.thickness)} × ${fmt(l.battens!.width)} mm, Achsabstand höchstens ${fmt(l.battens!.spacing)} mm`),
        ...cuts.map((c) => `Zuschnitt ${c.materialName} ${fmt(c.thickness)} × ${fmt(c.width)} mm: ${lenText(c)} (zusammen ${fmt(c.totalM)} m)`),
      ],
      parts: [],
      hardware: [
        ...cuts.map((c) => ({ label: `Latten ${c.materialName} ${fmt(c.thickness)} × ${fmt(c.width)} mm`, qty: `${fmt(Math.ceil(c.totalM * 1.1 * 10) / 10)} m (inkl. 10 % Verschnitt)` })),
        { label: "Karosseriekleber (z. B. Sikaflex 221)", qty: "1–2 Kartuschen" },
        { label: "Kontaktkleber (z. B. Armaflex 520)", qty: "ca. 1 l je 4 m²" },
      ],
      nodeIds: [],
    });
  }
  const floor = layers.filter((l) => l.zone === "floor" && !butyl.includes(l) && !insul.includes(l) && !l.battens);
  if (floor.length)
    steps.push({
      title: "Boden verlegen",
      phase: "Verkleidung",
      text: ["Bodenplatte nach Schablone (Pappe) zuschneiden, Radkästen und Zurrösen aussparen.", battenLayers.length ? "Bodenplatte auf die Lattung schrauben (Senkkopf-Holzschrauben 3,5 × 25 alle 20–25 cm in jede Latte) – sie trägt später die Möbel." : "Bodenplatte über die vorhandenen Zurrpunkte bzw. Einnietmuttern verschrauben – sie trägt später die Möbel.", ...floor.map((l) => `${l.label} (${fmt(l.thickness)} mm)`)],
      parts: [],
      hardware: [{ label: "Einnietmuttern M6 + Linsenkopfschrauben M6 × 30 mit Unterlegscheiben", qty: "8–10 Stück" }],
      nodeIds: [],
    });
  const lining = layers.filter((l) => (l.zone === "wall" || l.zone === "ceiling" || l.zone === "wheelarch") && !butyl.includes(l) && !insul.includes(l));
  const ceilingGroups = topGroups.filter((g) => /decke/i.test(g.name));
  if (lining.length || ceilingGroups.length) {
    const ps = ceilingGroups.flatMap((g) => partsUnder(project, g.id));
    steps.push({
      title: "Wände, Radkästen und Decke verkleiden",
      phase: "Verkleidung",
      text: [
        "Verkleidungen nach Schablone zuschneiden und mit Kunststoff-Clips oder in Holzleisten verschrauben (nicht direkt in Blech ohne Abdichtung).",
        "Filz mit Sprühkleber faltenfrei aufziehen, an Kanten umschlagen.",
        ...lining.map((l) => `${l.label} (${fmt(l.thickness)} mm)`),
      ],
      parts: groupParts(ps, project),
      hardware: [
        { label: "Sprühkleber (hitzebeständig)", qty: "2–3 Dosen" },
        { label: "Verkleidungsclips / Spreiznieten", qty: "ca. 40 Stück" },
      ],
      nodeIds: ceilingGroups.map((g) => g.id),
    });
  }

  // Möbel von hinten nach vorne
  const furniture = topGroups
    .filter((g) => !ceilingGroups.includes(g) && !/fenster/i.test(g.name))
    .filter((g) => partsUnder(project, g.id).some((p) => !findProduct(p.productId) || p.category === "panel"));
  furniture.sort((a, b) => minY(project, a.id) - minY(project, b.id));
  for (const g of furniture) {
    const ps = partsUnder(project, g.id);
    const panels = ps.filter((p) => p.category === "panel");
    const prods = ps.filter((p) => findProduct(p.productId));
    const hasDrawers = project.nodes.some((n) => n.type === "group" && n.joint && descendantIds(project.nodes, g.id).has(n.id));
    const text = [
      panels.length ? `${panels.length} Platten nach Zuschnittliste vorbereiten, Kanten schleifen/anleimen, Bauteilnummern mit Bleistift auf die Innenseite schreiben.` : "Bauteile bereitlegen.",
      "Korpus auf ebener Fläche verleimen und verschrauben (vorbohren 2,5 mm, Kopf versenken), Diagonalen gleich lang = rechtwinklig.",
    ];
    if (hasDrawers) text.push("Auszugsschienen parallel und auf gleicher Höhe montieren (Abstandsklötze), erst Schienen am Korpus, dann Schubkästen einhängen und Fronten ausrichten (Fuge 2–3 mm).");
    if (prods.length) text.push(`Geräte einsetzen: ${prods.map((p) => p.name).join(", ")} – Lüftungsabstände laut Hersteller einhalten und gegen Verrutschen sichern.`);
    text.push("Möbel ins Fahrzeug stellen, Lage gegen VanForge prüfen (Maß ab Ladekante/Wand) und fest mit Boden bzw. Wand verbinden.");
    const placed = placedFasteners(ps);
    const pieces = ps.filter((p) => !p.fastenerId);
    if (placed.length) text.push("Schrauben, Nieten und Einnietmuttern an den in VanForge gesetzten Stellen anbringen (Lage siehe 3D-Ansicht).");
    steps.push({ title: g.name, phase: "Möbel", text, parts: groupParts(pieces, project), hardware: placed.length ? [...placed, ...estimateHardware(pieces, true).filter((h) => !/schrauben|einnietmutter/i.test(h.label))] : estimateHardware(pieces, true), nodeIds: [g.id] });
  }

  if (power.settings.consumers.some((c) => c.enabled)) {
    steps.push({
      title: "Elektrik anschließen",
      phase: "Elektrik",
      text: [
        "12-V-Sicherungsverteiler und Hauptschalter montieren, Verbraucher einzeln absichern (Sicherungen laut Leitungsliste).",
        `Powerstation: ${power.settings.batterySource}. Steckverbindung (XT60/Anderson) so legen, dass die Powerstation zum Entnehmen nur abgesteckt wird.`,
        "Erst alles prüfen (Polarität, Durchgang), dann Hauptschalter ein. 230-V-Teil (Landstrom, FI/LS) nur von einer Elektrofachkraft anschließen lassen.",
      ],
      parts: [],
      hardware: [
        { label: "Sicherungsverteiler (Flachsicherungen) + Hauptschalter", qty: "1" },
        ...power.cables.filter((c) => c.fuseA > 0).map((c) => ({ label: `Flachsicherung ${fmt(c.fuseA)} A – ${c.label}`, qty: "1" })),
      ],
      nodeIds: [],
    });
  }

  steps.push({
    title: "Abnahme vorbereiten",
    phase: "Abschluss",
    text: [
      "In VanForge: Kollisionsprüfung an, Tag- und Nachtmodus durchschalten, alle Auszüge öffnen – keine roten Konflikte.",
      "Fahrzeug fahrbereit wiegen (vorne und hinten einzeln) und Werte im Reiter „Gewicht“ eintragen.",
      "Zulassungs-Check durchgehen, Fotos vom Ausbau und Rechnungen (Elektrik) sammeln, Termin für die Einzelabnahme (§ 21 StVZO) vereinbaren.",
    ],
    parts: [],
    hardware: [],
    nodeIds: [],
  });

  return steps.map((s, i) => ({ ...s, no: i + 1 }));
}
