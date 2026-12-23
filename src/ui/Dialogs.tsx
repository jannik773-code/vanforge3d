import { armaflexUsage } from "../core/insulation";
import { Fragment, useEffect, useState } from "react";
import { battenCuts } from "../core/floorBuild";
import { computeBom } from "../core/bom";
import { FINISH_LABEL } from "../core/fasteners";
import { defaultCabinetParams, generateCabinet } from "../core/generators";
import type { CabinetParams, Project, Vec3 } from "../core/model";
import { APP_VERSION, addCabinet, addPanel, addSolid } from "../core/project";
import { PRODUCT_CATEGORIES, PRODUCT_KIND_LABEL, findProduct, productFacts, productLabel, productName, productsIn, type ProductCategoryId } from "../core/products";
import { useStore } from "../state/store";
import { useVehicle } from "../state/derived";
import { actions } from "./actions";
import { CABINET_PRESETS } from "./LeftPanel";
import { NumberField, fmtNum } from "./NumberField";
import { MaterialPicker } from "./MaterialPicker";
import { tr } from "../core/i18n";
import { LEGAL_TABS, type LegalTab } from "../core/legal";
import { solidArea, solidVolume } from "../vehicle/geometry";

export function Modal({ title, children, onClose, wide }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <div className={`modal ${wide ? "wide" : ""}`} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button onClick={onClose} title={tr("Schließen")}>✕</button>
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
    useStore.getState().commit(tr("Möbel erstellen"), (d) => {
      id = addCabinetSync(d, p, name, pos, rot);
    });
    if (id) useStore.getState().select([id]);
    close();
  };
  return (
    <Modal title={tr("Möbel-Assistent")} onClose={close}>
      <div className="wizard">
        <div>
          <label className="field">
            <span className="field-label">{tr("Bezeichnung")}</span>
            <input className="text" value={name} onChange={(e) => setName(e.target.value)} data-testid="wiz-name" />
          </label>
          <h4>{tr("Außenmaße")}</h4>
          <NumberField label={tr("Breite")} value={p.width} min={50} onCommit={(v) => up({ width: v })} testId="wiz-width" />
          <NumberField label={tr("Tiefe")} value={p.depth} min={50} onCommit={(v) => up({ depth: v })} testId="wiz-depth" />
          <NumberField label={tr("Höhe")} value={p.height} min={50} onCommit={(v) => up({ height: v })} testId="wiz-height" />
          <NumberField label={tr("Plattenstärke")} value={p.thickness} min={3} max={50} onCommit={(v) => up({ thickness: v })} testId="wiz-thickness" />
          <label className="field">
            <span className="field-label">{tr("Material")}</span>
            <MaterialPicker materials={materials} value={p.materialId} onChange={(id) => up({ materialId: id, drawerMaterialId: id })} />
          </label>
          <label className="field">
            <span className="field-label">{tr("Platzierung")}</span>
            <select value={side} onChange={(e) => setSide(e.target.value as typeof side)}>
              <option value="left">{tr("An linker Wand, Front zur Mitte")}</option>
              <option value="right">{tr("An rechter Wand, Front zur Mitte")}</option>
              <option value="rear">{tr("Am Heck, Front zur Hecktür")}</option>
              <option value="center">{tr("Fahrzeugmitte")}</option>
            </select>
          </label>
        </div>
        <div>
          <h4>{tr("Schubladen")}</h4>
          <NumberField label={tr("Anzahl")} unit={tr("Stk")} value={p.drawerCount} min={0} max={8} onCommit={(v) => up({ drawerCount: Math.round(v) })} testId="wiz-drawers" />
          <NumberField label={tr("Kastentiefe")} value={p.drawerDepth} min={50} onCommit={(v) => up({ drawerDepth: v })} testId="wiz-drawer-depth" />
          <NumberField label={tr("Zargenstärke")} value={p.drawerSideThickness} min={3} max={30} onCommit={(v) => up({ drawerSideThickness: v })} />
          <NumberField label={tr("Auszugslänge")} value={p.extension} min={0} max={2000} onCommit={(v) => up({ extension: v })} testId="wiz-extension" />
          <NumberField label={tr("Führungsspiel je Seite")} value={p.runnerClearance} min={0} max={50} step={0.5} onCommit={(v) => up({ runnerClearance: v })} />
          <label className="field">
            <span className="field-label">{tr("Führungstyp")}</span>
            <select value={p.slideType} disabled>
              <option value="telescopic-side">{tr("Seitlicher Teleskopauszug")}</option>
            </select>
          </label>
          <div className="derived">
            {tr("Innenmaß {0} × {1} × {2} mm", fmtNum(prev.derived.innerWidth), fmtNum(prev.derived.innerDepth), fmtNum(prev.derived.innerHeight))}
            {p.drawerCount > 0 && (
              <>
                <br />
                {tr("Schubladenkasten {0} × {1} × {2} mm, Front {3} mm hoch", fmtNum(prev.derived.drawerBoxWidth), fmtNum(prev.derived.drawerBoxDepth), fmtNum(prev.derived.drawerBoxHeight), fmtNum(prev.derived.frontHeight))}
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
        <button onClick={close}>{tr("Abbrechen")}</button>
        <button className="primary" disabled={hasError} onClick={create} data-testid="wiz-create">
          {tr("Erstellen")}
        </button>
      </div>
    </Modal>
  );
}

function addCabinetSync(d: Project, p: CabinetParams, name: string, pos: Vec3, rot: number): string {
  return addCabinet(d, p, { name, position: pos, rotationZ: rot }).id;
}

/** Substructure of floor and ceiling: battens (cut list) and the insulation in between, from the vehicle geometry. */
function FloorBuildTable({ project }: { project: Project }) {
  const { geometry } = useVehicle();
  if (!geometry) return null;
  const cuts = battenCuts(project, geometry.solids);
  if (!cuts.length) return null;
  const mats = new Map(project.materials.map((m) => [m.id, m]));
  const rows = project.layers
    .filter((l) => l.enabled && (l.zone === "floor" || l.zone === "ceiling") && l.battens)
    .map((l) => {
      const mine = geometry.solids.filter((x) => x.layerId === l.id && !x.proxy);
      const vol = (part: string) => mine.filter((x) => x.layerPart === part).reduce((a, x) => a + solidVolume(x) / 1e9, 0);
      const area = mine.filter((x) => x.layerPart === "infill").reduce((a, x) => a + solidArea(x) / 1e6, 0);
      const cut = cuts.find((c) => c.zone === l.zone && c.layerLabel === l.label);
      return { l, cut, area, kgB: vol("batten") * (mats.get(l.battens!.materialId)?.density ?? 0), kgI: vol("infill") * (mats.get(l.materialId)?.density ?? 0) };
    });
  const lenText = (ls: number[]) => {
    const m = new Map<number, number>();
    for (const v of ls) m.set(v, (m.get(v) ?? 0) + 1);
    return [...m.entries()].map(([v, n]) => `${n} × ${fmtNum(v)}`).join(", ");
  };
  return (
    <>
      <h4>{tr("Unterkonstruktion (Boden und Decke)")}</h4>
      <table className="bom" data-testid="bom-battens">
        <thead>
          <tr>
            <th>{tr("Teil")}</th>
            <th>{tr("Querschnitt")}</th>
            <th>{tr("Zuschnitt (Stück × Länge mm)")}</th>
            <th>{tr("Menge")}</th>
            <th>{tr("Gewicht*")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ l, cut, area, kgB, kgI }) => (
            <Fragment key={l.id}>
              <tr>
                <td>{l.zone === "ceiling" ? tr("Dachlatten {0}", cut?.materialName) : tr("Latten {0}", cut?.materialName)}</td>
                <td>{tr("{0} × {1} mm", fmtNum(l.thickness), fmtNum(l.battens!.width))}</td>
                <td>{cut ? lenText(cut.lengths) : "–"}</td>
                <td>{cut ? tr("{0} m (+10 % Verschnitt: {1} m)", fmtNum(cut.totalM, 1), fmtNum(cut.totalM * 1.1, 1)) : "–"}</td>
                <td>{fmtNum(kgB, 1)} kg</td>
              </tr>
              <tr>
                <td>{tr("{0} zwischen den Latten", mats.get(l.materialId)?.name ?? l.materialId)}</td>
                <td>{fmtNum(l.thickness)} mm</td>
                <td>{tr("Felder passgenau zwischen den Latten")}</td>
                <td>{fmtNum(area, 2)} m²</td>
                <td>{fmtNum(kgI, 1)} kg</td>
              </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
      <p className="hint">{tr("Die Schichten zählen im Dialog „Planung → Gewicht“ als Ausbauschichten mit (nicht im Gesamtgewicht Einbauten unten).")}</p>
    </>
  );
}

function ArmaflexTable({ project }: { project: Project }) {
  const { geometry } = useVehicle();
  const u = armaflexUsage(project, geometry);
  if (!u.rows.length) return null;
  return (
    <>
      <h4>{tr("Armaflex-Verbrauch")}</h4>
      <table className="bom" data-testid="armaflex-table">
        <thead>
          <tr>
            <th>{tr("Stärke")}</th>
            <th>{tr("Zuschnitte (aufgeklebt)")}</th>
            <th>{tr("Schichten (Ausbau)")}</th>
            <th>{tr("Gesamt")}</th>
            <th>{tr("Platten 2 × 1 m (Untergrenze)")}</th>
          </tr>
        </thead>
        <tbody>
          {u.rows.map((r) => (
            <tr key={r.thickness}>
              <td>{fmtNum(r.thickness, 0)} mm</td>
              <td>{r.pieces ? tr("{0} Stück · {1} m²", r.pieces, fmtNum(r.piecesM2, 2)) : "–"}</td>
              <td>{r.layersM2 ? `${fmtNum(r.layersM2, 2)} m²` : "–"}</td>
              <td>
                <b>{fmtNum(r.totalM2, 2)} m²</b>
              </td>
              <td>{Math.ceil(r.totalM2 / 2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">{tr("Nettofläche ohne Verschnitt; für Zuschnitte zeigt „Planung → Zuschnitt“ die genaue Plattenzahl.")}</p>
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
    <Modal title={tr("Stückliste & Materialbedarf")} onClose={() => setUi({ dialog: null })} wide>
      <table className="bom" data-testid="bom-table">
        <thead>
          <tr>
            <th>{tr("Nr.")}</th>
            <th>{tr("Bezeichnung")}</th>
            <th>{tr("Länge")}</th>
            <th>{tr("Breite")}</th>
            <th>{tr("Stärke")}</th>
            <th>{tr("Material")}</th>
            <th>{tr("Anz.")}</th>
            <th>{tr("Kanten")}</th>
            <th>{tr("Zuschnitt")}</th>
            <th>{tr("Baugruppe")}</th>
            <th>{tr("Gewicht*")}</th>
          </tr>
        </thead>
        <tbody>
          {bom.rows.map((r) => (
            <tr key={r.partNos.join(",")} className={r.category !== "panel" ? "muted" : ""}>
              <td>{r.partNos.join(", ")}</td>
              <td>{tr(r.name)}</td>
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
          <h4>{tr("Schrauben, Nieten & Befestiger")}</h4>
          <table className="bom" data-testid="bom-fasteners">
            <thead>
              <tr>
                <th>{tr("Befestiger")}</th>
                <th>{tr("Norm / Bauform")}</th>
                <th>{tr("Ausführung")}</th>
                <th>{tr("Gesetzt")}</th>
                <th>{tr("Kaufen*")}</th>
                <th>{tr("Richtpreis*")}</th>
                <th>{tr("Sitzt in")}</th>
              </tr>
            </thead>
            <tbody>
              {bom.fasteners.map((f) => (
                <tr key={f.spec.id}>
                  <td>{tr(f.spec.label)}</td>
                  <td>{f.spec.norm}</td>
                  <td>{FINISH_LABEL[f.spec.finish]}</td>
                  <td>{f.count}</td>
                  <td>
                    {tr("{0} × {1} Stk.", f.packs, f.spec.pack)}
                  </td>
                  <td>{fmtNum(f.costEur, 2)} €</td>
                  <td>{f.where.join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint" data-testid="bom-fasteners-sum">
            {bom.fasteners.reduce((s, f) => s + f.count, 0)} {tr("Befestiger gesetzt ·")} {fmtNum(bom.fasteners.reduce((s, f) => s + f.gramsTotal, 0) / 1000, 2)} {tr("kg · Packungen ca.")} {fmtNum(bom.fasteners.reduce((s, f) => s + f.costEur, 0), 2)} {tr("€ (*Bedarf + 10 % Reserve auf volle Packungen, Richtpreise GESCHÄTZT).")}
          </p>
        </>
      )}
      <h4>{tr("Materialbedarf (Platten)")}</h4>
      <table className="bom">
        <thead>
          <tr>
            <th>{tr("Material")}</th>
            <th>{tr("Stärke")}</th>
            <th>{tr("Fläche")}</th>
            <th>{tr("Platten (Untergrenze)")}</th>
            <th>{tr("Kosten")}</th>
          </tr>
        </thead>
        <tbody>
          {bom.materialAreas.map((a) => (
            <tr key={`${a.materialName}${a.thickness}`}>
              <td>{a.materialName}</td>
              <td>{fmtNum(a.thickness)} mm</td>
              <td>{fmtNum(a.areaM2, 3)} m²</td>
              <td>{a.sheets ?? "–"}</td>
              <td>{a.cost != null ? `${fmtNum(a.cost)} €` : tr("kein Preis hinterlegt")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <FloorBuildTable project={project} />
      <ArmaflexTable project={project} />
      <p>
        <b>{tr("Gesamtgewicht Einbauten: {0} kg (GESCHÄTZT)", fmtNum(bom.totalWeightKgEstimated, 1))}</b> {tr("– aus Volumen × Richtdichte, ohne Schrauben, Leim, Kantenmaterial und Beladung.")}
      </p>
      {(() => {
        const bought = project.nodes.filter((n) => n.type === "part" && n.modeOnly !== "day" && findProduct(n.productId)?.priceEur);
        if (bought.length === 0) return null;
        const sum = bought.reduce((s, n) => s + (findProduct((n as { productId?: string }).productId)!.priceEur ?? 0), 0);
        return (
          <p data-testid="bom-products-price">
            <b>{tr("Kaufteile mit Preisangabe: {0} €", fmtNum(sum))}</b> {tr("({0} Stück, Richtpreise laut Quelle). Weitere Kosten (Holz, Dämmung, Elektrik-Kleinteile) stehen bei Generator-Konzepten im Reiter „Projekt“.", bought.length)}
          </p>
        );
      })()}
      <p className={payload === null ? "hint" : ""}>
        {payload === null
          ? tr("Zuladungsprüfung nicht möglich: zulässige Gesamtmasse (F.2) und Leermasse (G) des konkreten Fahrzeugs sind UNBEKANNT. Bitte im Reiter „Fahrzeug“ → „Gewicht“ eintragen.")
          : tr("Rechnerische Zuladung {0} kg; Einbauten belegen {1} %.{2}", fmtNum(payload), fmtNum((bom.totalWeightKgEstimated / payload) * 100, 1), bom.totalWeightKgEstimated > payload ? tr(" ACHTUNG: Zuladung überschritten.") : "")}
      </p>
      <p className="hint">{tr("* Gewichte sind Schätzungen. Die Plattenanzahl ist eine reine Flächenrechnung ohne Verschnittoptimierung. VanForge ersetzt keine statische Berechnung oder technische Abnahme.")}</p>
      <div className="modal-foot">
        <button onClick={() => void actions.exportBomCsv()} data-testid="bom-csv">
          {tr("CSV exportieren")}
        </button>
        <button className="primary" onClick={() => setUi({ dialog: null })}>
          {tr("Schließen")}
        </button>
      </div>
    </Modal>
  );
}

const LEGAL_TAB_LABEL: Record<LegalTab, string> = {
  impressum: tr("Impressum"),
  datenschutz: tr("Datenschutz"),
  nutzung: tr("Nutzung & Haftung"),
  lizenzen: tr("Lizenzen"),
};

export function AboutDialog() {
  const setUi = useStore((s) => s.setUi);
  return (
    <Modal title={tr("Über VanForge 3D")} onClose={() => setUi({ dialog: null })}>
      <p>
        <b>{tr("VanForge 3D {0}", APP_VERSION)}</b> {tr("– maßhaltige Camper-Ausbauplanung. Läuft vollständig offline; alle Fahrzeugdaten sind lokal gespeichert.")}
      </p>
      <h4>{tr("Koordinatensystem (mm)")}</h4>
      <ul>
        <li>{tr("X: Fahrzeugbreite, positiv nach rechts (Schiebetürseite), 0 = Fahrzeugmitte")}</li>
        <li>{tr("Y: Längsrichtung, positiv nach vorne, 0 = hintere Ladekante")}</li>
        <li>{tr("Z: Höhe, positiv nach oben, 0 = Laderaumboden (Blech)")}</li>
      </ul>
      <h4>{tr("Bedienung")}</h4>
      <ul>
        <li>{tr("Linke Maustaste ziehen: Kamera drehen · Rechte Maustaste auf leerer Fläche: Kamera verschieben · Mausrad: Zoom")}</li>
        <li>{tr("Möbel mit gedrückter")} <b>rechter</b> {tr("Maustaste ziehen = verschieben (mit")} <b>{tr("Strg")}</b> {tr("oder Umschalt: Höhe)")}</li>
        <li>{tr("Klick auf Möbel: Baugruppe · zweiter Klick: Einzelteil · Strg+Klick: Mehrfachauswahl")}</li>
        <li>{tr("Schublade mit der rechten Maustaste ziehen oder auf den Griff klicken")}</li>
        <li>{tr("Tastatur: Strg+Z/Y, Strg+S, Strg+D, Strg+G, Entf, G (Fokus), X (90° drehen), V/T (Verschieben/Drehen), B (Zeichnen), M (Messen), K (Kollisionsprüfung an/aus), N (Neues Bauteil), W/A/S/D/Q/E (Kamera), R/F (Zoom rein/raus), Esc")}</li>
      </ul>
      <h4>{tr("Farben im Fahrzeug")}</h4>
      <ul>
        <li>{tr("Grau: bestätigte bzw. abgeleitete Geometrie")}</li>
        <li>{tr("Orange: GESCHÄTZT/UNBEKANNT – vorläufig, bitte messen")}</li>
        <li>{tr("Grün transparent: Freihaltezonen von Türöffnungen")}</li>
      </ul>
      <p className="hint">{tr("Hinweis: VanForge ersetzt keine statische Berechnung, keine technische Abnahme und keine fachgerechte Elektro- oder Gasinstallation.")}</p>
      <h4>{tr("Rechtliches")}</h4>
      <div className="row legal-about">
        {LEGAL_TABS.map((k) => (
          <button key={k} onClick={() => setUi({ dialog: "legal", legalTab: k })} data-testid={`about-legal-${k}`}>
            {LEGAL_TAB_LABEL[k]}
          </button>
        ))}
      </div>
    </Modal>
  );
}

type PartCategoryId = "general" | ProductCategoryId;

/** Templates of the "new part" dialog. Sizes are typical examples; the dialog asks for the user's own dimensions. */
export const PART_TYPES: { id: string; category: PartCategoryId; label: string; size: Vec3; materialId: string; kind: "solid" | "panel" | "cabinet" }[] = [
  { id: "box", category: "general", label: tr("Staubox / Kiste"), size: { x: 600, y: 400, z: 300 }, materialId: "plastic", kind: "solid" },
  { id: "panel", category: "general", label: tr("Holzplatte"), size: { x: 600, y: 400, z: 15 }, materialId: "birch", kind: "panel" },
  { id: "cabinet", category: "general", label: tr("Schrank mit Schubladen (Assistent)"), size: { x: 600, y: 500, z: 450 }, materialId: "birch", kind: "cabinet" },
  { id: "drawer", category: "general", label: tr("Eigener Auszug (Auszug-Editor)"), size: { x: 600, y: 500, z: 450 }, materialId: "birch", kind: "cabinet" },
  { id: "mattress", category: "general", label: tr("Matratze / Polster"), size: { x: 1200, y: 1900, z: 100 }, materialId: "upholstery", kind: "solid" },
  { id: "toilet", category: "general", label: tr("Toilette (Trenn-/Campingtoilette)"), size: { x: 400, y: 430, z: 420 }, materialId: "plastic", kind: "solid" },
  { id: "free", category: "general", label: tr("Frei (Quader)"), size: { x: 300, y: 300, z: 300 }, materialId: "plastic", kind: "solid" },
  { id: "power", category: "electrics", label: tr("Powerstation"), size: { x: 380, y: 260, z: 300 }, materialId: "plastic", kind: "solid" },
  { id: "battery", category: "electrics", label: tr("Bordbatterie (LiFePO4)"), size: { x: 330, y: 175, z: 220 }, materialId: "plastic", kind: "solid" },
  { id: "fridge", category: "cooling", label: tr("Kühlbox (Kompressor)"), size: { x: 700, y: 400, z: 450 }, materialId: "plastic", kind: "solid" },
  { id: "stove", category: "kitchen", label: tr("Kocher"), size: { x: 350, y: 300, z: 100 }, materialId: "steel", kind: "solid" },
  { id: "sink", category: "kitchen", label: tr("Spüle"), size: { x: 350, y: 320, z: 150 }, materialId: "stainless", kind: "solid" },
  { id: "water", category: "water", label: tr("Wassertank / Kanister"), size: { x: 400, y: 250, z: 400 }, materialId: "plastic", kind: "solid" },
  { id: "window", category: "openings", label: tr("Fenster"), size: { x: 500, y: 40, z: 350 }, materialId: "plastic", kind: "solid" },
  { id: "vent", category: "openings", label: tr("Dachhaube"), size: { x: 450, y: 450, z: 150 }, materialId: "plastic", kind: "solid" },
];

const PART_CATEGORIES: { id: PartCategoryId; label: string }[] = [{ id: "general", label: tr("Allgemein") }, ...PRODUCT_CATEGORIES];

export function NewPartDialog() {
  const setUi = useStore((s) => s.setUi);
  const materials = useStore((s) => s.project.materials);
  const usable = useVehicle().geometry?.usable;
  const [category, setCategory] = useState<PartCategoryId>(() => useStore.getState().ui.newPartCategory ?? "general");
  const types = PART_TYPES.filter((t) => t.category === category);
  const products = category === "general" ? [] : productsIn(category);
  const [typeId, setTypeId] = useState(types[0]!.id);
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
    setTypeId("free");
    setName(productName(pr));
    setSize({ ...pr.size });
    setMaterialId("plastic");
  };
  // The requested category only applies to this opening
  useEffect(() => setUi({ newPartCategory: null }), [setUi]);
  const close = () => setUi({ dialog: null });
  const pickCategory = (id: PartCategoryId) => {
    setCategory(id);
    pickType(PART_TYPES.find((t) => t.category === id)!.id);
  };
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
    useStore.getState().commit(tr("Bauteil einfügen"), (d) => {
      if (type.kind === "panel") {
        const axis = size.z <= size.x && size.z <= size.y ? "z" : size.x <= size.y ? "x" : "y";
        id = addPanel(d, { name, size, position: pos, materialId, thicknessAxis: axis }).id;
      } else id = addSolid(d, { name, size, position: pos, materialId, ...(productId ? { productId } : {}) }).id;
    });
    if (id) useStore.getState().select([id]);
    useStore.getState().toast("success", tr("„{0}“ eingefügt. Zum Verschieben mit der rechten Maustaste ziehen oder Pfeiltasten nutzen.", name));
    close();
  };
  const invalid = size.x <= 0 || size.y <= 0 || size.z <= 0 || !name.trim();
  return (
    <Modal title={tr("Neues Bauteil")} onClose={close}>
      <div className="newpart">
        <div className="seg np-cats" role="tablist" aria-label={tr("Bauteiltyp")}>
          {PART_CATEGORIES.map((c) => (
            <button key={c.id} role="tab" aria-selected={c.id === category} className={c.id === category ? "active" : ""} onClick={() => pickCategory(c.id)} data-testid={`np-cat-${c.id}`}>
              {c.label}
            </button>
          ))}
        </div>
        {products.length > 0 && <h4 className="np-head">{tr("Fertige Produkte")}</h4>}
        {products.length > 0 && (
          <div className="type-grid products" role="listbox" aria-label={tr("Fertige Produkte")}>
            {products.map((pr) => (
              <button key={pr.id} className={`type-card ${pr.id === productId ? "active-card" : ""}`} onClick={() => pickProduct(pr.id)} title={pr.spec} data-testid={`np-product-${pr.id}`}>
                {productLabel(pr)}
                <small>
                  {PRODUCT_KIND_LABEL[pr.kind]} · {productFacts(pr)}
                </small>
              </button>
            ))}
          </div>
        )}
        {products.length > 0 && <h4 className="np-head">{tr("Eigene Maße")}</h4>}
        <div className="type-grid" role="listbox" aria-label={tr("Eigene Maße")}>
          {types.map((t) => (
            <button key={t.id} className={`type-card ${t.id === typeId && !productId ? "active-card" : ""}`} onClick={() => pickType(t.id)} data-testid={`np-type-${t.id}`}>
              {tr(t.label)}
            </button>
          ))}
        </div>
        {product && (
          <p className="hint">
            {tr("Quelle: {0} – {1}. {2}", product.source, product.status === "BESTAETIGT" ? tr("Herstellerangabe") : tr("nicht vom Hersteller bestätigt"), product.note ?? "")}
          </p>
        )}
        {type.kind === "cabinet" ? (
          <p className="hint">{tr("Möbel mit Schubladen werden im Möbel-Assistenten erstellt (Plattenstärke, Schubladen, Auszug, Kollisionsprüfung).")}</p>
        ) : (
          <div>
            <label className="field">
              <span className="field-label">{tr("Bezeichnung")}</span>
              <input className="text" value={name} onChange={(e) => setName(e.target.value)} data-testid="np-name" />
            </label>
            <NumberField label={tr("Breite (X, quer)")} value={size.x} min={1} onCommit={(v) => setSize((s) => ({ ...s, x: v }))} testId="np-x" />
            <NumberField label={tr("Länge (Y, längs)")} value={size.y} min={1} onCommit={(v) => setSize((s) => ({ ...s, y: v }))} testId="np-y" />
            <NumberField label={tr("Höhe (Z)")} value={size.z} min={1} onCommit={(v) => setSize((s) => ({ ...s, z: v }))} testId="np-z" />
            <label className="field">
              <span className="field-label">{tr("Material")}</span>
              <MaterialPicker materials={materials} value={materialId} onChange={setMaterialId} testId="np-material" />
            </label>
            <label className="field">
              <span className="field-label">{tr("Platzierung")}</span>
              <select value={place} onChange={(e) => setPlace(e.target.value as typeof place)}>
                <option value="center">{tr("Laderaummitte, auf dem Boden")}</option>
                <option value="left">{tr("An linker Wand")}</option>
                <option value="right">{tr("An rechter Wand")}</option>
                <option value="rear">{tr("Hinten an der Ladekante")}</option>
              </select>
            </label>
            {!product && <p className="hint">{tr("Vorgabemaße sind typische Beispielwerte. Bitte die Maße deines Geräts eintragen.")}</p>}
          </div>
        )}
      </div>
      <div className="modal-foot">
        <button onClick={close}>{tr("Abbrechen")}</button>
        <button className="primary" disabled={invalid} onClick={create} data-testid="np-create">
          {type.id === "drawer" ? tr("Zum Auszug-Editor") : type.kind === "cabinet" ? tr("Zum Möbel-Assistenten") : tr("Einfügen")}
        </button>
      </div>
    </Modal>
  );
}
