import { useState } from "react";
import { computeBom } from "../core/bom";
import { defaultCabinetParams, generateCabinet } from "../core/generators";
import type { CabinetParams, Project, Vec3 } from "../core/model";
import { addCabinet } from "../core/project";
import { useStore } from "../state/store";
import { useVehicle } from "../state/derived";
import { actions } from "./actions";
import { CABINET_PRESETS } from "./LeftPanel";
import { NumberField, fmtNum } from "./NumberField";

function Modal({ title, children, onClose, wide }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean }) {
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
            <select value={p.materialId} onChange={(e) => up({ materialId: e.target.value, drawerMaterialId: e.target.value })}>
              {materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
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
              <td>{r.assembly}</td>
              <td>{fmtNum(r.weightKgEstimated, 2)} kg</td>
            </tr>
          ))}
        </tbody>
      </table>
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
      <p>
        <b>Gesamtgewicht Einbauten: {fmtNum(bom.totalWeightKgEstimated, 1)} kg (GESCHÄTZT)</b> – aus Volumen × Richtdichte, ohne Schrauben, Leim, Kantenmaterial und Beladung.
      </p>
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
        <b>VanForge 3D 0.1.0</b> – maßhaltige Camper-Ausbauplanung. Läuft vollständig offline; alle Fahrzeugdaten sind lokal gespeichert.
      </p>
      <h4>Koordinatensystem (mm)</h4>
      <ul>
        <li>X: Fahrzeugbreite, positiv nach rechts (Schiebetürseite), 0 = Fahrzeugmitte</li>
        <li>Y: Längsrichtung, positiv nach vorne, 0 = hintere Ladekante</li>
        <li>Z: Höhe, positiv nach oben, 0 = Laderaumboden (Blech)</li>
      </ul>
      <h4>Bedienung</h4>
      <ul>
        <li>Linke Maustaste ziehen: Kamera drehen · Rechte Maustaste: verschieben · Mausrad: Zoom</li>
        <li>Klick auf Möbel: Baugruppe · zweiter Klick: Einzelteil · Strg+Klick: Mehrfachauswahl</li>
        <li>Schublade mit der Maus ziehen oder auf den Griff klicken</li>
        <li>Tastatur: Strg+Z/Y, Strg+S, Strg+D, Strg+G, Entf, F (Fokus), W/E (Verschieben/Drehen), M (Messen), Esc</li>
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
