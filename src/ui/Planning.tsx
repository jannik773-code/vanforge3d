import { useEffect, useMemo, useState } from "react";
import { computeCutPlan, cutPlanToCsv, cutTemplates, resolveCut, type CutGroup } from "../core/cutlist";
import { armaflexUsage } from "../core/insulation";
import { cutSvgPath, rotateCut90, templatesToDxf, templatesToSvg } from "../core/panelCut";
import { buildInstructions } from "../core/instructions";
import type { LoadItem, PlanningData, PowerConsumer, Project } from "../core/model";
import { computePower, consumerWhPerDay, defaultConsumers, SEASONS } from "../core/power";
import { computeRegistration, type RegCheck } from "../core/registration";
import { encodeShare, extractShareCode, decodeShare, shareUrl } from "../core/share";
import { applyMaterialSwap, computeWeight, defaultLoads, lateralBalance, savingIdeas, WEIGHT_DEFAULTS, type Level, type WeightResult } from "../core/weight";
import { COST_CATEGORIES, COST_CATEGORY_LABEL, computeCostPlan, costPlanToCsv, type CostPlan } from "../core/costs";
import type { CostCategory, CostEntry } from "../core/model";
import { newId } from "../core/ids";
import { exportFile, isTauri } from "../io/files";
import { cutPlanPdf, instructionsPdf } from "../io/pdf";
import { canMakeViewerFile, viewerHtml } from "../io/selfHtml";
import { useVehicle } from "../state/derived";
import { vehicleName } from "../vehicle/resolve";
import { useStore, type PlanningTab } from "../state/store";
import { isEmbedded } from "./confirm";
import { Modal } from "./Dialogs";
import { NumberField, fmtNum } from "./NumberField";
import { tr } from "../core/i18n";
import { VersionsTab } from "./VersionsTab";
import { AssemblyViewer } from "./AssemblyViewer";
import { hardwareList } from "../core/instructions";

/** Online-Kopie der Browser-Version (Claude-Artifact); Ziel für Links aus Desktop-App und lokaler Datei */
export const ONLINE_URL = "https://claude.ai/artifact/M34FZjXJcAABagSSQhbShh";

const n0 = (v: number) => fmtNum(Math.round(v), 0);
const LEVEL_TEXT: Record<Level, string> = { ok: tr("im Rahmen"), warn: "knapp", err: tr("überschritten"), unknown: "unbekannt" };

function usePlanningCommit() {
  const commit = useStore((s) => s.commit);
  return (label: string, fn: (pl: PlanningData, d: Project) => void) =>
    commit(label, (d) => {
      d.planning ??= {};
      fn(d.planning, d);
    });
}

/* ---------------- Gewicht ---------------- */

export function useWeight(): WeightResult {
  const project = useStore((s) => s.project);
  const { measurements, geometry } = useVehicle();
  return useMemo(() => computeWeight(project, measurements, geometry), [project, measurements, geometry]);
}

/** Kompakte Live-Anzeige für die Statusleiste. */
export function WeightPill() {
  const w = useWeight();
  const setUi = useStore((s) => s.setUi);
  const worst: Level = [w.payloadLevel, w.front.level, w.rear.level].includes("err") ? "err" : [w.payloadLevel, w.front.level, w.rear.level].includes("warn") ? "warn" : w.payloadLevel === "unknown" ? "unknown" : "ok";
  return (
    <button className={`weight-pill lvl-${worst}`} onClick={() => setUi({ dialog: "planning", planningTab: "weight" })} title={tr("Gewicht und Achslasten (live) – Klick öffnet die Details")} data-testid="weight-pill">
      <span className={`dot lvl-${w.payloadLevel}`} />
      {w.remainingKg != null ? tr("{0} kg frei", n0(w.remainingKg)) : tr("Zuladung ?")}
      <span className={`dot lvl-${w.front.level}`} />
      {tr("VA")} {w.front.pct != null ? `${n0(w.front.pct)} %` : "?"}
      <span className={`dot lvl-${w.rear.level}`} />
      {tr("HA")} {w.rear.pct != null ? `${n0(w.rear.pct)} %` : "?"}
    </button>
  );
}

/** Kleine Live-Anzeige: Armaflex-Verbrauch in m², nach Stärke aufgeteilt (nur sichtbar, wenn Armaflex verbaut ist) */
export function ArmaflexPill() {
  const project = useStore((s) => s.project);
  const { geometry } = useVehicle();
  const setUi = useStore((s) => s.setUi);
  const u = useMemo(() => armaflexUsage(project, geometry), [project, geometry]);
  if (!u.rows.length) return null;
  const m2 = (v: number) => fmtNum(v, 2);
  const tip = [
    tr("Armaflex-Verbrauch (Nettofläche, ohne Verschnitt):"),
    ...u.rows.map((r) => tr("{0} mm: {1} m²{2}{3} ≈ {4} Platte(n) 2 × 1 m", fmtNum(r.thickness, 0), m2(r.totalM2), r.pieces ? tr(" – {0} Zuschnitt{1} {2} m²", r.pieces, r.pieces > 1 ? "e" : "", m2(r.piecesM2)) : "", r.layersM2 ? tr(" – Schichten {0} m²", m2(r.layersM2)) : "", Math.ceil(r.totalM2 / 2))),
    tr("Gesamt {0} m² · Klick: Stückliste", m2(u.totalM2)),
  ].join("\n");
  return (
    <button className="weight-pill arma-pill" onClick={() => setUi({ dialog: "bom" })} title={tip} data-testid="armaflex-pill">
      <span className="arma-dot" />
      {tr("Armaflex")} {u.rows.map((r) => `${fmtNum(r.thickness, 0)} mm ${m2(r.totalM2)} m²`).join(" · ")}
    </button>
  );
}

function Meter({ label, pct, level, text }: { label: string; pct: number | null; level: Level; text: string }) {
  return (
    <div className="meter">
      <div className="meter-head">
        <span>{label}</span>
        <b className={`lvl-text-${level}`}>{text}</b>
      </div>
      <div className="meter-track">
        <div className={`meter-fill lvl-${level}`} style={{ width: `${Math.min(100, Math.max(0, pct ?? 0))}%` }} />
        <div className="meter-90" title="90 %" />
      </div>
    </div>
  );
}

function SideView({ w }: { w: WeightResult }) {
  // Seitenansicht: Y (längs) nach links = vorne; Maßstab auf 560 px
  const yMin = -950;
  const yMax = w.frontAxleY + 950;
  const W = 560;
  const sx = (y: number) => ((yMax - y) / (yMax - yMin)) * W;
  const maxKg = Math.max(...w.items.map((i) => i.kg), 1);
  return (
    <svg className="sideview" viewBox={`0 0 ${W} 120`} role="img" aria-label={tr("Lage der Gewichte zwischen den Achsen")}>
      <path d={`M ${sx(-886)} 78 L ${sx(-886)} 40 L ${sx(2167)} 34 L ${sx(2700)} 16 L ${sx(3350)} 16 L ${sx(w.frontAxleY + 600)} 52 L ${sx(w.frontAxleY + 892)} 60 L ${sx(w.frontAxleY + 892)} 78 Z`} className="sv-body" />
      {[w.rearAxleY, w.frontAxleY].map((y) => (
        <g key={y}>
          <circle cx={sx(y)} cy={86} r={16} className="sv-wheel" />
          <text x={sx(y)} y={116} textAnchor="middle" className="sv-label">
            {y === w.frontAxleY ? `VA ${n0(w.front.kg)} kg` : `HA ${n0(w.rear.kg)} kg`}
          </text>
        </g>
      ))}
      {w.items
        .filter((i) => i.kg >= 2)
        .map((i, k) => (
          <circle key={k} cx={sx(i.y)} cy={56} r={2 + 8 * Math.sqrt(i.kg / maxKg)} className={`sv-item sv-${i.source}`}>
            <title>
              {tr("{0}: {1} kg bei {2} mm", tr(i.label), fmtNum(i.kg, 1), n0(i.y))}
            </title>
          </circle>
        ))}
    </svg>
  );
}

/** Left/right balance and ways to save weight. */
function WeightManager() {
  const project = useStore((s) => s.project);
  const commit = useStore((s) => s.commit);
  const toast = useStore((s) => s.toast);
  const lat = useMemo(() => lateralBalance(project), [project]);
  const ideas = useMemo(() => savingIdeas(project).slice(0, 5), [project]);
  const total = lat.leftKg + lat.rightKg;
  const swap = (from: string, to: string) => {
    let n = 0;
    commit(tr("Leichteres Material"), (d) => void (n = applyMaterialSwap(d, from, to)));
    toast("success", tr("{0} Platten umgestellt – Zuschnitt und Kosten sind aktualisiert.", n));
  };
  return (
    <div className="weight-manager" data-testid="weight-manager">
      <h4>{tr("Links / rechts")}</h4>
      <div className="balance" title={tr("Schwerpunkt des Ausbaus quer zur Fahrtrichtung")}>
        <span>{tr("links {0} kg", n0(lat.leftKg))}</span>
        <div className="balance-track">
          <div className={`balance-fill lvl-${lat.level}`} style={{ width: `${total ? (lat.leftKg / total) * 100 : 50}%` }} />
        </div>
        <span>{tr("rechts {0} kg", n0(lat.rightKg))}</span>
      </div>
      <p className="hint">
        {lat.level === "warn"
          ? tr("Der Ausbau ist einseitig schwer ({0} mm außermittig): schwere Teile (Wasser, Powerstation) auf die leichtere Seite legen.", n0(Math.abs(lat.centerX)))
          : tr("Ausgewogen: Schwerpunkt {0} mm neben der Fahrzeugmitte (Beladung nicht mitgerechnet).", n0(Math.abs(lat.centerX)))}
      </p>
      {ideas.length > 0 && (
        <>
          <h4>{tr("Gewicht sparen")}</h4>
          <ul className="saving-ideas">
            {ideas.map((i) => (
              <li key={i.label}>
                <b>−{fmtNum(i.savingKg, 1)} kg</b> {i.label}
                {i.fromMaterialId && i.toMaterialId && (
                  <button className="small" onClick={() => swap(i.fromMaterialId!, i.toMaterialId!)} data-testid="weight-swap">
                    {tr("Umstellen")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function WeightTab() {
  const w = useWeight();
  const project = useStore((s) => s.project);
  const pc = usePlanningCommit();
  const ws = project.planning?.weight ?? {};
  const loads: LoadItem[] = ws.loads ?? defaultLoads();
  const setLoads = (fn: (l: LoadItem[]) => void) =>
    pc(tr("Beladung"), (pl) => {
      pl.weight ??= {};
      const list = structuredClone(pl.weight.loads ?? defaultLoads());
      fn(list);
      pl.weight.loads = list;
    });
  const setW = (patch: Partial<NonNullable<PlanningData["weight"]>>) =>
    pc("Gewicht", (pl) => {
      pl.weight = { ...(pl.weight ?? {}), ...patch };
    });
  return (
    <div className="plan-grid">
      <div>
        <div className="big-figures">
          <div className={`fig-card lvl-${w.payloadLevel}`} data-testid="weight-remaining">
            <small>{tr("Reserve bis {0}", w.gvwKg != null ? `${n0(w.gvwKg)} kg` : "F.2")}</small>
            <b>{w.remainingKg != null ? `${n0(w.remainingKg)} kg` : "?"}</b>
            <small>{tr("von {0} Zuladung · {1}", w.payloadKg != null ? `${n0(w.payloadKg)} kg` : "?", LEVEL_TEXT[w.payloadLevel])}</small>
          </div>
          <div className="fig-card">
            <small>{tr("Gesamtmasse fahrbereit")}</small>
            <b>{w.totalKg != null ? `${n0(w.totalKg)} kg` : "?"}</b>
            <small>
              {tr("Leer {0} + Ausbau {1} + Dämmung {2} + Beladung {3}", w.emptyKg != null ? n0(w.emptyKg) : "?", n0(w.buildKg), n0(w.layersKg), n0(w.loadKg))}
            </small>
          </div>
        </div>
        <Meter label={tr("Vorderachse {0} / {1} kg", n0(w.front.kg), n0(w.front.maxKg ?? 0))} pct={w.front.pct} level={w.front.level} text={w.front.pct != null ? `${n0(w.front.pct)} %` : "?"} />
        <Meter label={tr("Hinterachse {0} / {1} kg", n0(w.rear.kg), n0(w.rear.maxKg ?? 0))} pct={w.rear.pct} level={w.rear.level} text={w.rear.pct != null ? `${n0(w.rear.pct)} %` : "?"} />
        <p className="hint">
          {tr("Anteil Vorderachse {0} (für Wohnmobile mindestens 30 %). Ampel: grün bis 90 %, gelb bis 100 %, rot darüber.", w.frontSharePct != null ? `${fmtNum(w.frontSharePct, 1)} %` : "?")}
        </p>
        <SideView w={w} />
        <WeightManager />
        <h4>{tr("Größte Posten")}</h4>
        <table className="bom compact">
          <thead>
            <tr>
              <th>{tr("Posten")}</th>
              <th className="num">kg</th>
              <th className="num">{tr("ab Ladekante")}</th>
              <th className="num">{tr("davon vorne")}</th>
            </tr>
          </thead>
          <tbody>
            {w.items.slice(0, 14).map((i, k) => (
              <tr key={k}>
                <td>
                  <span className={`tag tag-${i.source}`}>{i.source === "einbau" ? tr("Ausbau") : i.source === "schicht" ? tr("Dämmung") : tr("Beladung")}</span> {tr(i.label)}
                </td>
                <td className="num">{fmtNum(i.kg, 1)}</td>
                <td className="num">{n0(i.y)} mm</td>
                <td className="num">{n0(Math.min(100, Math.max(0, ((i.y - w.rearAxleY) / w.wheelbase) * 100)))} %</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <h4>{tr("Fahrzeug (Zulassungsbescheinigung)")}</h4>
        <NumberField label={tr("Zul. Achslast vorne (8.1)")} unit="kg" value={ws.axleFrontMaxKg ?? WEIGHT_DEFAULTS.axleFrontMaxKg} min={300} onCommit={(v) => setW({ axleFrontMaxKg: v })} testId="w-axle-front" />
        <NumberField label={tr("Zul. Achslast hinten (8.2)")} unit="kg" value={ws.axleRearMaxKg ?? WEIGHT_DEFAULTS.axleRearMaxKg} min={300} onCommit={(v) => setW({ axleRearMaxKg: v })} />
        <NumberField label={tr("Vorderachse leer (gewogen)")} unit="kg" value={ws.emptyFrontKg ?? Math.round((w.emptyKg ?? 0) * WEIGHT_DEFAULTS.emptyFrontShare)} min={100} onCommit={(v) => setW({ emptyFrontKg: v })} />
        <NumberField label={tr("Sitzplätze (S.1)")} unit="" value={ws.seats ?? WEIGHT_DEFAULTS.seats} min={1} max={9} onCommit={(v) => setW({ seats: Math.round(v) })} />
        <p className="hint">
          {tr("{0} {1}F.2 und G stehen im Reiter Fahrzeug. G enthält Fahrer (75 kg) und Tank.", ws.axleFrontMaxKg || ws.axleRearMaxKg ? "" : tr("Zulässige Achslasten laut Fahrzeugschein (8.1 = 1.200 kg, 8.2 = 1.400 kg). "), w.emptyFrontEstimated ? tr("Achslastverteilung leer GESCHÄTZT (60 % vorne) – beim Wiegen vorne einzeln messen. ") : "")}
        </p>
        <h4>{tr("Beladung unterwegs")}</h4>
        <div className="load-list">
          {loads.map((l, i) => (
            <div key={l.id} className="load-row">
              <input type="checkbox" checked={l.enabled} onChange={() => setLoads((ls) => void (ls[i]!.enabled = !ls[i]!.enabled))} title={tr("mitrechnen")} />
              <input className="text" value={tr(l.label)} onChange={(e) => setLoads((ls) => void (ls[i]!.label = e.target.value))} />
              <NumberField label="" unit="kg" value={l.kg} min={0} onCommit={(v) => setLoads((ls) => void (ls[i]!.kg = v))} />
              <NumberField label="" unit="mm" value={l.y} title={tr("Schwerpunkt ab hinterer Ladekante (Y)")} onCommit={(v) => setLoads((ls) => void (ls[i]!.y = v))} />
              <button className="icon" title={tr("Entfernen")} onClick={() => setLoads((ls) => void ls.splice(i, 1))}>
                ✕
              </button>
            </div>
          ))}
        </div>
        <div className="row-btns">
          <button onClick={() => setLoads((ls) => void ls.push({ id: newId("l"), label: tr("Neue Last"), kg: 10, y: 1000, enabled: true }))}>{tr("＋ Last")}</button>
          <button onClick={() => setW({ loads: defaultLoads() })}>{tr("Standard")}</button>
        </div>
        <p className="hint">{tr("Lage: Abstand ab hinterer Ladekante. Hinterachse bei {0} mm (Radkastenmitte, GESCHÄTZT), Vorderachse bei {1} mm, Beifahrersitz ca. {2} mm.", n0(w.rearAxleY), n0(w.frontAxleY), n0(2417))}</p>
      </div>
    </div>
  );
}

/* ---------------- Strom ---------------- */

function PowerTab() {
  const project = useStore((s) => s.project);
  const pc = usePlanningCommit();
  const r = useMemo(() => computePower(project), [project]);
  const s = r.settings;
  const setP = (patch: Partial<NonNullable<PlanningData["power"]>>) => pc(tr("Strom"), (pl) => void (pl.power = { ...(pl.power ?? {}), ...patch }));
  const setC = (fn: (c: PowerConsumer[]) => void) =>
    pc(tr("Verbraucher"), (pl) => {
      pl.power ??= {};
      const list = structuredClone(pl.power.consumers ?? defaultConsumers());
      fn(list);
      pl.power.consumers = list;
    });
  const autonomy = Number.isFinite(r.autonomyDays) ? tr("{0} Tage", fmtNum(r.autonomyDays, 1)) : "unbegrenzt";
  const level: Level = r.issues.some((i) => i.level === "err") ? "err" : r.issues.some((i) => i.level === "warn") ? "warn" : "ok";
  return (
    <div className="plan-grid">
      <div>
        <div className="big-figures">
          <div className={`fig-card lvl-${level}`} data-testid="power-autonomy">
            <small>{tr("Autarkie mit Solar ({0} h Sonne)", fmtNum(s.sunHours, 1))}</small>
            <b>{autonomy}</b>
            <small>{tr("ohne Nachladen {0} Tage", fmtNum(r.autonomyDaysNoCharge, 1))}</small>
          </div>
          <div className="fig-card">
            <small>{tr("Bedarf pro Tag")}</small>
            <b>{tr("{0} Wh", n0(r.dailyWh))}</b>
            <small>
              {tr("12 V {0} Wh · 230 V {1} Wh · Solar +{2} Wh", n0(r.daily12Wh), n0(r.daily230Wh), n0(r.solarWhPerDay))}
            </small>
          </div>
        </div>
        <div className="stack-bar" title={tr("Anteil am Tagesbedarf")}>
          {s.consumers
            .filter((c) => c.enabled && consumerWhPerDay(c) > 0)
            .map((c, i) => (
              <div key={c.id} style={{ flex: consumerWhPerDay(c) }} className={`seg seg-${i % 6}`} title={`${tr(c.label)}: ${n0(consumerWhPerDay(c))} Wh`}>
                <span>{c.label.split(" (")[0]}</span>
              </div>
            ))}
        </div>
        {r.issues.map((i) => (
          <div key={i.text} className={`issue ${i.level === "err" ? "error" : i.level === "warn" ? "warning" : "ok"}`}>
            {i.text}
          </div>
        ))}
        <h4>{tr("Verbraucher")}</h4>
        <table className="bom compact consumers">
          <thead>
            <tr>
              <th />
              <th>{tr("Gerät")}</th>
              <th className="num">{tr("Watt")}</th>
              <th className="num">h/Tag</th>
              <th className="num">{tr("Takt %")}</th>
              <th>{tr("Spannung")}</th>
              <th className="num">{tr("Leitung m")}</th>
              <th className="num">Wh/Tag</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {s.consumers.map((c, i) => (
              <tr key={c.id} className={c.enabled ? "" : "muted"}>
                <td>
                  <input type="checkbox" checked={c.enabled} onChange={() => setC((l) => void (l[i]!.enabled = !l[i]!.enabled))} />
                </td>
                <td>
                  <input className="text" value={tr(c.label)} onChange={(e) => setC((l) => void (l[i]!.label = e.target.value))} />
                </td>
                <td>
                  <NumberField label="" unit="" value={c.watts} min={0} onCommit={(v) => setC((l) => void (l[i]!.watts = v))} />
                </td>
                <td>
                  <NumberField label="" unit="" value={c.hoursPerDay} min={0} max={24} onCommit={(v) => setC((l) => void (l[i]!.hoursPerDay = v))} />
                </td>
                <td>
                  <NumberField label="" unit="" value={Math.round(c.duty * 100)} min={0} max={100} onCommit={(v) => setC((l) => void (l[i]!.duty = v / 100))} />
                </td>
                <td>
                  <select value={c.voltage} onChange={(e) => setC((l) => void (l[i]!.voltage = Number(e.target.value) as 12 | 230))}>
                    <option value={12}>12 V</option>
                    <option value={230}>230 V</option>
                  </select>
                </td>
                <td>{c.voltage === 12 ? <NumberField label="" unit="" value={c.cableM} min={0} onCommit={(v) => setC((l) => void (l[i]!.cableM = v))} /> : <span className="hint">{tr("Steckdose")}</span>}</td>
                <td className="num">{n0(consumerWhPerDay(c))}</td>
                <td>
                  <button className="icon" title={tr("Entfernen")} onClick={() => setC((l) => void l.splice(i, 1))}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row-btns">
          <button onClick={() => setC((l) => void l.push({ id: newId("c"), label: tr("Neuer Verbraucher"), watts: 10, hoursPerDay: 1, duty: 1, voltage: 12, cableM: 2, enabled: true }))}>{tr("＋ Verbraucher")}</button>
          <button onClick={() => setP({ consumers: defaultConsumers() })}>{tr("Standard")}</button>
        </div>
        <h4>{tr("Leitungen und Sicherungen (12 V)")}</h4>
        <table className="bom compact" data-testid="cable-table">
          <thead>
            <tr>
              <th>{tr("Leitung")}</th>
              <th className="num">{tr("Strom")}</th>
              <th className="num">{tr("Länge")}</th>
              <th className="num">{tr("Querschnitt")}</th>
              <th className="num">{tr("Sicherung")}</th>
              <th className="num">{tr("Spannungsfall")}</th>
            </tr>
          </thead>
          <tbody>
            {r.cables.map((c) => (
              <tr key={c.id} title={c.note}>
                <td>{tr(c.label)}</td>
                <td className="num">{fmtNum(c.currentA, 1)} A</td>
                <td className="num">{fmtNum(c.lengthM, 1)} m</td>
                <td className="num">
                  <b>{fmtNum(c.areaMm2, 2)} mm²</b>
                </td>
                <td className="num">
                  <b>{fmtNum(c.fuseA, 1)} A</b>
                </td>
                <td className="num">{fmtNum(c.dropPct, 1)} %</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hint">{tr("Querschnitt nach 3 % Spannungsfall (Kupfer) und Belastbarkeit, Sicherung ≥ 1,25 × Strom und ≤ Belastbarkeit. Länge = einfache Strecke. Richtwerte – 230-V-Teil und Landstrom von einer Elektrofachkraft prüfen lassen.")}</p>
      </div>
      <div>
        <h4>{tr("Speicher und Laden")}</h4>
        <p className="hint">{tr("Quelle: {0}", s.batterySource)}</p>
        <NumberField label={tr("Akku")} unit={tr("Wh")} value={s.batteryWh} min={0} onCommit={(v) => setP({ batteryWh: v })} testId="p-battery" />
        <NumberField label={tr("Nutzbar")} unit="%" value={s.usablePct} min={10} max={100} onCommit={(v) => setP({ usablePct: v })} />
        <NumberField label={tr("Wechselrichter")} unit="W" value={s.inverterW} min={0} onCommit={(v) => setP({ inverterW: v })} />
        <NumberField label={tr("12-V-Ausgang max.")} unit="A" value={s.dc12MaxA} min={0} onCommit={(v) => setP({ dc12MaxA: v })} />
        <NumberField label={tr("Solar")} unit="W" value={s.solarW} min={0} onCommit={(v) => setP({ solarW: v })} testId="p-solar" />
        <NumberField label={tr("Sonnenstunden (Volllast)")} unit="h" value={s.sunHours} min={0} max={12} step={0.5} onCommit={(v) => setP({ sunHours: v })} />
        <div className="presets">
          {Object.entries(SEASONS).map(([k, v]) => (
            <button key={k} className={s.sunHours === v.sunHours ? "active" : ""} onClick={() => setP({ sunHours: v.sunHours })}>
              {tr(v.label)}
            </button>
          ))}
        </div>
        <NumberField label={tr("Laden während der Fahrt")} unit={tr("Wh")} value={s.driveWhPerDay} min={0} onCommit={(v) => setP({ driveWhPerDay: v })} />
        <p className="hint">{tr("Solar mit 75 % Systemwirkungsgrad, 230-V-Geräte mit 88 % Wechselrichter-Wirkungsgrad. Sonnenstunden = Volllaststunden in Deutschland bei flach liegendem Modul (Richtwerte).")}</p>
        <p className="hint">{tr("Tipp: Induktion braucht den größten Teil. Ein Wasserkocher oder ein 2.300-W-Kochfeld überlastet den 1.200-W-Wechselrichter.")}</p>
      </div>
    </div>
  );
}

/* ---------------- Zuschnitt ---------------- */

const SHEET_COLORS = ["#e2c79c", "#cddcec", "#d6e8cd", "#f0d6d6", "#e5dcf0", "#f3e6c4"];

function SheetSvg({ g, index }: { g: CutGroup; index: number }) {
  const s = g.sheets[index]!;
  const groups = [...new Set(s.placements.map((p) => p.piece.assembly))];
  return (
    <svg viewBox={`-5 -5 ${g.sheetLength + 10} ${g.sheetWidth + 10}`} className="sheet-svg" role="img" aria-label={tr("Platte {0}", s.index)}>
      <rect x={0} y={0} width={g.sheetLength} height={g.sheetWidth} className="sheet-bg" />
      {s.placements.map((p, i) => (
        <g key={i}>
          {p.piece.cut ? (
            <>
              <rect x={p.x} y={p.y} width={p.w} height={p.h} className="sheet-piece-box" />
              <path d={cutSvgPath(p.rotated ? rotateCut90(p.piece.cut, p.piece.length) : p.piece.cut, p.h, p.x, p.y)} fillRule="evenodd" fill={SHEET_COLORS[groups.indexOf(p.piece.assembly) % SHEET_COLORS.length]} className="sheet-piece" data-testid="sheet-cut-shape">
                <title>
                  {tr("{0} {1} – {2} × {3} mm, {4} ({5})", p.piece.partNo, tr(p.piece.name), fmtNum(p.piece.length, 1), fmtNum(p.piece.width, 1), p.piece.shape, p.piece.assembly)}
                </title>
              </path>
            </>
          ) : (
            <rect x={p.x} y={p.y} width={p.w} height={p.h} fill={SHEET_COLORS[groups.indexOf(p.piece.assembly) % SHEET_COLORS.length]} className="sheet-piece">
              <title>
                {tr("{0} {1} – {2} × {3} mm ({4})", p.piece.partNo, tr(p.piece.name), fmtNum(p.piece.length, 1), fmtNum(p.piece.width, 1), p.piece.assembly)}
              </title>
            </rect>
          )}
          {p.w > 140 && p.h > 45 && (
            <text x={p.x + 8} y={p.y + Math.min(p.h - 8, 42)} className="sheet-text" style={{ fontSize: Math.min(38, p.h * 0.55) }}>
              {p.piece.partNo} · {fmtNum(p.piece.length, 0)}×{fmtNum(p.piece.width, 0)}
            </text>
          )}
        </g>
      ))}
      {s.offcuts.map((o, i) => (
        <g key={`o${i}`} data-testid="sheet-offcut">
          <rect x={o.x} y={o.y} width={o.w} height={o.h} className="sheet-offcut">
            <title>{tr("Reststück {0} × {1} mm", fmtNum(o.w, 0), fmtNum(o.h, 0))}</title>
          </rect>
          {o.w > 220 && o.h > 60 && (
            <text x={o.x + 10} y={o.y + 40} className="sheet-offcut-text">
              {tr("Rest {0} × {1}", fmtNum(o.w, 0), fmtNum(o.h, 0))}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

function CutTab() {
  const project = useStore((s) => s.project);
  const pc = usePlanningCommit();
  const toast = useStore((s) => s.toast);
  const plan = useMemo(() => computeCutPlan(project), [project]);
  const cs = resolveCut(project.planning?.cut);
  const setCut = (patch: Partial<NonNullable<PlanningData["cut"]>>) => pc(tr("Zuschnitt"), (pl) => void (pl.cut = { ...(pl.cut ?? {}), ...patch }));
  const totalSheets = plan.groups.reduce((s, g) => s + g.sheets.length, 0);
  const csv = async () => {
    const r = await exportFile(tr("{0} – Zuschnitt.csv", tr(project.meta.name)), cutPlanToCsv(plan, tr(project.meta.name)), tr("CSV (Excel)"), "csv");
    if (r) toast("success", tr("Zuschnittliste exportiert: {0}", r));
  };
  const pdf = async () => {
    const r = await exportFile(tr("{0} – Zuschnitt.pdf", tr(project.meta.name)), cutPlanPdf(plan, tr(project.meta.name)), "PDF", "pdf");
    if (r) toast("success", tr("Zuschnittplan exportiert: {0}", r));
  };
  const templates = useMemo(() => cutTemplates(plan), [plan]);
  const exportTemplates = async (kind: "svg" | "dxf") => {
    const r =
      kind === "svg"
        ? await exportFile(tr("{0} – Schablonen.svg", tr(project.meta.name)), templatesToSvg(templates, tr("Schablonen {0}", tr(project.meta.name))), tr("SVG (1:1 in mm)"), "svg")
        : await exportFile(tr("{0} – Schablonen.dxf", tr(project.meta.name)), templatesToDxf(templates), tr("DXF (CNC/Laser)"), "dxf");
    if (r) toast("success", tr("Schablonen exportiert: {0}", r));
  };
  return (
    <div>
      <div className="cut-head">
        <div className="big-figures">
          <div className="fig-card" data-testid="cut-sheets">
            <small>{tr("Platten gesamt")}</small>
            <b>{totalSheets}</b>
            <small>{plan.groups.map((g) => `${g.sheets.length} × ${g.materialName} ${fmtNum(g.thickness, 0)} mm`).join(" · ") || tr("keine Platten im Ausbau")}</small>
          </div>
        </div>
        <div className="cut-settings">
          <NumberField label={tr("Schnittfuge")} unit="mm" value={cs.kerf} min={0} max={10} step={0.5} onCommit={(v) => setCut({ kerf: v })} />
          <NumberField label={tr("Besäumung")} unit="mm" value={cs.trim} min={0} max={50} onCommit={(v) => setCut({ trim: v })} />
          <label className="chk">
            <input type="checkbox" checked={cs.respectGrain} onChange={() => setCut({ respectGrain: !cs.respectGrain })} /> {tr("Maserung beachten")}
          </label>
        </div>
      </div>
      {plan.groups.map((g) => {
        const used = g.sheets.reduce((s, x) => s + x.usedM2, 0);
        return (
          <section key={`${g.materialId}${g.thickness}`} className="cut-group">
            <h4>
              {tr("{0} {1} mm – {2} Platte(n) {3} × {4} mm · Ausnutzung {5} % · Verschnitt {6} m² {7}", g.materialName, fmtNum(g.thickness, 1), g.sheets.length, fmtNum(g.sheetLength, 0), fmtNum(g.sheetWidth, 0), n0(g.areaM2 ? (used / g.areaM2) * 100 : 0), fmtNum(g.wasteM2, 2), g.costEur != null ? ` · ${n0(g.costEur)} €` : "")}
            </h4>
            {g.tooLarge.length > 0 && <div className="issue error">{tr("Zu groß für das Plattenformat:")} {g.tooLarge.map((p) => `${p.partNo} ${tr(p.name)} (${n0(p.length)} × ${n0(p.width)})`).join(", ")}</div>}
            <div className="sheets">
              {g.sheets.map((s, i) => (
                <figure key={s.index}>
                  <SheetSvg g={g} index={i} />
                  <figcaption>
                    {tr("Platte {0}: {1} Teile, {2} %", s.index, s.placements.length, n0(s.yieldPct))}
                    {s.offcuts.length > 0 && ` · ${tr("Reste: {0}", s.offcuts.slice(0, 3).map((o) => `${n0(o.w)} × ${n0(o.h)}`).join(", "))}`}
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>
        );
      })}
      {plan.unplanned.length > 0 && (
        <p className="hint">
          {tr("{0} Teile ohne Plattenformat (z. B. Massivholz-Lamellen) stehen nur in der Liste:", plan.unplanned.length)} {[...new Set(plan.unplanned.map((p) => p.name.replace(/\s*\d+$/, "")))].join(", ")}.
        </p>
      )}
      <p className="hint">{tr("Längenangabe = Maserrichtung. Plattenformate kommen aus der Materialbibliothek (Birke/Pappel 2.500 × 1.250 mm). Für Online-Zuschnitt die CSV hochladen oder abtippen; im Baumarkt den PDF-Plan mitnehmen.")}</p>
      {templates.length > 0 && (
        <p className="hint" data-testid="cut-shaped-info">
          {tr("{0} Teil{1} mit freiem Zuschnitt (", templates.length, templates.length > 1 ? "e" : "")}{templates.map((t) => t.partNo).join(", ")}{tr("): im Plan als Kontur auf dem Hüllrechteck. Für das genaue Anzeichnen die Schablonen 1:1 exportieren (SVG zum Drucken, DXF für CNC/Laser).")}
        </p>
      )}
      <div className="modal-foot">
        {templates.length > 0 && (
          <>
            <button onClick={() => void exportTemplates("svg")} data-testid="cut-templates-svg">
              {tr("Schablonen SVG 1:1")}
            </button>
            <button onClick={() => void exportTemplates("dxf")} data-testid="cut-templates-dxf">
              {tr("Schablonen DXF")}
            </button>
          </>
        )}
        <button onClick={() => void csv()} data-testid="cut-csv">
          {tr("Zuschnittliste CSV")}
        </button>
        <button className="primary" onClick={() => void pdf()} data-testid="cut-pdf">
          {tr("Schnittplan als PDF")}
        </button>
      </div>
    </div>
  );
}

/* ---------------- Kosten ---------------- */

const n2 = (v: number) => fmtNum(v, 2);
const eur = (v: number) => `${fmtNum(Math.round(v), 0)} €`;

function EntryList({ title, entries, onChange, withDate, testId }: { title: string; entries: CostEntry[]; onChange: (fn: (l: CostEntry[]) => void) => void; withDate: boolean; testId: string }) {
  return (
    <div data-testid={testId}>
      <h4>{title}</h4>
      <div className="cost-list">
        {entries.map((e, i) => (
          <div key={e.id} className={`cost-row ${withDate ? "" : "no-date"}`}>
            <input className="text" value={e.label} onChange={(ev) => onChange((l) => void (l[i]!.label = ev.target.value))} aria-label={tr("Posten")} />
            <select value={e.category} onChange={(ev) => onChange((l) => void (l[i]!.category = ev.target.value as CostCategory))} aria-label={tr("Kategorie")}>
              {COST_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {COST_CATEGORY_LABEL[c]}
                </option>
              ))}
            </select>
            {withDate && <input type="date" value={e.date ?? ""} onChange={(ev) => onChange((l) => void (l[i]!.date = ev.target.value))} aria-label={tr("Datum")} />}
            <NumberField label="" unit="€" value={e.eur} min={0} onCommit={(v) => onChange((l) => void (l[i]!.eur = v))} />
            <button className="icon" title={tr("Entfernen")} onClick={() => onChange((l) => void l.splice(i, 1))}>
              ✕
            </button>
          </div>
        ))}
      </div>
      <button
        onClick={() => onChange((l) => void l.push({ id: newId("c"), label: withDate ? tr("Einkauf") : tr("Neuer Posten"), category: "other", eur: 0, ...(withDate ? { date: new Date().toISOString().slice(0, 10) } : {}) }))}
        data-testid={`${testId}-add`}
      >
        {withDate ? tr("＋ Ausgabe") : tr("＋ Soll-Posten")}
      </button>
    </div>
  );
}

function CategoryBars({ plan }: { plan: CostPlan }) {
  const max = Math.max(1, ...plan.byCategory.map((c) => Math.max(c.plannedEur, c.actualEur)));
  return (
    <table className="bom compact cost-cats" data-testid="cost-categories">
      <thead>
        <tr>
          <th>{tr("Kategorie")}</th>
          <th className="num">{tr("Soll")}</th>
          <th className="num">{tr("Ist")}</th>
          <th className="num">{tr("Differenz")}</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {plan.byCategory
          .filter((c) => c.plannedEur > 0 || c.actualEur > 0)
          .map((c) => (
            <tr key={c.category}>
              <td>{COST_CATEGORY_LABEL[c.category]}</td>
              <td className="num">{eur(c.plannedEur)}</td>
              <td className="num">{eur(c.actualEur)}</td>
              <td className={`num ${c.actualEur > c.plannedEur ? "lvl-text-err" : ""}`}>{c.actualEur > 0 ? eur(c.actualEur - c.plannedEur) : "–"}</td>
              <td className="cost-bar-cell">
                <div className="cost-bar planned" style={{ width: `${(c.plannedEur / max) * 100}%` }} />
                <div className={`cost-bar actual ${c.actualEur > c.plannedEur ? "over" : ""}`} style={{ width: `${(c.actualEur / max) * 100}%` }} />
              </td>
            </tr>
          ))}
      </tbody>
    </table>
  );
}

function CostTab() {
  const project = useStore((s) => s.project);
  const { geometry } = useVehicle();
  const pc = usePlanningCommit();
  const toast = useStore((s) => s.toast);
  const plan = useMemo(() => computeCostPlan(project, geometry), [project, geometry]);
  const [showLines, setShowLines] = useState(false);
  const edit = (key: "planned" | "expenses", label: string) => (fn: (l: CostEntry[]) => void) =>
    pc(label, (pl) => {
      pl.costs ??= {};
      const list = structuredClone(pl.costs[key] ?? []);
      fn(list);
      pl.costs[key] = list;
    });
  const csv = async () => {
    const r = await exportFile(tr("{0} – Kosten.csv", tr(project.meta.name)), costPlanToCsv(plan, tr(project.meta.name)), tr("CSV (Excel)"), "csv");
    if (r) toast("success", tr("Kostenplan exportiert: {0}", r));
  };
  return (
    <div className="plan-grid">
      <div>
        <div className="big-figures">
          <div className={`fig-card lvl-${plan.level}`} data-testid="cost-remaining">
            <small>{tr("Rest vom Budget {0}", eur(plan.budgetEur))}</small>
            <b>{eur(plan.remainingEur)}</b>
            <small>{tr("Prognose {0} (je Kategorie das Höhere aus Soll und Ist)", eur(plan.forecastEur))}</small>
          </div>
          <div className="fig-card" data-testid="cost-totals">
            <small>{tr("Soll / Ist")}</small>
            <b>
              {eur(plan.plannedEur)} / {eur(plan.actualEur)}
            </b>
            <small>{tr("davon aus dem Modell geschätzt: {0}", eur(plan.estimateEur))}</small>
          </div>
        </div>
        <Meter label={tr("Ausgegeben {0} von {1}", eur(plan.actualEur), eur(plan.budgetEur))} pct={plan.budgetEur ? (plan.actualEur / plan.budgetEur) * 100 : null} level={plan.actualEur > plan.budgetEur ? "err" : plan.actualEur > plan.budgetEur * 0.9 ? "warn" : "ok"} text={plan.budgetEur ? `${n0((plan.actualEur / plan.budgetEur) * 100)} %` : "?"} />
        <CategoryBars plan={plan} />
        <button className="small" onClick={() => setShowLines(!showLines)} data-testid="cost-lines-toggle">
          {showLines ? tr("Schätzung ausblenden") : tr("Schätzung aus dem Modell anzeigen ({0} Posten)", plan.lines.length)}
        </button>
        {showLines && (
          <table className="bom compact" data-testid="cost-lines">
            <tbody>
              {plan.lines.map((l, i) => (
                <tr key={i}>
                  <td>
                    {l.label}
                    {l.estimated && <span className="hint"> ≈</span>}
                  </td>
                  <td className="hint">{l.detail}</td>
                  <td className="num">{n2(l.eur)} €</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {plan.unpriced.length > 0 && <p className="hint">{tr("Ohne Preis (als Soll-Posten ergänzen): {0}", plan.unpriced.join(", "))}</p>}
        <p className="hint">{tr("≈ = Richtpreis (Baumarkt 2026, GESCHÄTZT). Plattenmaterial wird in ganzen Platten nach dem Zuschnittplan gerechnet. Eigene Preise je Material ersetzen die Richtpreise.")}</p>
      </div>
      <div>
        <NumberField label={tr("Budget")} unit="€" value={plan.budgetEur} min={0} step={100} onCommit={(v) => pc(tr("Budget"), (pl) => void (pl.costs = { ...(pl.costs ?? {}), budgetEur: v }))} testId="cost-budget" />
        <EntryList title={tr("Soll-Posten (nicht im Modell)")} entries={plan.planned} onChange={edit("planned", tr("Soll-Posten"))} withDate={false} testId="cost-planned" />
        <EntryList title={tr("Ausgaben (Ist)")} entries={plan.expenses} onChange={edit("expenses", tr("Ausgaben"))} withDate testId="cost-expenses" />
        <div className="modal-foot">
          <button onClick={() => void csv()} data-testid="cost-csv">
            {tr("Kostenplan CSV")}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Zulassung ---------------- */

const CHECK_ICON: Record<RegCheck["status"], string> = { ok: "✓", fail: "✗", check: "?" };

function RegistrationTab() {
  const project = useStore((s) => s.project);
  const { measurements, geometry } = useVehicle();
  const pc = usePlanningCommit();
  const checks = useMemo(() => computeRegistration(project, measurements, geometry), [project, measurements, geometry]);
  const req = checks.filter((c) => c.required);
  const done = req.filter((c) => c.status === "ok").length;
  const fails = req.filter((c) => c.status === "fail").length;
  const level: Level = fails ? "err" : done === req.length ? "ok" : "warn";
  return (
    <div>
      <div className="big-figures">
        <div className={`fig-card lvl-${level}`} data-testid="reg-summary">
          <small>{tr("Pflichtpunkte Wohnmobil (M1, Einzelabnahme § 21 StVZO)")}</small>
          <b>
            {tr("{0} / {1} erfüllt", done, req.length)}
          </b>
          <small>{fails ? `${fails} fehlen` : done === req.length ? tr("bereit für die Vorabsprache mit dem Prüfer") : tr("Rest bitte bestätigen")}</small>
        </div>
      </div>
      <div className="checks">
        {checks.map((c) => (
          <div key={c.id} className={`check reg-${c.status}`} data-testid={`reg-${c.id}`}>
            <span className="check-icon">{CHECK_ICON[c.status]}</span>
            <div>
              <b>
                {tr(c.title)}
                {!c.required && <small> (empfohlen)</small>}
              </b>
              <div className="hint">{c.detail}</div>
            </div>
            {c.manual && (
              <label className="chk">
                <input type="checkbox" checked={c.status === "ok"} onChange={(e) => pc(tr("Zulassung"), (pl) => void (pl.registration = { ...(pl.registration ?? {}), [c.id]: e.target.checked }))} /> erledigt
              </label>
            )}
          </div>
        ))}
      </div>
      <p className="hint">
        {tr("Grundlage: Pflichtausstattung nach Anhang I Teil A Nr. 5.1 VO (EU) 2018/858 (Sitze und Tisch, Schlafgelegenheit, Kochgelegenheit, Stauraum, fest im Wohnteil) und TÜV-Merkblatt FZMO 740 (Mindestzuladung 10 · (n + L) kg, Vorderachse ≥ 30 %). Die Prüforganisation entscheidet im Einzelfall – vorher anrufen und Bilder zeigen.")}
      </p>
    </div>
  );
}

/* ---------------- Bauanleitung ---------------- */

function InstructionsTab() {
  const project = useStore((s) => s.project);
  const { measurements, geometry } = useVehicle();
  const select = useStore((s) => s.select);
  const setUi = useStore((s) => s.setUi);
  const toast = useStore((s) => s.toast);
  const steps = useMemo(() => buildInstructions(project), [project]);
  const hardware = useMemo(() => hardwareList(project), [project]);
  const [open, setOpen] = useState<number | null>(null);
  const pdf = async () => {
    const blob = instructionsPdf({
      projectName: project.meta.name,
      vehicle: vehicleName(project.vehicle),
      steps,
      weight: computeWeight(project, measurements, geometry),
      power: computePower(project),
      registration: computeRegistration(project, measurements, geometry),
      cut: computeCutPlan(project),
      project,
      hardware,
    });
    const r = await exportFile(tr("{0} – Bauanleitung.pdf", tr(project.meta.name)), blob, "PDF", "pdf");
    if (r) toast("success", tr("Bauanleitung exportiert: {0}", r));
  };
  return (
    <div>
      <h4>{tr("Möbel-Montage Schritt für Schritt")}</h4>
      <AssemblyViewer />
      <h4>{tr("Ausbau-Reihenfolge")}</h4>
      <p className="hint">{tr("Reihenfolge aus deinem Ausbau: erst Karosserie und Leitungen, dann Dämmung, Verkleidung und Möbel von hinten nach vorne. Kleinteile sind geschätzt. Das PDF-Handbuch enthält zusätzlich Überblick, Zulassungs-Check, Explosionszeichnungen und Montageschritte je Möbel, Schrauben- und Beschlägeliste, Leitungsliste und Zuschnittpläne.")}</p>
      <ol className="steps" data-testid="steps">
        {steps.map((s) => (
          <li key={s.no} className={open === s.no ? "open" : ""}>
            <button className="step-head" onClick={() => setOpen(open === s.no ? null : s.no)}>
              <span className="step-no">{s.no}</span>
              <span className="step-title">{tr(s.title)}</span>
              <span className="tag">{tr(s.phase)}</span>
              <span className="hint">{s.parts.reduce((t, p) => t + p.count, 0) || ""}{s.parts.length ? tr(" Teile") : ""}</span>
            </button>
            {open === s.no && (
              <div className="step-body">
                <ul>
                  {s.text.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
                {s.parts.length > 0 && (
                  <table className="bom compact">
                    <thead>
                      <tr>
                        <th>{tr("Bauteil")}</th>
                        <th className="num">{tr("Anz.")}</th>
                        <th>{tr("Maße (mm)")}</th>
                        <th>{tr("Material")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.parts.map((p) => (
                        <tr key={p.partNos.join()}>
                          <td title={p.partNos.join(", ")}>{tr(p.name)}</td>
                          <td className="num">{p.count}</td>
                          <td>{p.dims}</td>
                          <td>{p.material}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {s.hardware.length > 0 && (
                  <ul className="hardware">
                    {s.hardware.map((h) => (
                      <li key={tr(h.label)}>
                        {tr(h.label)}: <b>{h.qty}</b>
                      </li>
                    ))}
                  </ul>
                )}
                {s.nodeIds.length > 0 && (
                  <button
                    onClick={() => {
                      select(s.nodeIds);
                      setUi({ dialog: null, focusNonce: useStore.getState().ui.focusNonce + 1 });
                    }}
                  >
                    {tr("Im Modell zeigen")}
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>
      <details className="hardware-list" data-testid="hardware-list">
        <summary>{tr("Schrauben- und Beschlägeliste ({0} Positionen)", hardware.length)}</summary>
        <table className="bom compact">
          <thead>
            <tr>
              <th>{tr("Teil")}</th>
              <th>{tr("Menge")}</th>
              <th>{tr("Wo")}</th>
            </tr>
          </thead>
          <tbody>
            {hardware.map((h) => (
              <tr key={h.label}>
                <td>
                  {tr(h.label)}
                  {h.source === "estimated" && <span className="hint"> ≈</span>}
                </td>
                <td>{h.qty}</td>
                <td className="hint">{h.where}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <div className="modal-foot">
        <button className="primary" onClick={() => void pdf()} data-testid="instr-pdf">
          {tr("Ausbauhandbuch als PDF")}
        </button>
      </div>
    </div>
  );
}

/* ---------------- Teilen ---------------- */

function defaultBase(): string {
  if (!isTauri() && !isEmbedded() && /^https?:$/.test(location.protocol)) return location.href.replace(/#.*$/, "");
  return ONLINE_URL;
}

function ShareTab() {
  const project = useStore((s) => s.project);
  const toast = useStore((s) => s.toast);
  const replaceProject = useStore((s) => s.replaceProject);
  const setUi = useStore((s) => s.setUi);
  const [code, setCode] = useState<string | null>(null);
  const [base, setBase] = useState(defaultBase);
  const [incoming, setIncoming] = useState("");
  useEffect(() => {
    let alive = true;
    encodeShare(project)
      .then((c) => alive && setCode(c))
      .catch((e) => toast("error", tr("Link konnte nicht erzeugt werden: {0}", (e as Error).message)));
    return () => {
      alive = false;
    };
  }, [project, toast]);
  const url = code ? shareUrl(base, code) : "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast("success", tr("Link kopiert."));
    } catch {
      toast("info", tr("Kopieren nicht erlaubt – Link im Feld markieren und mit Strg+C kopieren."));
    }
  };
  const viewer = async () => {
    if (!code) return;
    const html = viewerHtml(code, project.meta.name);
    if (!html) return;
    const r = await exportFile(tr("{0} – Ansicht.html", tr(project.meta.name)), new Blob([html], { type: "text/html" }), "HTML", "html");
    if (r) toast("success", tr("Ansichtsdatei gespeichert: {0}", r));
  };
  const openIncoming = async () => {
    const c = extractShareCode(incoming);
    if (!c) {
      toast("error", tr("Kein VanForge-Link erkannt."));
      return;
    }
    try {
      const p = await decodeShare(c);
      replaceProject(p, null);
      setUi({ dialog: null, sharedView: true });
      toast("success", tr("Geteilter Ausbau geöffnet: {0}", tr(p.meta.name)));
    } catch (e) {
      toast("error", tr("Link ist beschädigt: {0}", (e as Error).message));
    }
  };
  return (
    <div className="share">
      <h4>{tr("Link zu diesem Ausbau")}</h4>
      <p className="hint">{tr("Der ganze Ausbau steckt im Link (komprimiert, {0}). Es wird nichts hochgeladen. Wer den Link öffnet, sieht den Ausbau in der Browser-Version und kann ihn drehen, Schubladen öffnen und Tag/Nacht umschalten.", code ? `${fmtNum(code.length / 1024, 0)} KB` : "…")}</p>
      <textarea className="share-url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} data-testid="share-url" />
      <div className="row-btns">
        <button className="primary" onClick={() => void copy()} disabled={!code} data-testid="share-copy">
          {tr("Link kopieren")}
        </button>
        {canMakeViewerFile() && (
          <button onClick={() => void viewer()} disabled={!code} data-testid="share-file">
            {tr("Ansichtsdatei speichern (HTML)")}
          </button>
        )}
      </div>
      <label className="field">
        <span className="field-label">{tr("Adresse der Browser-Version")}</span>
        <input className="text wide" value={base} onChange={(e) => setBase(e.target.value)} />
      </label>
      <p className="hint">
        {tr("Standard ist die Online-Kopie. Damit Freunde den Link dort öffnen können, die Seite auf claude.ai über „Teilen“ freigeben. Ohne Freigabe ist die")} <b>{tr("Ansichtsdatei")}</b> {tr("am einfachsten: eine HTML-Datei, die man per Messenger oder Mail schickt und mit jedem Browser öffnet{0}.", canMakeViewerFile() ? "" : tr(" (nur in der Browser-Version verfügbar)"))}
      </p>
      <h4>{tr("Geteilten Link öffnen")}</h4>
      <div className="row-btns">
        <input className="text wide" placeholder={tr("Link oder Code einfügen")} value={incoming} onChange={(e) => setIncoming(e.target.value)} data-testid="share-incoming" />
        <button onClick={() => void openIncoming()}>{tr("Öffnen")}</button>
      </div>
    </div>
  );
}

/* ---------------- Dialog ---------------- */

const TABS: [PlanningTab, string][] = [
  ["weight", tr("⚖ Gewicht & Achslast")],
  ["costs", tr("€ Kosten")],
  ["versions", tr("⇄ Varianten")],
  ["power", tr("⚡ Strom")],
  ["cut", tr("✂ Zuschnitt")],
  ["registration", tr("✓ Zulassung")],
  ["instructions", tr("☰ Bauanleitung")],
  ["share", tr("🔗 Teilen")],
];

export function PlanningDialog() {
  const tab = useStore((s) => s.ui.planningTab);
  const setUi = useStore((s) => s.setUi);
  return (
    <Modal title={tr("Planung")} onClose={() => setUi({ dialog: null })} wide>
      <div className="tabs plan-tabs" role="tablist">
        {TABS.map(([k, l]) => (
          <button key={k} className={tab === k ? "active" : ""} onClick={() => setUi({ planningTab: k })} role="tab" aria-selected={tab === k} data-testid={`plan-tab-${k}`}>
            {l}
          </button>
        ))}
      </div>
      <div className="plan-body">
        {tab === "weight" && <WeightTab />}
        {tab === "costs" && <CostTab />}
        {tab === "versions" && <VersionsTab />}
        {tab === "power" && <PowerTab />}
        {tab === "cut" && <CutTab />}
        {tab === "registration" && <RegistrationTab />}
        {tab === "instructions" && <InstructionsTab />}
        {tab === "share" && <ShareTab />}
      </div>
    </Modal>
  );
}
