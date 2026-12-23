import { useState } from "react";
import { addLayer, applyBuildUp, buildUpsFor, moveLayer, type Zone } from "../core/buildUps";
import { ensureFloorSupport, relabelBattens } from "../core/floorBuild";
import { tr } from "../core/i18n";
import { ZONE_CATEGORIES } from "../core/materials";
import type { BuildLayer, Material, Project } from "../core/model";
import { useVehicle } from "../state/derived";
import { useStore } from "../state/store";
import { battenDirection, DEFAULT_BATTENS, layerThickness } from "../vehicle/geometry";
import { buildUpSizes } from "../vehicle/resolve";
import { NumberField, fmtNum } from "./NumberField";

const ZONES: { zone: Zone; label: string }[] = [
  { zone: "floor", label: tr("Boden") },
  { zone: "wall", label: tr("Wände") },
  { zone: "ceiling", label: tr("Decke") },
  { zone: "wheelarch", label: tr("Radkästen") },
];

const canHaveBattens = (l: BuildLayer, mat: Material | undefined) => (l.zone === "floor" || l.zone === "ceiling") && l.materialId !== "alubutyl" && (!!l.battens || mat?.kind === "foam");

/** Materials that make sense for a layer of the zone, grouped by category; the current one is always listed. */
function MaterialSelect({ zone, value, materials, onPick, testId }: { zone: Zone; value: string; materials: Material[]; onPick: (id: string) => void; testId: string }) {
  const cats = ["Dämmung", ...ZONE_CATEGORIES[zone]];
  const listed = materials.filter((m) => m.category !== undefined && cats.includes(m.category));
  const own = materials.filter((m) => !m.builtin && !listed.includes(m));
  const current = materials.find((m) => m.id === value);
  return (
    <label className="field">
      <span className="field-label">{tr("Material")}</span>
      <select value={value} onChange={(e) => onPick(e.target.value)} data-testid={testId}>
        {current && !listed.includes(current) && !own.includes(current) && <option value={current.id}>{tr(current.name)}</option>}
        {own.length > 0 && (
          <optgroup label={tr("Eigene Materialien")}>
            {own.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </optgroup>
        )}
        {cats.map((c) => {
          const ms = listed.filter((m) => m.category === c);
          return ms.length ? (
            <optgroup key={c} label={tr(c)}>
              {ms.map((m) => (
                <option key={m.id} value={m.id}>
                  {tr(m.name)}
                </option>
              ))}
            </optgroup>
          ) : null;
        })}
      </select>
    </label>
  );
}

/** Commits a change to one layer, found by id */
function useLayerEdit(id: string) {
  const commit = useStore((s) => s.commit);
  return (label: string, fn: (l: BuildLayer, d: Project) => void) =>
    commit(label, (d) => {
      const l = d.layers.find((x) => x.id === id);
      if (l) fn(l, d);
    });
}

function LayerDetails({ l, first, last, materials }: { l: BuildLayer; first: boolean; last: boolean; materials: Material[] }) {
  const commit = useStore((s) => s.commit);
  const edit = useLayerEdit(l.id);
  const mat = materials.find((m) => m.id === l.materialId);
  return (
    <div className="layer-details" data-testid={`layer-details-${l.id}`}>
      <label className="field">
        <span className="field-label">{tr("Bezeichnung")}</span>
        <input className="text" value={tr(l.label)} onChange={(e) => edit(tr("Schicht umbenennen"), (x) => void (x.label = e.target.value))} data-testid={`layer-name-${l.id}`} />
      </label>
      <MaterialSelect
        zone={l.zone}
        value={l.materialId}
        materials={materials}
        onPick={(id) =>
          edit(tr("Schicht: Material"), (x, d) => {
            x.materialId = id;
            relabelBattens(x, d.materials);
          })
        }
        testId={`layer-mat-${l.id}`}
      />
      {canHaveBattens(l, mat) && (
        <label className="chk">
          <input
            type="checkbox"
            checked={!!l.battens}
            onChange={() =>
              edit(tr("Lattung"), (x, d) => {
                x.battens = x.battens ? null : { ...DEFAULT_BATTENS };
                relabelBattens(x, d.materials);
              })
            }
            data-testid={`battens-toggle-${l.id}`}
          />
          <span>{tr("einzelne Latten, Dämmung dazwischen")}</span>
        </label>
      )}
      {l.battens && (
        <>
          <NumberField
            label={tr("Lattenbreite")}
            value={l.battens.width}
            min={10}
            max={200}
            onCommit={(v) =>
              edit(tr("Lattenbreite"), (x, d) => {
                x.battens = { ...x.battens!, width: v };
                relabelBattens(x, d.materials);
              })
            }
            testId={`battens-width-${l.id}`}
          />
          <NumberField label={tr("Achsabstand max.")} value={l.battens.spacing} min={100} max={1200} onCommit={(v) => edit(tr("Lattenabstand"), (x) => void (x.battens = { ...x.battens!, spacing: v }))} testId={`battens-spacing-${l.id}`} />
          <div className="mat-current-row mat-dir" role="group" aria-label={tr("Lattenrichtung")}>
            <span className="field-label">{tr("Latten")}</span>
            {(
              [
                ["cross", "↔ quer"],
                ["length", "↕ längs"],
              ] as const
            ).map(([k, t]) => (
              <button key={k} className={`small ${battenDirection(l) === k ? "active" : ""}`} onClick={() => edit(tr("Lattenrichtung"), (x) => void (x.direction = k))} data-testid={`battens-dir-${k}-${l.id}`}>
                {tr(t)}
              </button>
            ))}
          </div>
          {l.zone === "ceiling" && l.curved !== false && battenDirection(l) === "cross" && <small className="hint">{tr("Querlatten müssen der Dachwölbung folgen (schichtverleimt oder eingesägt). Einfacher sind Latten längs.")}</small>}
        </>
      )}
      {l.zone === "ceiling" && (
        <label className="chk">
          <input type="checkbox" checked={l.curved !== false} onChange={() => edit(tr("Dachform"), (x) => void (x.curved = x.curved === false))} data-testid={`layer-curved-${l.id}`} />
          <span>{tr("folgt der Dachwölbung")}</span>
        </label>
      )}
      <div className="layer-actions">
        <button className="small" disabled={first} title={tr("Näher ans Blech")} onClick={() => commit(tr("Schicht verschieben"), (d) => moveLayer(d, l.id, -1))}>
          ↑
        </button>
        <button className="small" disabled={last} title={tr("Weiter nach innen")} onClick={() => commit(tr("Schicht verschieben"), (d) => moveLayer(d, l.id, 1))}>
          ↓
        </button>
        <button className="small" onClick={() => commit(tr("Schicht löschen"), (d) => void (d.layers = d.layers.filter((x) => x.id !== l.id)))} data-testid={`layer-delete-${l.id}`}>
          {tr("Schicht löschen")}
        </button>
      </div>
    </div>
  );
}

function ZoneSection({ zone, label }: { zone: Zone; label: string }) {
  const project = useStore((s) => s.project);
  const commit = useStore((s) => s.commit);
  const toast = useStore((s) => s.toast);
  const setUi = useStore((s) => s.setUi);
  const hidden = useStore((s) => s.ui.hidden);
  const [open, setOpen] = useState<string | null>(null);
  const layers = project.layers.filter((l) => l.zone === zone);
  const total = layerThickness(project.layers, zone);
  const setLayer = (id: string, label: string, fn: (l: BuildLayer, d: Project) => void) =>
    commit(label, (d) => {
      const l = d.layers.find((x) => x.id === id);
      if (l) fn(l, d);
    });
  return (
    <section data-testid={`zone-${zone}`}>
      <h4 className="zone-head">
        {label} <small>{total > 0 ? tr("{0} mm Aufbau", fmtNum(total)) : tr("ohne Aufbau")}</small>
      </h4>
      <select
        className="buildup-select"
        value=""
        aria-label={tr("Aufbau wählen: {0}", label)}
        onChange={(e) => {
          const id = e.target.value;
          if (!id) return;
          commit(tr("Aufbau: {0}", label), (d) => applyBuildUp(d, id, buildUpSizes(d.vehicle)));
          // The roof is hidden by default so one can look in; show what was just chosen
          if (zone === "ceiling") setUi({ hidden: { ...hidden, roof: false } });
        }}
        data-testid={`buildup-${zone}`}
      >
        <option value="">{tr("Fertigen Aufbau einsetzen …")}</option>
        {buildUpsFor(zone).map((b) => (
          <option key={b.id} value={b.id} title={b.hint}>
            {b.label}
          </option>
        ))}
      </select>
      {layers.map((l, i) => (
        <div key={l.id} className="layer-block">
          <div className="layer-row" data-testid={`layer-${l.id}`}>
            <label className="chk">
              <input
                type="checkbox"
                checked={l.enabled}
                onChange={() => {
                  let note: string | null = null;
                  setLayer(l.id, tr("Schicht"), (x, d) => {
                    x.enabled = !x.enabled;
                    if (x.enabled && zone === "floor") note = ensureFloorSupport(d);
                  });
                  if (note) toast("info", note);
                }}
              />
              <span>{tr(l.label)}</span>
            </label>
            <div className="layer-tools">
              <NumberField
                label=""
                value={l.thickness}
                min={0}
                max={200}
                onCommit={(v) =>
                  setLayer(l.id, tr("Schichtstärke"), (x, d) => {
                    x.thickness = v;
                    relabelBattens(x, d.materials);
                  })
                }
                testId={`layer-thickness-${l.id}`}
              />
              <button className="small" title={l.visible ? tr("Ausblenden") : tr("Einblenden")} onClick={() => setLayer(l.id, tr("Schicht Sichtbarkeit"), (x) => void (x.visible = !x.visible))}>
                {l.visible ? "👁" : "◌"}
              </button>
              <button className={`small ${open === l.id ? "active" : ""}`} aria-expanded={open === l.id} title={tr("Schicht bearbeiten")} onClick={() => setOpen(open === l.id ? null : l.id)} data-testid={`layer-edit-${l.id}`}>
                ✎
              </button>
            </div>
          </div>
          {open === l.id && <LayerDetails l={l} first={i === 0} last={i === layers.length - 1} materials={project.materials} />}
        </div>
      ))}
      <button
        className="link-btn"
        onClick={() => {
          let id = "";
          commit(tr("Schicht hinzufügen"), (d) => void (id = addLayer(d, zone)));
          setOpen(id);
        }}
        data-testid={`layer-add-${zone}`}
      >
        {tr("＋ Schicht hinzufügen")}
      </button>
    </section>
  );
}

/** Build tab: insulation, substructure and linings per zone, derived from the vehicle and freely editable. */
export function BuildUpTab() {
  const settings = useStore((s) => s.project.settings);
  const commit = useStore((s) => s.commit);
  const { geometry } = useVehicle();
  const u = geometry?.usable;
  return (
    <div className="panel-body">
      <p className="hint">{tr("Vom Blech nach innen: Dämmung, Unterkonstruktion und Verkleidung je Fläche. Die Vorschläge richten sich nach dem Fahrzeug, jede Schicht lässt sich ändern. Aktive Schichten zählen bei Kollision, Gewicht und Kosten mit.")}</p>
      {ZONES.map((z) => (
        <ZoneSection key={z.zone} zone={z.zone} label={z.label} />
      ))}
      {u && u.roofCavity >= 10 && <p className="hint">{tr("Zwischen den Dachspriegeln ist bis zur Dachhaut ca. {0} mm Platz (geschätzt). Dort passt zusätzliche Dämmung hinein, ohne dass Höhe verloren geht.", fmtNum(u.roofCavity))}</p>}
      {u && (
        <div className="usable" data-testid="usable">
          <h4>{tr("Nutzbarer Innenraum")}</h4>
          <table>
            <tbody>
              <tr><td>{tr("Fertiger Boden (Z)")}</td><td>{fmtNum(u.finishedFloorZ)} mm</td></tr>
              <tr><td>{tr("Lichte Höhe (Mitte)")}</td><td>{fmtNum(u.clearHeight, 0)} mm</td></tr>
              <tr><td>{tr("Lichte Höhe (Dachrand)")}</td><td>{fmtNum(u.clearHeightEdge, 0)} mm</td></tr>
              <tr><td>{tr("Breite max.")}</td><td>{fmtNum(u.clearWidthMax)} mm</td></tr>
              <tr><td>{tr("Breite zw. Radkästen")}</td><td>{fmtNum(u.clearWidthBetweenArches)} mm</td></tr>
              <tr><td>{tr("Länge bis Trennwandebene")}</td><td>{fmtNum(u.cargoLength)} mm</td></tr>
            </tbody>
          </table>
          <p className="hint">{tr("Berechnet aus den Fahrzeugmaßen. Geschätzte Maße können bis zu ±{0} mm abweichen – unter „Fahrzeug“ nachmessen und eintragen.", fmtNum(u.uncertainty))}</p>
        </div>
      )}
      <h4>{tr("Abstände & Prüfung")}</h4>
      <NumberField label={tr("Mindestabstand Karosserie")} value={settings.minClearanceBody} min={0} max={200} onCommit={(v) => commit(tr("Abstand"), (d) => void (d.settings.minClearanceBody = v))} />
      <NumberField label={tr("Abstand bewegliche Teile")} value={settings.minClearanceMoving} min={0} max={100} onCommit={(v) => commit(tr("Abstand"), (d) => void (d.settings.minClearanceMoving = v))} />
      <NumberField label={tr("Schrittweite Bewegungsprüfung")} value={settings.motionStep} min={0.5} max={50} onCommit={(v) => commit(tr("Schrittweite"), (d) => void (d.settings.motionStep = v))} />
      <NumberField label={tr("Drehraster")} unit="°" value={settings.rotationSnapDeg} min={1} max={90} onCommit={(v) => commit(tr("Drehraster"), (d) => void (d.settings.rotationSnapDeg = v))} />
      <NumberField label={tr("Fertigungstoleranz (Info)")} value={settings.manufacturingTolerance} min={0} max={10} step={0.1} onCommit={(v) => commit(tr("Toleranz"), (d) => void (d.settings.manufacturingTolerance = v))} />
    </div>
  );
}
