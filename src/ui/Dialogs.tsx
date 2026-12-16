import { armaflexUsage } from "../core/insulation";
import { Fragment, useState } from "react";
import { battenCuts } from "../core/floorBuild";
import { computeBom } from "../core/bom";
import { FINISH_LABEL } from "../core/fasteners";
import { defaultCabinetParams, generateCabinet } from "../core/generators";
import type { CabinetParams, Project, Vec3 } from "../core/model";
import { APP_VERSION, addCabinet, addPanel, addSolid } from "../core/project";
import { PRODUCTS, PRODUCT_KIND_LABEL, findProduct } from "../core/products";
import { useStore } from "../state/store";
import { useVehicle } from "../state/derived";
import { actions } from "./actions";
import { CABINET_PRESETS } from "./LeftPanel";
import { NumberField, fmtNum } from "./NumberField";
import { MaterialPicker } from "./MaterialPicker";

export function Modal({ title, children, onClose, wide }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <div className={`modal ${wide ? "wide" : ""}`} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button onClick={onClose} title="Schließen">✕</button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function CabinetWizard() {
  const preset = useStore((s) => s.ui.cabinetPreset) ?? "drawer1";
  const setUi = useStore((s) => s.setUi);
  const materials = useStore((s) => s.project.materials);
  const usable = useVehicle().geometry?.usable;
  const base = CABINET_PRESETS[preset] ?? { name: "Schrank", params: defaultCabinetParams() };
  const [name, setName] = useState(base.name);
  const [p, setP] = useState<CabinetParams>(structuredClone(base.params));
  const [side, setSide] = useState<"left" | "right" | "center" | "rear">(preset === "bedbase" ? "rear" : "left");
  const up = (patch: Partial<CabinetParams>) => setP((cur) => ({ ...cur, ...patch }));
  const prev = generateCabinet({ id: "preview", name }, p, () => "");
  const hasError = prev.issues.some((i) => i.level === "error");
  const close = () => setUi({ dialog: null });
  const create = () => {
    const W = usable?.clearWidthMax ?? 1630;
    const floor = usable?.finishedFloorZ ?? 0;
    const wall = W / 2 - 10;
    // Platzierung: Front zur Fahrzeugmitte (links/rechts) bzw. zur Hecktür (Heck)
    let pos = { x: -p.width / 2, y: 900, z: floor };
    let rot = 0;
    if (side === "left") {
      pos = { x: -wall + p.depth, y: 1250, z: floor };
      rot = 90;
    } else if (side === "right") {
      pos = { x: wall - p.depth, y: 1250 + p.width, z: floor };
      rot = -90;
    } else if (side === "rear") pos = { x: -p.width / 2, y: 80, z: floor };
    let id = "";
    useStore.getState().commit("Möbel erstellen", (d) => {
      id = addCabinetSync(d, p, name, pos, rot);
    });
    if (id) useStore.getState().select([id]);
    close();
  };
  return (
    <Modal title="Möbel-Assistent" onClose={close}>
      <div className="wizard">
        <div>
          <label className="field">
            <span className="field-label">Bezeichnung</span>
            <input className="text" value={name} onChange={(e) => setName(e.target.value)} data-testid="wiz-name" />
          </label>
          <h4>Außenmaße</h4>
          <NumberField label="Breite" value={p.width} min={50} onCommit={(v) => up({ width: v })} testId="wiz-width" />
          <NumberField label="Tiefe" value={p.depth} min={50} onCommit={(v) => up({ depth: v })} testId="wiz-depth" />
          <NumberField label="Höhe" value={p.height} min={50} onCommit={(v) => up({ height: v })} testId="wiz-height" />
          <NumberField label="Plattenstärke" value={p.thickness} min={3} max={50} onCommit={(v) => up({ thickness: v })} testId="wiz-thickness" />
          <label className="field">
            <span className="field-label">Material</span>
            <MaterialPicker materials={materials} value={p.materialId} onChange={(id) => up({ materialId: id, drawerMaterialId: id })} />
          </label>
          <label className="field">
            <span className="field-label">Platzierung</span>
            <select value={side} onChange={(e) => setSide(e.target.value as typeof side)}>
              <option value="left">An linker Wand, Front zur Mitte</option>
              <option value="right">An rechter Wand, Front zur Mitte</option>
              <option value="rear">Am Heck, Front zur Hecktür</option>
              <option value="center">Fahrzeugmitte</option>
            </select>
          </label>
        </div>
        <div>
          <h4>Schubladen</h4>
          <NumberField label="Anzahl" unit="Stk" value={p.drawerCount} min={0} max={8} onCommit={(v) => up({ drawerCount: Math.round(v) })} testId="wiz-drawers" />
          <NumberField label="Kastentiefe" value={p.drawerDepth} min={50} onCommit={(v) => up({ drawerDepth: v })} testId="wiz-drawer-depth" />
          <NumberField label="Zargenstärke" value={p.drawerSideThickness} min={3} max={30} onCommit={(v) => up({ drawerSideThickness: v })} />
          <NumberField label="Auszugslänge" value={p.extension} min={0} max={2000} onCommit={(v) => up({ extension: v })} testId="wiz-extension" />
          <NumberField label="Führungsspiel je Seite" value={p.runnerClearance} min={0} max={50} step={0.5} onCommit={(v) => up({ runnerClearance: v })} />
          <label className="field">
            <span className="field-label">Führungstyp</span>
            <select value={p.slideType} disabled>
              <option value="telescopic-side">Seitlicher Teleskopauszug</option>
            </select>
          </label>
          <div className="derived">
            Innenmaß {fmtNum(prev.derived.innerWidth)} × {fmtNum(prev.derived.innerDepth)} × {fmtNum(prev.derived.innerHeight)} mm
            {p.drawerCount > 0 && (
              <>
                <br />
                Schubladenkasten {fmtNum(prev.derived.drawerBoxWidth)} × {fmtNum(prev.derived.drawerBoxDepth)} × {fmtNum(prev.derived.drawerBoxHeight)} mm, Front {fmtNum(prev.derived.frontHeight)} mm hoch
              </>
            )}
          </div>
          {prev.issues.map((i) => (
            <div key={i.message} className={`issue ${i.level}`}>
              {i.message}
            </div>
          ))}
        </div>
      </div>
      <div className="modal-foot">
        <button onClick={close}>Abbrechen</button>
        <button className="primary" disabled={hasError} onClick={create} data-testid="wiz-create">
          Erstellen
        </button>
      </div>
    </Modal>
  );
}

function addCabinetSync(d: Project, p: CabinetParams, name: string, pos: Vec3, rot: number): string {
  return addCabinet(d, p, { name, position: pos, rotationZ: rot }).id;
}

/** Bodenaufbau: Lattung (Zuschnitt) und Dämmung dazwischen, aus der Fahrzeuggeometrie. */
function FloorBuildTable({ project }: { project: Project }) {
  const { geometry } = useVehicle();
  if (!geometry) return null;
  const cuts = battenCuts(project, geometry.solids);
  if (!cuts.length) return null;
  const mats = new Map(project.materials.map((m) => [m.id, m]));
  const rows = project.layers
    .filter((l) => l.enabled && l.zone === "floor" && l.battens)
    .map((l) => {
      const mine = geometry.solids.filter((x) => x.layerId === l.id && !x.proxy);
      const vol = (part: string) => mine.filter((x) => x.layerPart === part).reduce((a, x) => a + (x.size.x * x.size.y * x.size.z) / 1e9, 0);
      const area = mine.filter((x) => x.layerPart === "infill").reduce((a, x) => a + (x.size.x * x.size.y) / 1e6, 0);
      const cut = cuts.find((c) => c.layerLabel === l.label);
      return { l, cut, area, kgB: vol("batten") * (mats.get(l.battens!.materialId)?.density ?? 0), kgI: vol("infill") * (mats.get(l.materialId)?.density ?? 0) };
    });
  const lenText = (ls: number[]) => {
    const m = new Map<number, number>();
    for (const v of ls) m.set(v, (m.get(v) ?? 0) + 1);
    return [...m.entries()].map(([v, n]) => `${n} × ${fmtNum(v)}`).join(", ");
  };
  return (
    <>
      <h4>Bodenaufbau (Unterkonstruktion)</h4>
      <table className="bom" data-testid="bom-battens">
        <thead>
          <tr>
            <th>Teil</th>
            <th>Querschnitt</th>
            <th>Zuschnitt (Stück × Länge mm)</th>
            <th>Menge</th>
            <th>Gewicht*</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ l, cut, area, kgB, kgI }) => (
            <Fragment key={l.id}>
              <tr>
                <td>Latten {cut?.materialName}</td>
                <td>{fmtNum(l.thickness)} × {fmtNum(l.battens!.width)} mm</td>
                <td>{cut ? lenText(cut.lengths) : "–"}</td>
                <td>{cut ? `${fmtNum(cut.totalM, 1)} m (+10 % Verschnitt: ${fmtNum(cut.totalM * 1.1, 1)} m)` : "–"}</td>
                <td>{fmtNum(kgB, 1)} kg</td>
              </tr>
              <tr>
                <td>{mats.get(l.materialId)?.name ?? l.materialId} zwischen den Latten</td>
                <td>{fmtNum(l.thickness)} mm</td>
                <td>Felder passgenau zwischen den Latten</td>
                <td>{fmtNum(area, 2)} m²</td>
                <td>{fmtNum(kgI, 1)} kg</td>
              </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
      <p className="hint">Die Bodenschichten zählen im Dialog „Planung → Gewicht“ als Ausbauschichten mit (nicht im Gesamtgewicht Einbauten unten).</p>
    </>
  );
}

function ArmaflexTable({ project }: { project: Project }) {
  const { geometry } = useVehicle();
  const u = armaflexUsage(project, geometry);
  if (!u.rows.length) return null;
  return (
    <>
      <h4>Armaflex-Verbrauch</h4>
      <table className="bom" data-testid="armaflex-table">
        <thead>
          <tr>
            <th>Stärke</th>
            <th>Zuschnitte (aufgeklebt)</th>
            <th>Schichten (Ausbau)</th>
            <th>Gesamt</th>
            <th>Platten 2 × 1 m (Untergrenze)</th>
          </tr>
        </thead>
        <tbody>
          {u.rows.map((r) => (
            <tr key={r.thickness}>
              <td>{fmtNum(r.thickness, 0)} mm</td>
              <td>{r.pieces ? `${r.pieces} Stück · ${fmtNum(r.piecesM2, 2)} m²` : "–"}</td>
              <td>{r.layersM2 ? `${fmtNum(r.layersM2, 2)} m²` : "–"}</td>
              <td>
                <b>{fmtNum(r.totalM2, 2)} m²</b>
              </td>
              <td>{Math.ceil(r.totalM2 / 2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">Nettofläche ohne Verschnitt; für Zuschnitte zeigt „Planung → Zuschnitt“ die genaue Plattenzahl.</p>
    </>
  );
}

export function BomDialog() {
  const project = useStore((s) => s.project);
  const setUi = useStore((s) => s.setUi);
  const { measurements } = useVehicle();
  const bom = computeBom(project);
  const gvw = measurements.get("weight.gvw");
  const empty = measurements.get("weight.empty");
  const payload = gvw?.value != null && empty?.value != null ? gvw.value - empty.value : null;
  return (
    <Modal title="Stückliste & Materialbedarf" onClose={() => setUi({ dialog: null })} wide>
      <table className="bom" data-testid="bom-table">
        <thead>
          <tr>
            <th>Nr.</th>
            <th>Bezeichnung</th>
            <th>Länge</th>
            <th>Breite</th>
            <th>Stärke</th>
            <th>Material</th>
            <th>Anz.</th>
            <th>Kanten</th>
            <th>Zuschnitt</th>
            <th>Baugruppe</th>
            <th>Gewicht*</th>
          </tr>
        </thead>
        <tbody>
          {bom.rows.map((r) => (
            <tr key={r.partNos.join(",")} className={r.category !== "panel" ? "muted" : ""}>
              <td>{r.partNos.join(", ")}</td>
              <td>{r.name}</td>
              <td>{fmtNum(r.length, 1)}</td>
              <td>{fmtNum(r.width, 1)}</td>
              <td>{fmtNum(r.thickness, 1)}</td>
              <td>{r.materialName}</td>
              <td>{r.count}</td>
              <td>{r.edges}</td>
              <td>{r.shape}</td>
              <td>{r.assembly}</td>
              <td>{fmtNum(r.weightKgEstimated, 2)} kg</td>
            </tr>
          ))}
        </tbody>
      </table>
      {bom.fasteners.length > 0 && (
        <>
          <h4>Schrauben, Nieten &amp; Befestiger</h4>
          <table className="bom" data-testid="bom-fasteners">
            <thead>
              <tr>
                <th>Befestiger</th>
                <th>Norm / Bauform</th>
                <th>Ausführung</th>
                <th>Gesetzt</th>
                <th>Kaufen*</th>
                <th>Richtpreis*</th>
                <th>Sitzt in</th>
              </tr>
            </thead>
            <tbody>
              {bom.fasteners.map((f) => (
                <tr key={f.spec.id}>
                  <td>{f.spec.label}</td>
                  <td>{f.spec.norm}</td>
                  <td>{FINISH_LABEL[f.spec.finish]}</td>
                  <td>{f.count}</td>
                  <td>
                    {f.packs} × {f.spec.pack} Stk.
                  </td>
                  <td>{fmtNum(f.costEur, 2)} €</td>
                  <td>{f.where.join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint" data-testid="bom-fasteners-sum">
            {bom.fasteners.reduce((s, f) => s + f.count, 0)} Befestiger gesetzt · {fmtNum(bom.fasteners.reduce((s, f) => s + f.gramsTotal, 0) / 1000, 2)} kg · Packungen ca. {fmtNum(bom.fasteners.reduce((s, f) => s + f.costEur, 0), 2)} € (*Bedarf + 10 % Reserve auf volle Packungen, Richtpreise GESCHÄTZT).
          </p>
        </>
      )}
      <h4>Materialbedarf (Platten)</h4>
      <table className="bom">
        <thead>
          <tr>
            <th>Material</th>
            <th>Stärke</th>
            <th>Fläche</th>
            <th>Platten (Untergrenze)</th>
            <th>Kosten</th>
          </tr>
        </thead>
        <tbody>
          {bom.materialAreas.map((a) => (
            <tr key={`${a.materialName}${a.thickness}`}>
              <td>{a.materialName}</td>
              <td>{fmtNum(a.thickness)} mm</td>
              <td>{fmtNum(a.areaM2, 3)} m²</td>
              <td>{a.sheets ?? "–"}</td>
              <td>{a.cost != null ? `${fmtNum(a.cost)} €` : "kein Preis hinterlegt"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <FloorBuildTable project={project} />
      <ArmaflexTable project={project} />
      <p>
        <b>Gesamtgewicht Einbauten: {fmtNum(bom.totalWeightKgEstimated, 1)} kg (GESCHÄTZT)</b> – aus Volumen × Richtdichte, ohne Schrauben, Leim, Kantenmaterial und Beladung.
      </p>
      {(() => {
        const bought = project.nodes.filter((n) => n.type === "part" && n.modeOnly !== "day" && findProduct(n.productId)?.priceEur);
        if (bought.length === 0) return null;
        const sum = bought.reduce((s, n) => s + (findProduct((n as { productId?: string }).productId)!.priceEur ?? 0), 0);
        return (
          <p data-testid="bom-products-price">
            <b>Kaufteile mit Preisangabe: {fmtNum(sum)} €</b> ({bought.length} Stück, Richtpreise laut Quelle). Weitere Kosten (Holz, Dämmung, Elektrik-Kleinteile) stehen bei Presets im Reiter „Projekt“.
          </p>
        );
      })()}
      <p className={payload === null ? "hint" : ""}>
        {payload === null
          ? "Zuladungsprüfung nicht möglich: zulässige Gesamtmasse (F.2) und Leermasse (G) des konkreten Fahrzeugs sind UNBEKANNT. Bitte im Reiter „Fahrzeug“ → „Gewicht“ eintragen."
          : `Rechnerische Zuladung ${fmtNum(payload)} kg; Einbauten belegen ${fmtNum((bom.totalWeightKgEstimated / payload) * 100, 1)} %.${bom.totalWeightKgEstimated > payload ? " ACHTUNG: Zuladung überschritten." : ""}`}
      </p>
      <p className="hint">* Gewichte sind Schätzungen. Die Plattenanzahl ist eine reine Flächenrechnung ohne Verschnittoptimierung. VanForge ersetzt keine statische Berechnung oder technische Abnahme.</p>
      <div className="modal-foot">
        <button onClick={() => void actions.exportBomCsv()} data-testid="bom-csv">
          CSV exportieren
        </button>
        <button className="primary" onClick={() => setUi({ dialog: null })}>
          Schließen
        </button>
      </div>
    </Modal>
  );
}

export function AboutDialog() {
  const setUi = useStore((s) => s.setUi);
  return (
    <Modal title="Über VanForge 3D" onClose={() => setUi({ dialog: null })}>
      <p>
        <b>VanForge 3D {APP_VERSION}</b> – maßhaltige Camper-Ausbauplanung. Läuft vollständig offline; alle Fahrzeugdaten sind lokal gespeichert.
      </p>
      <h4>Koordinatensystem (mm)</h4>
      <ul>
        <li>X: Fahrzeugbreite, positiv nach rechts (Schiebetürseite), 0 = Fahrzeugmitte</li>
        <li>Y: Längsrichtung, positiv nach vorne, 0 = hintere Ladekante</li>
        <li>Z: Höhe, positiv nach oben, 0 = Laderaumboden (Blech)</li>
      </ul>
      <h4>Bedienung</h4>
      <ul>
        <li>Linke Maustaste ziehen: Kamera drehen · Rechte Maustaste auf leerer Fläche: Kamera verschieben · Mausrad: Zoom</li>
        <li>Möbel mit gedrückter <b>rechter</b> Maustaste ziehen = verschieben (mit <b>Strg</b> oder Umschalt: Höhe)</li>
        <li>Klick auf Möbel: Baugruppe · zweiter Klick: Einzelteil · Strg+Klick: Mehrfachauswahl</li>
        <li>Schublade mit der rechten Maustaste ziehen oder auf den Griff klicken</li>
        <li>Tastatur: Strg+Z/Y, Strg+S, Strg+D, Strg+G, Entf, G (Fokus), X (90° drehen), V/T (Verschieben/Drehen), B (Zeichnen), M (Messen), K (Kollisionsprüfung an/aus), N (Neues Bauteil), W/A/S/D/Q/E (Kamera), R/F (Zoom rein/raus), Esc</li>
      </ul>
      <h4>Farben im Fahrzeug</h4>
      <ul>
        <li>Grau: bestätigte bzw. abgeleitete Geometrie</li>
        <li>Orange: GESCHÄTZT/UNBEKANNT – vorläufig, bitte messen</li>
        <li>Grün transparent: Freihaltezonen von Türöffnungen</li>
      </ul>
      <p className="hint">Hinweis: VanForge ersetzt keine statische Berechnung, keine technische Abnahme und keine fachgerechte Elektro- oder Gasinstallation.</p>
    </Modal>
  );
}

/** Vorlagen für „+ Neues Bauteil“. Maße sind typische Beispielwerte – bitte an das eigene Gerät anpassen. */
export const PART_TYPES: { id: string; label: string; size: Vec3; materialId: string; kind: "solid" | "panel" | "cabinet" }[] = [
  { id: "fridge", label: "Kühlbox (Kompressor)", size: { x: 700, y: 400, z: 450 }, materialId: "plastic", kind: "solid" },
  { id: "power", label: "Powerstation", size: { x: 380, y: 260, z: 300 }, materialId: "plastic", kind: "solid" },
  { id: "battery", label: "Bordbatterie (LiFePO4)", size: { x: 330, y: 175, z: 220 }, materialId: "plastic", kind: "solid" },
  { id: "water", label: "Wassertank / Kanister", size: { x: 400, y: 250, z: 400 }, materialId: "plastic", kind: "solid" },
  { id: "toilet", label: "Toilette (Trenn-/Campingtoilette)", size: { x: 400, y: 430, z: 420 }, materialId: "plastic", kind: "solid" },
  { id: "stove", label: "Kocher", size: { x: 350, y: 300, z: 100 }, materialId: "steel", kind: "solid" },
  { id: "box", label: "Staubox / Kiste", size: { x: 600, y: 400, z: 300 }, materialId: "plastic", kind: "solid" },
  { id: "mattress", label: "Matratze / Polster", size: { x: 1200, y: 1900, z: 100 }, materialId: "upholstery", kind: "solid" },
  { id: "panel", label: "Holzplatte", size: { x: 600, y: 400, z: 15 }, materialId: "birch", kind: "panel" },
  { id: "cabinet", label: "Schrank mit Schubladen (Assistent)", size: { x: 600, y: 500, z: 450 }, materialId: "birch", kind: "cabinet" },
  { id: "drawer", label: "Eigener Auszug (Auszug-Editor)", size: { x: 600, y: 500, z: 450 }, materialId: "birch", kind: "cabinet" },
  { id: "free", label: "Frei (Quader)", size: { x: 300, y: 300, z: 300 }, materialId: "plastic", kind: "solid" },
];

export function NewPartDialog() {
  const setUi = useStore((s) => s.setUi);
  const materials = useStore((s) => s.project.materials);
  const usable = useVehicle().geometry?.usable;
  const [typeId, setTypeId] = useState(PART_TYPES[0]!.id);
  const type = PART_TYPES.find((t) => t.id === typeId)!;
  const [name, setName] = useState(type.label.replace(/ \(.*\)$/, ""));
  const [size, setSize] = useState<Vec3>(type.size);
  const [materialId, setMaterialId] = useState(type.materialId);
  const [place, setPlace] = useState<"center" | "left" | "right" | "rear">("center");
  const [productId, setProductId] = useState<string | null>(null);
  const product = findProduct(productId ?? undefined);
  const pickProduct = (id: string) => {
    const pr = findProduct(id)!;
    setProductId(id);
    setTypeId(pr.kind === "fridge" ? "fridge" : pr.kind === "power" ? "power" : "free");
    setName(`${pr.manufacturer} ${pr.model}`);
    setSize({ ...pr.size });
    setMaterialId("plastic");
  };
  const close = () => setUi({ dialog: null });
  const pickType = (id: string) => {
    const t = PART_TYPES.find((x) => x.id === id)!;
    setProductId(null);
    setTypeId(id);
    setName(t.label.replace(/ \(.*\)$/, ""));
    setSize(t.size);
    setMaterialId(t.materialId);
  };
  const create = () => {
    if (type.id === "drawer") {
      setUi({ dialog: "drawer", drawerEditorTarget: null, drawerEditorTemplate: null });
      return;
    }
    if (type.kind === "cabinet") {
      setUi({ dialog: "cabinet", cabinetPreset: "drawer1" });
      return;
    }
    const halfW = (usable?.clearWidthMax ?? 1500) / 2 - 10;
    const floor = usable?.finishedFloorZ ?? 0;
    let pos: Vec3 = { x: -size.x / 2, y: 1000, z: floor };
    if (place === "left") pos = { x: -halfW, y: 1000, z: floor };
    else if (place === "right") pos = { x: halfW - size.x, y: 1000, z: floor };
    else if (place === "rear") pos = { x: -size.x / 2, y: 20, z: floor };
    let id = "";
    useStore.getState().commit("Bauteil einfügen", (d) => {
      if (type.kind === "panel") {
        const axis = size.z <= size.x && size.z <= size.y ? "z" : size.x <= size.y ? "x" : "y";
        id = addPanel(d, { name, size, position: pos, materialId, thicknessAxis: axis }).id;
      } else id = addSolid(d, { name, size, position: pos, materialId, ...(productId ? { productId } : {}) }).id;
    });
    if (id) useStore.getState().select([id]);
    useStore.getState().toast("success", `„${name}“ eingefügt. Zum Verschieben mit der rechten Maustaste ziehen oder Pfeiltasten nutzen.`);
    close();
  };
  const invalid = size.x <= 0 || size.y <= 0 || size.z <= 0 || !name.trim();
  return (
    <Modal title="Neues Bauteil" onClose={close}>
      <div className="newpart">
        <div className="type-grid" role="listbox" aria-label="Bauteiltyp">
          {PART_TYPES.map((t) => (
            <button key={t.id} className={`type-card ${t.id === typeId && !productId ? "active-card" : ""}`} onClick={() => pickType(t.id)} data-testid={`np-type-${t.id}`}>
              {t.label}
            </button>
          ))}
        </div>
        <h4 className="np-head">Fertige Produkte (Herstellermaße)</h4>
        <div className="type-grid" role="listbox" aria-label="Fertige Produkte">
          {PRODUCTS.map((pr) => (
            <button key={pr.id} className={`type-card ${pr.id === productId ? "active-card" : ""}`} onClick={() => pickProduct(pr.id)} data-testid={`np-product-${pr.id}`}>
              {pr.manufacturer} {pr.model}
              <small>
                {PRODUCT_KIND_LABEL[pr.kind]} · {pr.spec}
              </small>
            </button>
          ))}
        </div>
        {product && (
          <p className="hint">
            Quelle: {product.source} – {product.status === "BESTAETIGT" ? "Herstellerangabe" : "nicht vom Hersteller bestätigt"}. {product.note ?? ""}
          </p>
        )}
        {type.kind === "cabinet" ? (
          <p className="hint">Möbel mit Schubladen werden im Möbel-Assistenten erstellt (Plattenstärke, Schubladen, Auszug, Kollisionsprüfung).</p>
        ) : (
          <div>
            <label className="field">
              <span className="field-label">Bezeichnung</span>
              <input className="text" value={name} onChange={(e) => setName(e.target.value)} data-testid="np-name" />
            </label>
            <NumberField label="Breite (X, quer)" value={size.x} min={1} onCommit={(v) => setSize((s) => ({ ...s, x: v }))} testId="np-x" />
            <NumberField label="Länge (Y, längs)" value={size.y} min={1} onCommit={(v) => setSize((s) => ({ ...s, y: v }))} testId="np-y" />
            <NumberField label="Höhe (Z)" value={size.z} min={1} onCommit={(v) => setSize((s) => ({ ...s, z: v }))} testId="np-z" />
            <label className="field">
              <span className="field-label">Material</span>
              <MaterialPicker materials={materials} value={materialId} onChange={setMaterialId} testId="np-material" />
            </label>
            <label className="field">
              <span className="field-label">Platzierung</span>
              <select value={place} onChange={(e) => setPlace(e.target.value as typeof place)}>
                <option value="center">Laderaummitte, auf dem Boden</option>
                <option value="left">An linker Wand</option>
                <option value="right">An rechter Wand</option>
                <option value="rear">Hinten an der Ladekante</option>
              </select>
            </label>
            {!product && <p className="hint">Vorgabemaße sind typische Beispielwerte. Bitte die Maße deines Geräts eintragen.</p>}
          </div>
        )}
      </div>
      <div className="modal-foot">
        <button onClick={close}>Abbrechen</button>
        <button className="primary" disabled={invalid} onClick={create} data-testid="np-create">
          {type.id === "drawer" ? "Zum Auszug-Editor" : type.kind === "cabinet" ? "Zum Möbel-Assistenten" : "Einfügen"}
        </button>
      </div>
    </Modal>
  );
}
