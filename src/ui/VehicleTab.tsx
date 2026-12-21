import { useState } from "react";
import { switchVehicle } from "../core/buildUps";
import { numberLocale, tr } from "../core/i18n";
import type { VerificationStatus } from "../core/model";
import { useVehicle } from "../state/derived";
import { forgetMyVehicle, loadMyVehicle, saveMyVehicle } from "../state/myVehicle";
import { useStore } from "../state/store";
import { getDefinition, VEHICLE_DEFINITIONS } from "../vehicle/resolve";
import { STATUS_LABEL } from "../vehicle/types";
import { askConfirm } from "./confirm";
import { NumberField, fmtNum } from "./NumberField";
import { VehicleModelPanel } from "./VehicleModelPanel";

function StatusBadge({ s }: { s: VerificationStatus }) {
  return <span className={`badge st-${s}`}>{STATUS_LABEL[s]}</span>;
}

/** Which vehicle the project is planned for: type, variant, own name, and "my vehicle" for new projects. */
function VehiclePicker() {
  const vehicle = useStore((s) => s.project.vehicle);
  const commit = useStore((s) => s.commit);
  const toast = useStore((s) => s.toast);
  const def = getDefinition(vehicle.definitionId);
  const [mine, setMine] = useState(() => loadMyVehicle() !== null);
  const pickType = async (id: string) => {
    if (id === vehicle.definitionId) return;
    const measured = Object.keys(vehicle.overrides).length;
    if (measured > 0 && !(await askConfirm(tr("Fahrzeugtyp wechseln? Deine {0} eingetragenen Werte gehören zum bisherigen Fahrzeug und werden entfernt. Rückgängig (Strg+Z) holt sie zurück.", measured)))) return;
    commit(tr("Fahrzeugtyp"), (d) => switchVehicle(d, id));
  };
  return (
    <div className="vehicle-pick">
      <label className="field">
        <span className="field-label">{tr("Fahrzeugtyp")}</span>
        <select value={vehicle.definitionId} onChange={(e) => void pickType(e.target.value)} data-testid="vehicle-type">
          {Object.values(VEHICLE_DEFINITIONS).map((d) => (
            <option key={d.id} value={d.id}>
              {tr(d.name)}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field-label">{def.layoutLibrary ? tr("Karosserielänge") : tr("Größenklasse")}</span>
        <select value={vehicle.variant} onChange={(e) => commit(tr("Variante"), (d) => switchVehicle(d, d.vehicle.definitionId, e.target.value))} data-testid="variant">
          {def.variants.map((v) => (
            <option key={v.id} value={v.id}>
              {tr(v.label)}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field-label">{tr("Eigener Name")}</span>
        <input
          className="text"
          value={vehicle.name ?? ""}
          placeholder={tr("z. B. Unser Bus")}
          maxLength={60}
          onChange={(e) =>
            commit(tr("Fahrzeugname"), (d) => {
              if (e.target.value) d.vehicle.name = e.target.value;
              else delete d.vehicle.name;
            })
          }
          data-testid="vehicle-name"
        />
      </label>
      <div className="my-vehicle">
        <button
          className="small"
          title={tr("Neue Projekte starten mit diesem Fahrzeug und deinen eingetragenen Maßen. Gespeichert nur auf diesem Gerät.")}
          onClick={() => {
            const ok = saveMyVehicle(vehicle);
            setMine(ok || mine);
            toast(ok ? "success" : "error", ok ? tr("Gemerkt: Neue Projekte starten mit diesem Fahrzeug.") : tr("Dieses Gerät erlaubt kein Speichern."));
          }}
          data-testid="my-vehicle-save"
        >
          {tr("Als mein Fahrzeug merken")}
        </button>
        {mine && (
          <button
            className="link-btn"
            onClick={() => {
              forgetMyVehicle();
              setMine(false);
            }}
            data-testid="my-vehicle-forget"
          >
            {tr("nicht mehr merken")}
          </button>
        )}
      </div>
    </div>
  );
}

export function VehicleTab() {
  const { def, measurements } = useVehicle();
  const title = useStore((s) => s.project.vehicle.name) || tr(def.name);
  const commit = useStore((s) => s.commit);
  const [filter, setFilter] = useState<"all" | "geo" | "open">("geo");
  const list = [...measurements.values()].filter((m) => (filter === "all" ? true : filter === "geo" ? m.usedInGeometry || m.unit === "kg" : m.status === "GESCHAETZT" || m.status === "UNBEKANNT"));
  const groups = [...new Set(list.map((m) => m.group))];
  const src = new Map(def.sources.map((s) => [s.id, s]));
  return (
    <div className="panel-body">
      <div className="veh-head">
        <strong>
          {title}
        </strong>
        {def.identification.hsn && (
        <div>
          {tr("HSN {0} / TSN {1}", def.identification.hsn, def.identification.tsn)} <StatusBadge s={def.identification.status} />
        </div>
        )}
        <p className="hint">{tr(def.identification.note)}</p>
        <VehiclePicker />
        <p className="hint">{tr("Schiebetür rechts · Trennwand entfernt · Koordinaten: {0}", tr(def.coordinateSystem))}</p>
      </div>
      <VehicleModelPanel />
      <div className="seg">
        <button className={filter === "geo" ? "active" : ""} onClick={() => setFilter("geo")}>{tr("Geometrie")}</button>
        <button className={filter === "open" ? "active" : ""} onClick={() => setFilter("open")}>{tr("Zu messen")}</button>
        <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>{tr("Alle")}</button>
      </div>
      <p className="hint">
        <b>{tr("Messassistent:")}</b> {tr("Wert am Fahrzeug messen und eintragen. Der Status wird auf GEMESSEN gesetzt, Geometrie und Kollisionsprüfung werden sofort neu berechnet.")}
      </p>
      {groups.map((g) => (
        <div key={g} className="meas-group">
          <h4>{tr(g)}</h4>
          {list
            .filter((m) => m.group === g)
            .map((m) => (
              <div key={m.key} className={`meas ${m.overridden ? "overridden" : ""}`} data-testid={`meas-${m.key}`}>
                <div className="meas-top">
                  <span className="meas-label">{tr(m.label)}</span>
                  <StatusBadge s={m.status} />
                </div>
                <div className="meas-row">
                  <NumberField
                    label=""
                    unit={m.unit}
                    value={m.value ?? 0}
                    min={0}
                    testId={`meas-input-${m.key}`}
                    onCommit={(v) =>
                      commit(tr("Kalibrierung {0}", m.key), (d) => {
                        d.vehicle.overrides[m.key] = { value: v, status: "GEMESSEN", verifiedAt: new Date().toISOString(), tolerance: 2, note: tr("Am Fahrzeug gemessen") };
                      })
                    }
                  />
                  {m.value === null && <span className="hint">{tr("kein Wert")}</span>}
                  {m.overridden && (
                    <button
                      className="small"
                      title={tr("Kalibrierung verwerfen und Ausgangswert verwenden")}
                      onClick={() =>
                        commit(tr("Kalibrierung zurücksetzen {0}", m.key), (d) => {
                          delete d.vehicle.overrides[m.key];
                        })
                      }
                    >
                      ↺
                    </button>
                  )}
                </div>
                <div className="meas-meta">
                  {m.range && <span>{tr("Herstellerspanne {0}–{1} {2}.", fmtNum(m.range[0]), fmtNum(m.range[1]), m.unit)} </span>}
                  {m.tolerance > 0 && <span>{tr("Unsicherheit ±{0} {1}.", fmtNum(m.tolerance), m.unit)} </span>}
                  {m.verifiedAt && <span>{tr("Gemessen {0}.", new Date(m.verifiedAt).toLocaleString(numberLocale()))} </span>}
                  {m.note && <span>{tr(m.note)} </span>}
                  {m.sourceIds.map((id) => {
                    const s = src.get(id);
                    return s ? (
                      <span key={id} className="src" title={tr("{0}, {1}, {2}; gilt für: {3}; geprüft {4}", tr(s.publisher), tr(s.version), tr(s.documentDate), tr(s.variantScope), s.checkedAt)}>
                        {tr("Quelle: {0} ({1})", tr(s.title), tr(s.documentDate))}
                      </span>
                    ) : null;
                  })}
                </div>
              </div>
            ))}
        </div>
      ))}
      <div className="meas-group">
        {def.sources.length > 0 && <h4>{tr("Quellen")}</h4>}
        {def.sources.map((s) => (
          <div key={s.id} className="source">
            <b>{tr(s.title)}</b> {tr("– {0}, {1}, {2}. Gilt für: {3}. Geprüft: {4}.", tr(s.publisher), tr(s.version), tr(s.documentDate), tr(s.variantScope), s.checkedAt)}
            {s.note && <> {tr(s.note)}</>}
            <div className="url">{s.url}</div>
          </div>
        ))}
        <h4>{tr("Offene Punkte")}</h4>
        <ul className="open-q">
          {def.openQuestions.map((q) => (
            <li key={q}>{tr(q)}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
