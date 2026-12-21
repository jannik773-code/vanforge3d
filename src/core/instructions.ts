import type { BuildLayer, PartNode, Project, SceneNode } from "./model";
import { chosenDevices } from "./electricDevices";
import { electricsParts, safetyNotes } from "./electrics";
import { computePower } from "./power";
import { findProduct, productLabel } from "./products";
import { FINISH_LABEL, findFastener } from "./fasteners";
import { descendantIds, indexNodes, worldMatrix } from "./transforms";
import { Vector3 } from "three";
import { battenCuts, type BattenCut } from "./floorBuild";
import { battenDirection, projectGeometry } from "../vehicle/geometry";
import { numberLocale, tr } from "./i18n";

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

const fmt = (v: number) => v.toLocaleString(numberLocale(), { maximumFractionDigits: 1, useGrouping: false });

function dimsOf(n: PartNode): string {
  const s = [n.size.x, n.size.y, n.size.z].sort((a, b) => b - a);
  return `${fmt(s[0]!)} × ${fmt(s[1]!)} × ${fmt(s[2]!)}`;
}

function groupParts(parts: PartNode[], project: Project): StepPart[] {
  const mats = new Map(project.materials.map((m) => [m.id, tr(m.name)]));
  const map = new Map<string, StepPart>();
  for (const p of parts) {
    const pr = findProduct(p.productId);
    const name = tr(p.name).replace(/\s*\d+$/, "");
    const key = `${name}|${dimsOf(p)}|${p.materialId}`;
    const cur = map.get(key);
    if (cur) {
      cur.count += 1;
      cur.partNos.push(p.partNo);
    } else map.set(key, { partNos: [p.partNo], name, count: 1, dims: dimsOf(p), material: pr ? productLabel(pr) : mats.get(p.materialId) ?? p.materialId });
  }
  return [...map.values()];
}

/** Im Plan gesetzte Befestiger als Kleinteile-Zeilen (exakte Anzahl) */
function placedFasteners(parts: PartNode[]): { label: string; qty: string }[] {
  const map = new Map<string, { label: string; n: number }>();
  for (const p of parts) {
    const f = findFastener(p.fastenerId);
    if (!f) continue;
    const cur = map.get(f.id) ?? { label: `${f.label} (${f.norm}, ${FINISH_LABEL[f.finish]})${f.drill ? tr(" – Bohrung Ø {0} mm", fmt(f.drill)) : ""}`, n: 0 };
    cur.n += 1;
    map.set(f.id, cur);
  }
  return [...map.values()].map((v) => ({ label: v.label, qty: tr("{0} Stück (im Plan gesetzt)", v.n) }));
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
    out.push({ label: tr("Spanplattenschrauben 4 × 35 (Korpus, 15 mm)"), qty: tr("ca. {0} Stück", screws) });
    out.push({ label: tr("Holzleim D3"), qty: tr("nach Bedarf") });
  }
  const thin = panels.length - thick.length;
  if (thin > 0) out.push({ label: tr("Schrauben 3,5 × 16 (Böden, Rückwände)"), qty: tr("ca. {0} Stück", Math.ceil((thin * 8) / 10) * 10) });
  if (slides) {
    out.push({ label: tr("Schrauben 4 × 16 für Auszugsschienen"), qty: tr("{0} Stück", slides * 6) });
  }
  if (handles) out.push({ label: tr("Griffschrauben M4 (Länge = Frontstärke + 10 mm)"), qty: tr("{0} Stück", handles * 2) });
  if (isFloorStanding && panels.length) {
    out.push({ label: tr("Stahlwinkel 40 × 40 + Schrauben 5 × 30 (Möbel ↔ Boden/Wand)"), qty: tr("4–6 Stück") });
    out.push({ label: tr("Befestigung in der Karosserie: Einnietmuttern M6 bzw. Zurrpunkte nutzen"), qty: tr("4 Stück") });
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
    title: tr("Laderaum vorbereiten"),
    phase: "Vorbereitung",
    text: [
      tr("Laderaum vollständig ausräumen, vorhandene Trennwand, Bodenmatte und Verkleidungen ausbauen (Schrauben aufbewahren)."),
      tr("Blech reinigen und entfetten (Silikonentferner/Isopropanol). Roststellen behandeln, Bohrspäne immer sofort entfernen."),
      tr("Maße am Fahrzeug nachmessen, besonders die in VanForge als GESCHÄTZT markierten (Radkästen, Schiebetürlage, Wandkrümmung) und im Messassistenten eintragen."),
    ],
    parts: [],
    hardware: [{ label: tr("Silikonentferner, Rostschutz/Zinkspray, Kantenschutz"), qty: tr("1 Set") }],
    nodeIds: [],
  });

  const openings = [...productsOf("window"), ...productsOf("vent")];
  if (openings.length) {
    steps.push({
      title: tr("Fenster und Dachhaube einbauen"),
      phase: "Karosserie",
      text: [
        tr("Ausschnitte nach Herstellerschablone anzeichnen, Lage zwischen Sicken und Dachspriegeln prüfen."),
        tr("Vorbohren, mit Stichsäge (Metallblatt) oder Knabber ausschneiden, Kanten entgraten und mit Zinkspray/Lack schützen."),
        tr("Einbaurahmen (Holz/Alu) einkleben, Fenster bzw. Haube mit Dichtmasse (z. B. Dekalin/Sikaflex) einsetzen und nach Anleitung verschrauben."),
      ],
      parts: groupParts(openings, project),
      hardware: [
        { label: "Dichtmasse/Karosseriekleber", qty: tr("{0} Kartusche(n)", openings.length) },
        { label: tr("Holz-Einbaurahmen"), qty: tr("{0} Stück", openings.length) },
      ],
      nodeIds: openings.map((n) => n.id),
    });
  }

  // Befestiger direkt an der Karosserie (z. B. Einnietmuttern für Möbel und Latten)
  const bodyFasteners = project.nodes.filter((n): n is PartNode => n.type === "part" && n.parentId === null && !!n.fastenerId);
  if (bodyFasteners.length) {
    steps.push({
      title: tr("Befestigungspunkte in der Karosserie setzen"),
      phase: "Karosserie",
      text: [
        tr("Punkte laut VanForge am Fahrzeug anzeichnen (Maß ab Ladekante/Fahrzeugmitte), nur in Streben/Doppelblech, nie in Kabelbäume oder Tank-/Bremsleitungen bohren – vorher hinter das Blech schauen."),
        tr("Klein vorbohren, auf Enddurchmesser aufbohren, entgraten, Bohrloch mit Zinkspray/Lack schützen und trocknen lassen."),
        tr("Einnietmuttern mit Setzwerkzeug setzen bzw. Nieten mit Nietzange setzen; Sitz prüfen (Mutter darf sich nicht mitdrehen)."),
      ],
      parts: [],
      hardware: [...placedFasteners(bodyFasteners), { label: tr("Zinkspray/Rostschutz, Entgrater, Setzwerkzeug für Einnietmuttern bzw. Nietzange"), qty: tr("1 Set") }],
      nodeIds: bodyFasteners.map((n) => n.id),
    });
  }

  const power = computePower(project);
  if (power.cables.length) {
    steps.push({
      title: tr("Leitungen verlegen (vor Dämmung und Verkleidung)"),
      phase: "Elektrik",
      text: [
        tr("Leitungswege festlegen und Leerrohre/Wellrohr verlegen, damit später nachgezogen werden kann."),
        tr("Durchführungen durch Blech immer mit Kantenschutz bzw. Kabeltülle. Leitungen alle 30 cm befestigen."),
        ...power.cables.map((c) =>
          c.fuseA
            ? tr("{0}: {1} mm², Sicherung {2} A ({3} A, {4} m einfach).", tr(c.label), `${c.parallel > 1 ? `${c.parallel} × ` : ""}${fmt(c.areaMm2)}`, `${c.parallel > 1 ? `${c.parallel} × ` : ""}${fmt(c.fuseA)}`, fmt(c.currentA), fmt(c.lengthM))
            : tr("{0}: {1} mm² ({2} A, {3} m einfach).", tr(c.label), fmt(c.areaMm2), fmt(c.currentA), fmt(c.lengthM)),
        ),
      ],
      parts: [],
      hardware: [
        ...(power.electrics ? electricsParts(power.electrics, chosenDevices(power.electrics.system)).filter((x) => x.group === "cables" && /mm²/.test(x.label)).map(({ label, qty }) => ({ label, qty })) : []),
        ...(power.electrics ? [] : [{ label: tr("Fahrzeugleitung FLRY (rot/schwarz) laut Liste"), qty: tr("{0} m gesamt", fmt(power.cables.reduce((s, c) => s + c.lengthM * 2, 0) + 2)) }]),
        { label: tr("Leerrohr/Wellrohr NW 10–17"), qty: tr("ca. 10 m") },
        { label: tr("Aderendhülsen, Kabelschuhe, Schrumpfschlauch"), qty: tr("1 Set") },
      ],
      nodeIds: [],
    });
  }

  const modules = productsOf("solar");
  if (modules.length)
    steps.push({
      title: tr("Solarmodule montieren"),
      phase: "Karosserie",
      text: [
        tr("Zulässige Dachlast im Fahrzeughandbuch prüfen: Module, Halter und Kleber zählen zusammen."),
        tr("Halter an die Modulrahmen schrauben, Module auflegen und die Lage aus VanForge übertragen. Unter den Modulen bleibt Luft zum Kühlen."),
        tr("Klebeflächen nach Anleitung des Klebers anschleifen, reinigen und grundieren, dann kleben. Erst nach der vollen Aushärtezeit fahren."),
        tr("Kabel durch eine geklebte Dachdurchführung führen, Bohrkante gegen Rost schützen. Module bis zum Anschluss abdecken, sie liefern bei Licht sofort Spannung."),
      ],
      parts: groupParts(modules, project),
      hardware: [
        { label: tr("Modulhalter (Ecken oder Spoiler)"), qty: tr("{0} Satz", modules.length) },
        { label: tr("Karosseriekleber für Solarhalter, Reiniger, Primer"), qty: tr("1 Set") },
        { label: tr("Dachdurchführung für Solarkabel"), qty: "1" },
      ],
      nodeIds: modules.map((n) => n.id),
    });

  const byKind = (pred: (matId: string) => boolean) => layers.filter((l) => pred(l.materialId));
  const butyl = byKind((m) => m === "alubutyl");
  if (butyl.length)
    steps.push({
      title: tr("Entdröhnen"),
      phase: "Dämmung",
      text: [tr("Alubutyl auf 30–50 % der großen Blechfelder kleben und mit der Andrückrolle blasenfrei anrollen (nicht vollflächig – spart Gewicht)."), ...butyl.map((l) => `${l.label} (${fmt(l.thickness)} mm)`)],
      parts: [],
      hardware: [{ label: tr("Andrückrolle, Cutter"), qty: "1" }],
      nodeIds: [],
    });
  const insul = layers.filter((l) => mats.get(l.materialId)?.kind === "foam" && l.materialId !== "alubutyl" && !l.battens);
  const battenLayers = layers.filter((l) => l.zone === "floor" && l.battens);
  if (insul.length)
    steps.push({
      title: tr("Dämmen"),
      phase: "Dämmung",
      text: [tr("Dämmung vollflächig und ohne Luftspalt kleben (Armaflex-Kleber 520, beide Seiten einstreichen, ablüften lassen). Stöße verkleben – keine Hohlräume, sonst Kondenswasser."), ...insul.map((l) => `${l.label} (${fmt(l.thickness)} mm)`)],
      parts: [],
      hardware: [{ label: tr("Kontaktkleber (z. B. Armaflex 520)"), qty: tr("ca. 1 l je 4 m²") }],
      nodeIds: [],
    });
  const roofBattens = layers.filter((l) => l.zone === "ceiling" && l.battens);
  let allCuts: BattenCut[] = [];
  if (battenLayers.length || roofBattens.length) {
    try {
      allCuts = battenCuts(project, projectGeometry(project).solids);
    } catch {
      allCuts = [];
    }
  }
  const lenText = (c: BattenCut) => {
    const counts = new Map<number, number>();
    for (const v of c.lengths) counts.set(v, (counts.get(v) ?? 0) + 1);
    return [...counts.entries()].map(([v, n]) => `${n} × ${fmt(v)} mm`).join(", ");
  };
  const battenLines = (ls: BuildLayer[], cuts: BattenCut[]) => [
    ...ls.map((l) => tr("{0}: Latten {1} × {2} mm, Achsabstand höchstens {3} mm", tr(l.label), fmt(l.thickness), fmt(l.battens!.width), fmt(l.battens!.spacing))),
    ...cuts.map((c) => tr("Zuschnitt {0} {1} × {2} mm: {3} (zusammen {4} m)", c.materialName, fmt(c.thickness), fmt(c.width), lenText(c), fmt(c.totalM))),
  ];
  const battenHardware = (cuts: BattenCut[]) => cuts.map((c) => ({ label: tr("Latten {0} {1} × {2} mm", c.materialName, fmt(c.thickness), fmt(c.width)), qty: tr("{0} m (inkl. 10 % Verschnitt)", fmt(Math.ceil(c.totalM * 1.1 * 10) / 10)) }));
  if (battenLayers.length) {
    const cuts = allCuts.filter((c) => c.zone === "floor");
    steps.push({
      title: tr("Bodenunterkonstruktion: Latten und Armaflex"),
      phase: "Dämmung",
      text: [
        tr("Latten quer zur Fahrtrichtung auf die Sickenkuppen legen (nicht in die Täler), Randlatten direkt an Ladekante, Radkästen und Trennwandebene. Mit Karosseriekleber (z. B. Sikaflex) kleben – nicht ins Blech schrauben."),
        tr("Armaflex passgenau zwischen die Latten kleben (Kleber 520), Stöße dicht. Leitungen vorher in Leerrohr zwischen den Latten führen."),
        tr("Danach liegt die Bodenplatte vollflächig auf Latten und Dämmung auf; über den Latten mit der Platte verschrauben."),
        ...battenLines(battenLayers, cuts),
      ],
      parts: [],
      hardware: [
        ...battenHardware(cuts),
        { label: tr("Karosseriekleber (z. B. Sikaflex 221)"), qty: tr("1–2 Kartuschen") },
        { label: tr("Kontaktkleber (z. B. Armaflex 520)"), qty: tr("ca. 1 l je 4 m²") },
      ],
      nodeIds: [],
    });
  }
  if (roofBattens.length) {
    const cuts = allCuts.filter((c) => c.zone === "ceiling");
    const lengthwise = roofBattens.every((l) => battenDirection(l) === "length");
    steps.push({
      title: tr("Dachunterkonstruktion: Latten und Armaflex"),
      phase: "Dämmung",
      text: [
        lengthwise
          ? tr("Latten längs unter die Dachspriegel setzen: je eine am linken und rechten Dachrand, die übrigen gleichmäßig dazwischen. Nur an den Spriegeln befestigen (Karosseriekleber oder Einnietmuttern), nie durch die Dachhaut bohren.")
          : tr("Querlatten müssen der Dachwölbung folgen: aus dünnen Leisten schichtverleimen oder auf der Rückseite einsägen. Nur an den Spriegeln befestigen, nie durch die Dachhaut bohren."),
        tr("Kabel für Licht und Dachhaube vor dem Schließen verlegen."),
        tr("Armaflex passgenau zwischen die Latten kleben, die Hohlräume zwischen den Spriegeln zusätzlich füllen, Stöße dicht."),
        ...battenLines(roofBattens, cuts),
      ],
      parts: [],
      hardware: [...battenHardware(cuts), { label: tr("Karosseriekleber (z. B. Sikaflex 221)"), qty: tr("1–2 Kartuschen") }, { label: tr("Kontaktkleber (z. B. Armaflex 520)"), qty: tr("ca. 1 l je 4 m²") }],
      nodeIds: [],
    });
  }
  const floor = layers.filter((l) => l.zone === "floor" && !butyl.includes(l) && !insul.includes(l) && !l.battens);
  if (floor.length)
    steps.push({
      title: tr("Boden verlegen"),
      phase: "Verkleidung",
      text: [tr("Bodenplatte nach Schablone (Pappe) zuschneiden, Radkästen und Zurrösen aussparen."), battenLayers.length ? tr("Bodenplatte auf die Lattung schrauben (Senkkopf-Holzschrauben 3,5 × 25 alle 20–25 cm in jede Latte) – sie trägt später die Möbel.") : tr("Bodenplatte über die vorhandenen Zurrpunkte bzw. Einnietmuttern verschrauben – sie trägt später die Möbel."), ...floor.map((l) => `${l.label} (${fmt(l.thickness)} mm)`)],
      parts: [],
      hardware: [{ label: tr("Einnietmuttern M6 + Linsenkopfschrauben M6 × 30 mit Unterlegscheiben"), qty: tr("8–10 Stück") }],
      nodeIds: [],
    });
  const lining = layers.filter((l) => (l.zone === "wall" || l.zone === "ceiling" || l.zone === "wheelarch") && !butyl.includes(l) && !insul.includes(l) && !l.battens);
  const bentCeiling = lining.some((l) => l.zone === "ceiling" && l.curved !== false && mats.get(l.materialId)?.kind === "wood");
  const ceilingGroups = topGroups.filter((g) => /decke/i.test(g.name));
  if (lining.length || ceilingGroups.length) {
    const ps = ceilingGroups.flatMap((g) => partsUnder(project, g.id));
    steps.push({
      title: tr("Wände, Radkästen und Decke verkleiden"),
      phase: "Verkleidung",
      text: [
        tr("Verkleidungen nach Schablone zuschneiden und mit Kunststoff-Clips oder in Holzleisten verschrauben (nicht direkt in Blech ohne Abdichtung)."),
        tr("Filz mit Sprühkleber faltenfrei aufziehen, an Kanten umschlagen."),
        ...(bentCeiling ? [tr("Deckenplatte quer zur Fahrt in Dachform biegen: dünnes Sperrholz (3–4 mm) nehmen, in der Mitte anschrauben und nach außen arbeiten.")] : []),
        ...lining.map((l) => `${l.label} (${fmt(l.thickness)} mm)`),
      ],
      parts: groupParts(ps, project),
      hardware: [
        { label: tr("Sprühkleber (hitzebeständig)"), qty: tr("2–3 Dosen") },
        { label: tr("Verkleidungsclips / Spreiznieten"), qty: tr("ca. 40 Stück") },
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
      panels.length ? tr("{0} Platten nach Zuschnittliste vorbereiten, Kanten schleifen/anleimen, Bauteilnummern mit Bleistift auf die Innenseite schreiben.", panels.length) : tr("Bauteile bereitlegen."),
      tr("Korpus auf ebener Fläche verleimen und verschrauben (vorbohren 2,5 mm, Kopf versenken), Diagonalen gleich lang = rechtwinklig."),
    ];
    if (hasDrawers) text.push(tr("Auszugsschienen parallel und auf gleicher Höhe montieren (Abstandsklötze), erst Schienen am Korpus, dann Schubkästen einhängen und Fronten ausrichten (Fuge 2–3 mm)."));
    if (prods.length) text.push(tr("Geräte einsetzen: {0} – Lüftungsabstände laut Hersteller einhalten und gegen Verrutschen sichern.", prods.map((p) => p.name).join(", ")));
    text.push(tr("Möbel ins Fahrzeug stellen, Lage gegen VanForge prüfen (Maß ab Ladekante/Wand) und fest mit Boden bzw. Wand verbinden."));
    const placed = placedFasteners(ps);
    const pieces = ps.filter((p) => !p.fastenerId);
    if (placed.length) text.push(tr("Schrauben, Nieten und Einnietmuttern an den in VanForge gesetzten Stellen anbringen (Lage siehe 3D-Ansicht)."));
    steps.push({ title: g.name, phase: "Möbel", text, parts: groupParts(pieces, project), hardware: placed.length ? [...placed, ...estimateHardware(pieces, true).filter((h) => !/schrauben|einnietmutter/i.test(h.label))] : estimateHardware(pieces, true), nodeIds: [g.id] });
  }

  if (power.settings.consumers.some((c) => c.enabled)) {
    steps.push({
      title: tr("Elektrik anschließen"),
      phase: "Elektrik",
      text: [
        tr("12-V-Sicherungsverteiler und Hauptschalter montieren, Verbraucher einzeln absichern (Sicherungen laut Leitungsliste)."),
        ...(power.electrics ? safetyNotes(power.electrics.system) : []),
        power.electrics ? tr("Batterie zuletzt anschließen: bei gezogener Hauptsicherung erst Plus, dann Minus, danach die Hauptsicherung einsetzen. Schaltplan: Planung → Elektrik.") : tr("Powerstation: {0}. Steckverbindung (XT60/Anderson) so legen, dass die Powerstation zum Entnehmen nur abgesteckt wird.", power.settings.batterySource),
        tr("Erst alles prüfen (Polarität, Durchgang), dann Hauptschalter ein. 230-V-Teil (Landstrom, FI/LS) nur von einer Elektrofachkraft anschließen lassen."),
      ],
      parts: [],
      hardware: power.electrics ? electricsParts(power.electrics, chosenDevices(power.electrics.system)).filter((x) => x.group !== "cables").map(({ label, qty }) => ({ label, qty })) : [
        { label: tr("Sicherungsverteiler (Flachsicherungen) + Hauptschalter"), qty: "1" },
        ...power.cables.filter((c) => c.fuseA > 0).map((c) => ({ label: tr("Flachsicherung {0} A – {1}", fmt(c.fuseA), tr(c.label)), qty: "1" })),
      ],
      nodeIds: [],
    });
  }

  steps.push({
    title: tr("Abnahme vorbereiten"),
    phase: "Abschluss",
    text: [
      tr("In VanForge: Kollisionsprüfung an, Tag- und Nachtmodus durchschalten, alle Auszüge öffnen – keine roten Konflikte."),
      tr("Fahrzeug fahrbereit wiegen (vorne und hinten einzeln) und Werte im Reiter „Gewicht“ eintragen."),
      tr("Zulassungs-Check durchgehen, Fotos vom Ausbau und Rechnungen (Elektrik) sammeln, Termin für die Einzelabnahme (§ 21 StVZO) vereinbaren."),
    ],
    parts: [],
    hardware: [],
    nodeIds: [],
  });

  return steps.map((s, i) => ({ ...s, no: i + 1 }));
}

/* ---------- Screws and fittings list (build manual) ---------- */

export interface HardwareRow {
  label: string;
  qty: string;
  /** Where it is used (assemblies or build steps). */
  where: string;
  source: "placed" | "fitting" | "estimated";
}

/**
 * One list of everything small to buy: fasteners placed in the plan (exact count, packs), fittings modelled as parts
 * (slides, hinges, handles; exact count) and the estimated consumables of every build step (screws, glue, rivet nuts).
 */
export function hardwareList(project: Project): HardwareRow[] {
  const rows: HardwareRow[] = [];
  const index = indexNodes(project.nodes);
  // Placed fasteners, grouped by type
  const placed = new Map<string, { label: string; n: number; where: Set<string> }>();
  const fittings = new Map<string, { n: number; where: Set<string> }>();
  for (const n of project.nodes) {
    if (n.type !== "part" || n.modeOnly === "day") continue;
    let top: SceneNode | undefined = n;
    while (top?.parentId) top = index.get(top.parentId);
    const where = top && top.id !== n.id ? tr(top.name) : tr("Karosserie");
    const f = findFastener(n.fastenerId);
    if (f) {
      const cur = placed.get(f.id) ?? { label: `${f.label} (${f.norm}, ${FINISH_LABEL[f.finish]})`, n: 0, where: new Set<string>() };
      cur.n += 1;
      cur.where.add(where);
      placed.set(f.id, cur);
      continue;
    }
    if (n.category !== "hardware" || findProduct(n.productId)) continue;
    const label = tr(n.name).replace(/\s+–\s.*$/, "").replace(/\s*S?\d+$/, "").replace(/\s+(links|rechts|vorne|hinten|oben|unten|left|right|front|rear)\b/gi, "").trim();
    const cur = fittings.get(label) ?? { n: 0, where: new Set<string>() };
    cur.n += 1;
    cur.where.add(where);
    fittings.set(label, cur);
  }
  for (const [id, p] of placed) {
    const f = findFastener(id)!;
    rows.push({ label: p.label, qty: tr("{0} Stück (im Plan gesetzt, Packung à {1})", p.n, f.pack), where: [...p.where].join(", "), source: "placed" });
  }
  for (const [label, f] of [...fittings].sort((a, b) => a[0].localeCompare(b[0], "de"))) rows.push({ label, qty: tr("{0} Stück", f.n), where: [...f.where].join(", "), source: "fitting" });
  // Estimated consumables per step, merged by label
  const est = new Map<string, { qty: string[]; where: string[] }>();
  for (const s of buildInstructions(project)) {
    for (const h of s.hardware) {
      if (/im Plan gesetzt|in plan/i.test(h.qty)) continue;
      const cur = est.get(h.label) ?? { qty: [], where: [] };
      cur.qty.push(h.qty);
      cur.where.push(tr("Schritt {0}", s.no));
      est.set(h.label, cur);
    }
  }
  for (const [label, e] of est) {
    // Sum "ca. N Stück" quantities where all entries have that form
    const nums = e.qty.map((q) => /^(?:ca\. |approx\. )?(\d+)\s/.exec(q)?.[1]);
    const qty = nums.every((x) => x != null) && e.qty.length > 1 ? tr("ca. {0} Stück", nums.reduce((s, x) => s + Number(x), 0)) : [...new Set(e.qty)].join(" + ");
    rows.push({ label, qty, where: e.where.join(", "), source: "estimated" });
  }
  return rows;
}
