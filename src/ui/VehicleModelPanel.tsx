import { useMemo } from "react";
import { useStore, type DoorTargets, type VehicleModelPref, type VehicleZoneToggle } from "../state/store";
import { useVehicle } from "../state/derived";
import { useAssetStatus } from "../viewport/VehicleModel";
import { MODEL_TOGGLES } from "../vehicle/modelParts";
import { bodyModelOf, layerThickness } from "../vehicle/geometry";
import { contourFileOf, referenceContour, datumDistance, widthAtHeight } from "../vehicle/contour";
import spec from "../../assets/vehicles/proace-city-l2/v1.0/vehicle_spec.json";
import { variantOf } from "../vehicle/resolve";
import { numberLocale, tr } from "../core/i18n";

const fmt = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? "–" : Math.round(v).toLocaleString(numberLocale()));
const mm = (m: number) => Math.round(m * 1000);

const MODELS: { v: VehicleModelPref; label: string; title: string }[] = [
  { v: "browser", label: "Planung (schnell)", title: "Reduziertes Fahrzeugmodell ohne Außenhaut: Innenraum, Türen, Fahrerhaus. Standard für die Planung." },
  { v: "detailed", label: "Detail (mit Außenhaut)", title: "Vollständiges Fahrzeugmodell mit Außenhaut, Rädern und Dachträgern (ca. 1,1 Mio. Dreiecke)." },
  { v: "simple", label: "Vereinfacht (bisher)", title: "Das bisherige, aus Nennmaßen gebaute Fahrzeug." },
];

const DOORS: { key: keyof DoorTargets; label: string; hint: string }[] = [
  { key: "slide", label: "Schiebetür rechts", hint: "Modell: ca. 105 mm nach außen, 780 mm nach hinten (geschätzt)" },
  { key: "rearLeft", label: "Hecktür links (breit)", hint: "Modell: 95° (geschätzt)" },
  { key: "rearRight", label: "Hecktür rechts (schmal)", hint: "Modell: 95° (geschätzt)" },
];

const SLICE_HEIGHTS = [100, 250, 450, 600, 800, 1000];

/** What should be measured next on the real van (vehicle_spec.json measureNext, in German) */
const MEASURE_NEXT = [
  "Hintere Ladekante bis zu beiden Sitzlehnen in Fahrstellung",
  "Radkästen: Beginn/Ende ab Ladekante, größte Höhe, Innenkante und tatsächlicher Querschnitt",
  "Breite am Boden und auf 250, 350, 450, 600, 800 und 1.000 mm Höhe, an mehreren Stellen entlang der Länge",
  "Dachunterseite und Spriegelhöhen über den Bodensicken",
  "Türöffnungen, Ladekante, Scharnierlage und kompletter Bewegungsweg der Türen",
  "D-Säule, B-/C-Säule, obere Wandeinzüge und tatsächliche Schraubpunkte",
  "Freiräume an Kabeln und Zwangsentlüftung; Lage der Dachträger",
  "Geplanter Bodenaufbau, Wanddämmung und Verkleidungsstärken",
];

/** Vehicle reference model: display variant, collision model, component groups, doors, datums, free space. */
export function VehicleModelPanel() {
  const ui = useStore((s) => s.ui);
  const setUi = useStore((s) => s.setUi);
  const commit = useStore((s) => s.commit);
  const project = useStore((s) => s.project);
  const status = useAssetStatus();
  const { measurements, geometry } = useVehicle();
  const bodyModel = bodyModelOf(project);
  const wallT = layerThickness(project.layers, "wall");
  const contour = useMemo(() => geometry?.contour ?? referenceContour(project.vehicle, measurements), [project.vehicle, geometry, measurements]);
  const rows = useMemo(() => (contour ? SLICE_HEIGHTS.map((z) => widthAtHeight(contour, z, wallT)) : []), [contour, wallT]);
  const hidden = ui.hidden;
  const toggle = (k: VehicleZoneToggle) => setUi({ hidden: { ...hidden, [k]: !hidden[k] } });
  const setDoor = (k: keyof DoorTargets, v: number) => setUi({ doors: { ...ui.doors, [k]: v } });
  const ceilMax = contour ? Math.max(...contour.ceiling.flat().filter((v): v is number => v !== null)) : null;
  const wideMax = rows.length ? Math.max(...rows.map((r) => r.max ?? 0)) : null;
  const wh = contourFileOf(project.vehicle)?.wheelhouse;
  const hasModel = !!variantOf(project.vehicle).model;
  const N = spec.manufacturerNominal;
  const U = spec.userApproximate;
  return (
    <div className="veh-model" data-testid="vehicle-model-panel">
      <h4>{tr("Fahrzeugmodell")}</h4>
      {!hasModel && <p className="hint">{tr("Für diesen Fahrzeugtyp gibt es kein Detailmodell. Der Laderaum wird aus den Maßen unten gebaut und passt sich jedem gemessenen Wert an.")}</p>}
      {hasModel && <p className="hint warn-box">
        {tr("Rekonstruktion nach Fotos und Video – kein vermessener Scan, keine Hersteller-CAD-Daten. Konturen, Radkästen und Türbewegungen sind geschätzt. Vor Zuschnitt, Bohren oder Arbeiten an der Karosserie echte Maße und Schablonen nehmen und fachlich prüfen lassen. Montagelöcher im Modell sind nur angedeutet und keine Bohrpunkte.")}
      </p>}
      {hasModel && (<>
      <label className="field">
        <span className="field-label">{tr("Darstellung")}</span>
        <select value={ui.vehicleModel} onChange={(e) => setUi({ vehicleModel: e.target.value as VehicleModelPref })} data-testid="vehicle-model-select">
          {MODELS.map((m) => (
            <option key={m.v} value={m.v} title={tr(m.title)}>
              {tr(m.label)}
            </option>
          ))}
        </select>
      </label>
      <p className="hint" data-testid="vehicle-model-status">
        {status.status === "loading" && tr("Modell wird geladen …")}
        {status.status === "error" && <span className="err">{tr("Laden fehlgeschlagen: {0}. Es wird das vereinfachte Fahrzeug gezeigt.", status.error ?? "")}</span>}
        {status.status === "ready" && tr("{0}: {1} Dreiecke in {2} Teilen · Bild: {3} Draw Calls, {4} Bilder/s", status.variant === "detailed" ? tr("Detail") : tr("Planung"), fmt(status.triangles), fmt(status.meshes), fmt(status.drawCalls), fmt(status.fps))}
        {status.status === "off" && tr("Vereinfachtes Fahrzeug aus Nennmaßen.")}
      </p>

      <label className="field">
        <span className="field-label">{tr("Kollisionsmodell")}</span>
        <select
          value={bodyModel}
          disabled={!contour}
          onChange={(e) => commit(tr("Kollisionsmodell"), (d) => void (d.vehicle.bodyModel = e.target.value as "nominal" | "contour"))}
          data-testid="body-model-select"
        >
          <option value="contour">{tr("Fahrzeugkontur aus dem Modell (geschätzt)")}</option>
          <option value="nominal">{tr("Nennmaß-Quader (bisher)")}</option>
        </select>
      </label>
      <p className="hint">
        {bodyModel === "contour"
          ? tr("Wände, Säulen, Dach mit Spriegeln und Radkästen folgen dem Modell; Kabelbäume, Entlüftungen und Steuergerät sind Freihaltezonen. Gemessene Breiten (unten in „Karosserie“) verschieben die Kontur auf ihrer Höhe.")
          : tr("Wände als ebene Quader bei der maximalen Herstellerbreite (1.630 mm). Für vorhandene Ausbauten und Generator-Konzepte, die so geplant wurden.")}
      </p>
      </>)}

      <h4>{tr("Bauteilgruppen")}</h4>
      <div className="seg chips-wrap">
        {MODEL_TOGGLES.map((t) => (
          <button key={t.key} className={`chip ${!hidden[t.key] ? "active" : ""}`} onClick={() => toggle(t.key)} data-testid={`model-toggle-${t.key}`}>
            {tr(t.label)}
          </button>
        ))}
      </div>
      <p className="hint">{tr("Boden und Radkästen bleiben immer sichtbar. Ausblenden ist nur Darstellung: Wände und geschlossene Türen zählen weiter für die Kollisionsprüfung.")}</p>

      <h4>{tr("Türen")}</h4>
      {DOORS.map((d) => (
        <label key={d.key} className="vc-slider door-slider" title={tr(d.hint)}>
          <span>{tr(d.label)}</span>
          <input type="range" min={0} max={100} step={5} value={Math.round(ui.doors[d.key] * 100)} onChange={(e) => setDoor(d.key, Number(e.target.value) / 100)} data-testid={`door-${d.key}`} />
          <span className="vc-val">{Math.round(ui.doors[d.key] * 100)} %</span>
        </label>
      ))}
      <p className="hint">{tr("Öffnungswinkel und Schiebeweg sind geschätzt, keine Herstellerkinematik. Für die Kollisionsprüfung gilt eine Tür erst bei 100 % als offen: dann dürfen Auszüge (z. B. Heckküche) hinaus, sonst stoppt die geschlossene Tür.")}</p>

      <h4>{tr("Bezugspunkte und Einbauraum")}</h4>
      <label className="check">
        <input type="checkbox" checked={ui.showDatums} onChange={() => setUi({ showDatums: !ui.showDatums })} disabled={!contour} data-testid="show-datums" /> {tr("Bezugspunkte und Maßstabskontrolle einblenden")}
      </label>
      <label className="field">
        <span className="field-label">{tr("Einbauraum auf Höhe")}</span>
        <select value={ui.spaceSliceZ ?? ""} onChange={(e) => setUi({ spaceSliceZ: e.target.value === "" ? null : Number(e.target.value) })} disabled={!contour} data-testid="space-slice">
          <option value="">{tr("aus")}</option>
          {SLICE_HEIGHTS.map((z) => (
            <option key={z} value={z}>
              {tr("{0} mm", fmt(z))}
            </option>
          ))}
        </select>
      </label>
      {contour && wh && (
        <>
          <table className="width-table" data-testid="width-table">
            <thead>
              <tr>
                <th>{tr("Höhe")}</th>
                <th title={tr("Schmalste Stelle über die Laderaumlänge (Säulen eingeschlossen)")}>{tr("engste")}</th>
                <th title={tr("Typische Breite in den Wandfeldern (Median)")}>{tr("typisch")}</th>
                <th title={tr("Breiteste Stelle (Sicken/Einprägungen)")}>{tr("max.")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.z}>
                  <td>{fmt(r.z)}</td>
                  <td>{fmt(r.min)}</td>
                  <td>{fmt(r.typical)}</td>
                  <td>{fmt(r.max)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">{tr("Lichte Breite in mm zwischen den Seitenwänden, abzüglich {0} mm Wandaufbau je Seite. Zwischen den Radkästen gilt bis zu deren Oberkante die Radkastenbreite. Werte aus dem Modell: GESCHÄTZT.", fmt(wallT))}</p>

          <h4>{tr("Maße nach Herkunft")}</h4>
          <table className="width-table origin-table" data-testid="origin-table">
            <thead>
              <tr>
                <th />
                <th title={tr("Herstellerangabe Toyota (Modellreihe, nicht dieses Fahrzeug)")}>{tr("Nennmaß")}</th>
                <th title={tr("Grob mit dem Maßband gemessen")}>{tr("Näherung")}</th>
                <th title={tr("Aus dem Fahrzeugmodell abgegriffen, visuell geschätzt")}>{tr("Modell")}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{tr("zwischen den Radkästen")}</td>
                <td>{fmt(mm(N.wheelhouseClearWidth))}</td>
                <td>{fmt(mm(U.betweenWheelhouses))}</td>
                <td>{fmt(datumDistance(contour, "DATUM_WHEEL_CLEAR_LEFT", "DATUM_WHEEL_CLEAR_RIGHT"))}</td>
              </tr>
              <tr>
                <td>{tr("Laderaumbreite max.")}</td>
                <td>{fmt(mm(N.cargoMaxWidthOneSlidingDoor))}</td>
                <td title={tr("lokale nutzbare Breite, nicht die Gesamtbreite")}>{tr("{0} lokal", fmt(mm(U.localInteriorWidth)))}</td>
                <td>{fmt(wideMax)}</td>
              </tr>
              <tr>
                <td>{tr("Innenhöhe")}</td>
                <td>
                  {fmt(mm(N.cargoMaxHeightRange[0]!))}–{fmt(mm(N.cargoMaxHeightRange[1]!))}
                </td>
                <td>{fmt(mm(U.interiorHeight))}</td>
                <td>{fmt(ceilMax)}</td>
              </tr>
              <tr>
                <td>{tr("Laderaumlänge Boden")}</td>
                <td>{fmt(mm(N.cargoFloorLength))}</td>
                <td>–</td>
                <td>{fmt(datumDistance(contour, "DATUM_REAR_FLOOR_CENTER", "DATUM_CARGO_FRONT"))}</td>
              </tr>
              <tr>
                <td>{tr("Radkasten Länge / Höhe")}</td>
                <td>–</td>
                <td>–</td>
                <td>
                  {fmt(Math.max(wh.left.max.y, wh.right.max.y) - Math.min(wh.left.min.y, wh.right.min.y))} / {fmt(Math.max(wh.left.max.z, wh.right.max.z))}
                </td>
              </tr>
              <tr>
                <td>{tr("Hecköffnung unten / oben")}</td>
                <td>
                  {fmt(mm(N.rearDoorOpeningWidthLower))} / {fmt(mm(N.rearDoorOpeningWidthUpper))}
                </td>
                <td>–</td>
                <td>–</td>
              </tr>
            </tbody>
          </table>
          <p className="hint">{tr("Nennmaße sind Höchstwerte der Modellreihe und nicht überall gleichzeitig verfügbar. Gemessene Werte in den Feldern unten eintragen: sie haben Vorrang.")}</p>
        </>
      )}
      <h4>{tr("Als Nächstes nachmessen")}</h4>
      <ul className="open-q">
        {MEASURE_NEXT.map((q) => (
          <li key={q}>{tr(q)}</li>
        ))}
      </ul>
    </div>
  );
}
