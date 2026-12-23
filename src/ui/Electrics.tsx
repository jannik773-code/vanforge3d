import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { CHEMISTRY, DEFAULT_BOOSTER, DEFAULT_INVERTER, DEFAULT_SHORE, DEFAULT_SOLAR, SYSTEM_TEMPLATES, defaultSystem, electricsParts, safetyNotes, solarWp } from "../core/electrics";
import { ROLE_LABEL, adoptPlaced, applyDevice, chosenDevices, deviceRows, piecesNeeded, placedTotals, matchesPlan, productsForRole, solarPieces, suggestDevice, type DeviceRow, type ElectricProduct } from "../core/electricDevices";
import { roofLoad } from "../core/roofMount";
import { newId } from "../core/ids";
import type { BatteryChemistry, CircuitOverride, ConsumerTime, ElectricSystem, PlanningData, PowerConsumer, SchematicLayout } from "../core/model";
import { computePower, consumerTime, consumerWhPerDay, CONSUMER_TEMPLATES, defaultConsumers, SEASONS, SIM_START_HOUR, simulateBattery, TIME_LABEL, type PowerResult } from "../core/power";
import { buildSchematic, cableText, fuseText, schematicMarkup, schematicSvg } from "../core/schematic";
import { CABLE_SIZES, DEFAULT_AMBIENT_C, FUSES, MIN_AREA, type CableResult } from "../core/wiring";
import { productFacts, productLabel } from "../core/products";
import { tr } from "../core/i18n";
import { exportFile } from "../io/files";
import { electricsPdf } from "../io/pdf";
import { useStore } from "../state/store";
import { actions } from "./actions";
import { NumberField, fmtNum } from "./NumberField";
import { usePlanningCommit } from "./usePlanningCommit";

/** Planning → Electrics: demand and charging, the installation, its circuit diagram, cables and parts. */

type Power = NonNullable<PlanningData["power"]>;
type View = "demand" | "system" | "diagram" | "cables";
const VIEW_KEY = "vanforge.electricsView";
const VIEWS: [View, string][] = [
  ["demand", tr("Bedarf & Laden")],
  ["system", tr("Anlage")],
  ["diagram", tr("Schaltplan")],
  ["cables", tr("Kabel & Teile")],
];

const n0 = (v: number) => fmtNum(Math.round(v), 0);
const days = (d: number) => (Number.isFinite(d) ? tr("{0} Tage", fmtNum(d, 1)) : tr("unbegrenzt"));

function initialView(): View {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    if (VIEWS.some(([k]) => k === v)) return v as View;
  } catch {
    // storage blocked: start with the first view
  }
  return "demand";
}

/** All changes of this tab, each one undo step */
function useElectricsEdit() {
  const pc = usePlanningCommit();
  const setP = (patch: Partial<Power>) => pc(tr("Strom"), (pl) => void (pl.power = { ...(pl.power ?? {}), ...patch }));
  const setSystem = (fn: (s: ElectricSystem) => void) =>
    pc(tr("Elektrik-Anlage"), (pl) => {
      pl.power ??= {};
      const s = structuredClone(pl.power.system ?? defaultSystem());
      fn(s);
      pl.power.system = s;
    });
  const setConsumers = (fn: (c: PowerConsumer[]) => void) =>
    pc(tr("Verbraucher"), (pl) => {
      pl.power ??= {};
      const list = structuredClone(pl.power.consumers ?? defaultConsumers());
      fn(list);
      pl.power.consumers = list;
    });
  const project = useStore((s) => s.project);
  // Circuits of consumers are "c:<id>" in a fixed installation and "<id>" behind a power station
  const consumerId = (circuit: string) => circuit.replace(/^c:/, "");
  const isConsumer = (circuit: string) => (project.planning?.power?.consumers ?? defaultConsumers()).some((c) => c.id === consumerId(circuit));
  const setCircuit = (id: string, patch: CircuitOverride) => {
    if (isConsumer(id) && patch.lengthM !== undefined) {
      setConsumers((l) => {
        const c = l.find((x) => x.id === consumerId(id));
        if (c) c.cableM = patch.lengthM!;
      });
      return;
    }
    setSystem((s) => {
      const all = (s.circuits ??= {});
      const next: CircuitOverride = { ...all[id], ...patch };
      for (const k of Object.keys(next) as (keyof CircuitOverride)[]) if (next[k] === undefined) delete next[k];
      if (Object.keys(next).length) all[id] = next;
      else delete all[id];
    });
  };
  const setLayout = (kind: "station" | "fixed", layout: SchematicLayout) =>
    pc(tr("Schaltplan anordnen"), (pl) => {
      pl.power ??= {};
      pl.power.layout = { ...pl.power.layout, [kind]: layout };
    });
  return { setP, setSystem, setConsumers, setCircuit, setLayout, isConsumer };
}
type Edit = ReturnType<typeof useElectricsEdit>;

function Issues({ r }: { r: PowerResult }) {
  return (
    <div data-testid="power-issues">
      {r.issues.map((i) => (
        <div key={i.text} className={`issue ${i.level === "err" ? "error" : i.level === "warn" ? "warning" : "ok"}`}>
          {i.text}
        </div>
      ))}
    </div>
  );
}

/* ---------------- battery level ---------------- */

const CW = 640;
const CH = 170;
const PAD = { l: 38, r: 10, t: 10, b: 22 };

function BatteryChart({ r }: { r: PowerResult }) {
  const sim = useMemo(() => simulateBattery(r.settings, 7), [r]);
  const [hover, setHover] = useState<number | null>(null);
  const last = sim.points.length - 1;
  const x = (h: number) => PAD.l + (h / last) * (CW - PAD.l - PAD.r);
  const y = (soc: number) => PAD.t + (1 - soc) * (CH - PAD.t - PAD.b);
  const line = sim.points.map((p) => `${x(p.h).toFixed(1)},${y(p.soc).toFixed(1)}`).join(" ");
  const clock = (h: number) => tr("Tag {0}, {1} Uhr", Math.floor((h + SIM_START_HOUR) / 24) + 1, (h + SIM_START_HOUR) % 24);
  const p = hover === null ? null : sim.points[hover];
  const min = sim.points.reduce((a, b) => (b.soc < a.soc ? b : a));
  const summary =
    sim.emptyAtH !== null
      ? tr("Der Akku ist an {0} zum ersten Mal leer.", clock(sim.emptyAtH))
      : tr("Der Akku hält die ganze Woche, tiefster Stand {0} % ({1}).", n0(min.soc * 100), clock(min.h));
  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const h = Math.round((((e.clientX - b.left) / b.width) * CW - PAD.l) / ((CW - PAD.l - PAD.r) / last));
    setHover(Math.min(last, Math.max(0, h)));
  };
  return (
    <figure className="soc-chart" data-testid="soc-chart">
      <figcaption>
        <b>{tr("Ladestand über eine Woche")}</b>
        <span className="hint">{p ? `${clock(p.h)}: ${n0(p.soc * 100)} % · ${tr("Verbrauch {0} Wh, Laden {1} Wh in dieser Stunde", n0(p.demandWh), n0(p.gainWh))}` : tr("Anteil der nutzbaren Kapazität, Start mit vollem Akku um 8 Uhr")}</span>
      </figcaption>
      <svg viewBox={`0 0 ${CW} ${CH}`} role="img" aria-label={summary} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        {[0, 0.5, 1].map((v) => (
          <g key={v}>
            <line className="soc-grid" x1={PAD.l} x2={CW - PAD.r} y1={y(v)} y2={y(v)} />
            <text className="soc-tick" x={PAD.l - 6} y={y(v) + 3.5} textAnchor="end">
              {v * 100} %
            </text>
          </g>
        ))}
        {Array.from({ length: 7 }, (_, d) => (
          <g key={d}>
            {d > 0 && <line className="soc-grid" x1={x(d * 24 - SIM_START_HOUR)} x2={x(d * 24 - SIM_START_HOUR)} y1={PAD.t} y2={CH - PAD.b} />}
            <text className="soc-tick" x={x(d * 24 + 12 - SIM_START_HOUR)} y={CH - 6} textAnchor="middle">
              {tr("Tag {0}", d + 1)}
            </text>
          </g>
        ))}
        <polygon className="soc-area" points={`${x(0)},${y(0)} ${line} ${x(last)},${y(0)}`} />
        <polyline className="soc-line" points={line} />
        {p && (
          <g>
            <line className="soc-cross" x1={x(p.h)} x2={x(p.h)} y1={PAD.t} y2={CH - PAD.b} />
            <circle className="soc-dot" cx={x(p.h)} cy={y(p.soc)} r={4.5} />
          </g>
        )}
      </svg>
      <p className="hint" data-testid="soc-summary">
        {summary}
        {r.netWhPerDay <= 0 && sim.wastedWhPerDay > 50 && ` ${tr("Im Schnitt {0} Wh pro Tag bleiben ungenutzt, weil der Akku voll ist.", n0(sim.wastedWhPerDay))}`}
      </p>
    </figure>
  );
}

/* ---------------- demand and charging ---------------- */

function ConsumerTable({ r, edit }: { r: PowerResult; edit: Edit }) {
  const { setConsumers: setC, setP } = edit;
  const list = r.settings.consumers;
  const add = (v: string) => {
    if (v === "") return;
    const t = v === "own" ? undefined : CONSUMER_TEMPLATES[Number(v)];
    setC((l) => void l.push({ ...(t ?? { label: tr("Neuer Verbraucher"), watts: 10, hoursPerDay: 1, duty: 1, voltage: 12 as const, cableM: 2 }), id: newId("c"), enabled: true }));
  };
  return (
    <>
      <h4>{tr("Verbraucher")}</h4>
      <div className="table-scroll">
        <table className="bom compact consumers">
          <thead>
            <tr>
              <th />
              <th>{tr("Gerät")}</th>
              <th className="num">{tr("Watt")}</th>
              <th className="num">{tr("h/Tag")}</th>
              <th className="num" title={tr("Anteil der Zeit, in der das Gerät wirklich läuft (Kompressor taktet)")}>{tr("Takt %")}</th>
              <th>{tr("Wann")}</th>
              <th>{tr("Spannung")}</th>
              <th className="num">{tr("Wh/Tag")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((c, i) => (
              <tr key={c.id} className={c.enabled ? "" : "muted"}>
                <td>
                  <input type="checkbox" checked={c.enabled} aria-label={tr("{0} mitrechnen", tr(c.label))} onChange={() => setC((l) => void (l[i]!.enabled = !l[i]!.enabled))} />
                </td>
                <td>
                  <input className="text" value={tr(c.label)} aria-label={tr("Gerät")} onChange={(e) => setC((l) => void (l[i]!.label = e.target.value))} />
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
                  <select value={consumerTime(c)} aria-label={tr("Wann")} onChange={(e) => setC((l) => void (l[i]!.time = e.target.value as ConsumerTime))}>
                    {Object.entries(TIME_LABEL).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select value={c.voltage} aria-label={tr("Spannung")} onChange={(e) => setC((l) => void (l[i]!.voltage = Number(e.target.value) as 12 | 230))}>
                    <option value={12}>12 V</option>
                    <option value={230}>230 V</option>
                  </select>
                </td>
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
      </div>
      <div className="row-btns">
        <select value="" onChange={(e) => add(e.target.value)} data-testid="add-consumer" aria-label={tr("＋ Verbraucher")}>
          <option value="">{tr("＋ Verbraucher")}</option>
          <option value="own">{tr("Eigenes Gerät")}</option>
          {CONSUMER_TEMPLATES.map((t, i) => (
            <option key={t.label} value={i}>
              {t.label} · {t.watts} W
            </option>
          ))}
        </select>
        <button onClick={() => setP({ consumers: defaultConsumers() })}>{tr("Standard")}</button>
        <span className="hint">{tr("Vorschläge mit typischen Werten, das Typenschild zählt.")}</span>
      </div>
    </>
  );
}

function DemandView({ r, edit }: { r: PowerResult; edit: Edit }) {
  const s = r.settings;
  const level = r.issues.some((i) => i.level === "err") ? "err" : r.issues.some((i) => i.level === "warn") ? "warn" : "ok";
  const on = s.consumers.filter((c) => c.enabled && consumerWhPerDay(c) > 0);
  return (
    <div className="plan-grid">
      <div>
        <div className="big-figures">
          <div className={`fig-card lvl-${level}`} data-testid="power-autonomy">
            <small>{tr("Autarkie mit Laden ({0} h Sonne)", fmtNum(s.sunHours, 1))}</small>
            <b>{days(r.autonomyDays)}</b>
            <small>{tr("ohne Nachladen {0} Tage", fmtNum(r.autonomyDaysNoCharge, 1))}</small>
          </div>
          <div className="fig-card">
            <small>{tr("Bedarf pro Tag")}</small>
            <b>{tr("{0} Wh", n0(r.dailyWh))}</b>
            <small>{tr("12 V {0} Wh · 230 V {1} Wh", n0(r.daily12Wh), n0(r.daily230Wh))}</small>
          </div>
          <div className={`fig-card lvl-${r.netWhPerDay <= 0 ? "ok" : "warn"}`} data-testid="power-gain">
            <small>{tr("Laden pro Tag")}</small>
            <b>{tr("{0} Wh", n0(r.gainWhPerDay))}</b>
            <small>{r.netWhPerDay <= 0 ? tr("deckt den Bedarf") : tr("es fehlen {0} Wh pro Tag", n0(r.netWhPerDay))}</small>
          </div>
        </div>
        <BatteryChart r={r} />
        <div className="stack-bar" title={tr("Anteil am Tagesbedarf")}>
          {on.map((c, i) => (
            <div key={c.id} style={{ flex: consumerWhPerDay(c) }} className={`seg seg-${i % 6}`} title={`${tr(c.label)}: ${n0(consumerWhPerDay(c))} Wh`}>
              <span>{tr(c.label).split(" (")[0]}</span>
            </div>
          ))}
        </div>
        <Issues r={r} />
        <ConsumerTable r={r} edit={edit} />
      </div>
      <div>
        <h4>{tr("Jahreszeit und Sonne")}</h4>
        <table className="bom compact" data-testid="season-table">
          <thead>
            <tr>
              <th>{tr("Jahreszeit")}</th>
              <th className="num">{tr("Solar/Tag")}</th>
              <th className="num">{tr("Autarkie")}</th>
            </tr>
          </thead>
          <tbody>
            {r.seasons.map((q) => (
              <tr key={q.id} className={s.sunHours === SEASONS[q.id].sunHours ? "selected" : ""}>
                <td>
                  <button className="link" onClick={() => edit.setP({ sunHours: SEASONS[q.id].sunHours })}>
                    {tr(SEASONS[q.id].label)}
                  </button>
                </td>
                <td className="num">{n0(q.solarWhPerDay)} Wh</td>
                <td className="num">{days(q.autonomyDays)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <NumberField label={tr("Sonnenstunden (Volllast)")} unit="h" value={s.sunHours} min={0} max={12} step={0.5} onCommit={(v) => edit.setP({ sunHours: v })} />
        <NumberField label={tr("Verlust durch Schatten")} unit="%" value={s.shadePct} min={0} max={100} step={5} onCommit={(v) => edit.setP({ shadePct: v })} />
        <h4>{tr("Ladequellen")}</h4>
        {r.sources.length ? (
          <table className="bom compact" data-testid="charge-sources">
            <thead>
              <tr>
                <th>{tr("Quelle")}</th>
                <th className="num">{tr("Wh/Tag")}</th>
                <th className="num">{tr("leer → voll")}</th>
              </tr>
            </thead>
            <tbody>
              {r.sources.map((q) => (
                <tr key={q.id}>
                  <td>{q.label}</td>
                  <td className="num">{n0(q.whPerDay)}</td>
                  <td className="num">{q.hoursToFull === null ? "–" : tr("{0} h", fmtNum(q.hoursToFull, 1))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="hint">{tr("Keine Ladequelle eingestellt. Unter „Anlage“ ergänzen.")}</p>
        )}
        {s.kind === "station" ? (
          <NumberField label={tr("Laden während der Fahrt")} unit={tr("Wh")} value={s.driveWhPerDay} min={0} onCommit={(v) => edit.setP({ driveWhPerDay: v })} />
        ) : (
          <>
            {s.system?.booster && <NumberField label={tr("Fahrzeit pro Tag")} unit="h" value={s.system.booster.hoursPerDay} min={0} max={24} step={0.5} onCommit={(v) => edit.setSystem((q) => void (q.booster && (q.booster.hoursPerDay = v)))} testId="e-drive-hours" />}
            {s.system?.shore && <NumberField label={tr("Landstrom pro Tag")} unit="h" value={s.system.shore.hoursPerDay} min={0} max={24} step={1} onCommit={(v) => edit.setSystem((q) => void (q.shore && (q.shore.hoursPerDay = v)))} />}
          </>
        )}
        <h4>{tr("Was brauche ich?")}</h4>
        <NumberField label={tr("Tage ohne jedes Laden")} unit="d" value={s.targetDays} min={0} max={60} step={1} onCommit={(v) => edit.setP({ targetDays: v })} testId="p-target-days" />
        <div className="derived" data-testid="power-recommend">
          <div className="kv">
            <span>{tr("Akku dafür")}</span>
            <b>
              {n0(r.recommend.batteryWh)} Wh
              {s.system && ` · ${n0(r.recommend.batteryWh / (CHEMISTRY[s.system.battery.chemistry].nominalV * (s.system.systemVoltage / 12)))} Ah`}
            </b>
          </div>
          <div className="kv">
            <span>{tr("Solar, das den Bedarf deckt")}</span>
            <b>{r.recommend.solarW === null ? "–" : `${n0(Math.ceil(r.recommend.solarW / 10) * 10)} Wp`}</b>
          </div>
          <p className="hint">{tr("Vorhanden: {0} Wh Akku, {1} Wp Solar.", n0(s.batteryWh), n0(s.solarW))}</p>
        </div>
        <p className="hint">{tr("Solar mit 75 % Systemwirkungsgrad, 230-V-Geräte mit 88 % Wechselrichter-Wirkungsgrad. Sonnenstunden = Volllaststunden in Deutschland bei flach liegendem Modul (Richtwerte).")}</p>
      </div>
    </div>
  );
}

/* ---------------- installation ---------------- */

function Card({ title, on, onToggle, testId, children }: { title: string; on?: boolean; onToggle?: (on: boolean) => void; testId?: string; children?: React.ReactNode }) {
  return (
    <section className={`el-card ${on === false ? "off" : ""}`} data-testid={testId}>
      <header>
        {onToggle ? (
          <label className="chk">
            <input type="checkbox" checked={on} onChange={(e) => onToggle(e.target.checked)} />
            <b>{title}</b>
          </label>
        ) : (
          <b>{title}</b>
        )}
      </header>
      {on !== false && children}
    </section>
  );
}

function StationForm({ r, edit }: { r: PowerResult; edit: Edit }) {
  const s = r.settings;
  const { setP } = edit;
  return (
    <div className="el-cards">
      <Card title={tr("Powerstation")}>
        <p className="hint">{tr("Quelle: {0}", s.batterySource)}</p>
        <NumberField label={tr("Akku")} unit={tr("Wh")} value={s.batteryWh} min={0} onCommit={(v) => setP({ batteryWh: v })} testId="p-battery" />
        <NumberField label={tr("Nutzbar")} unit="%" value={s.usablePct} min={10} max={100} onCommit={(v) => setP({ usablePct: v })} />
        <NumberField label={tr("Wechselrichter")} unit="W" value={s.inverterW} min={0} onCommit={(v) => setP({ inverterW: v })} />
        <NumberField label={tr("12-V-Ausgang max.")} unit="A" value={s.dc12MaxA} min={0} onCommit={(v) => setP({ dc12MaxA: v })} />
      </Card>
      <Card title={tr("Laden")}>
        <NumberField label={tr("Solar")} unit="W" value={s.solarW} min={0} onCommit={(v) => setP({ solarW: v })} testId="p-solar" />
        <NumberField label={tr("Laden während der Fahrt")} unit={tr("Wh")} value={s.driveWhPerDay} min={0} onCommit={(v) => setP({ driveWhPerDay: v })} />
      </Card>
    </div>
  );
}

function FixedForm({ r, edit }: { r: PowerResult; edit: Edit }) {
  const s = r.settings.system!;
  const e = r.electrics!;
  const { setSystem, setP } = edit;
  const chem = CHEMISTRY[s.battery.chemistry];
  const f = s.systemVoltage / 12;
  return (
    <>
      <h4>{tr("Schnellstart")}</h4>
      <div className="el-templates">
        {SYSTEM_TEMPLATES.map((t) => (
          <button key={t.id} className="lib-item" data-testid={`el-template-${t.id}`} onClick={() => setP({ system: t.build(), usablePct: undefined })}>
            {t.label}
            <small>{t.text}</small>
          </button>
        ))}
      </div>
      <div className="el-cards">
        <Card title={tr("Batterie")} testId="el-battery">
          <label className="field">
            <span className="field-label">{tr("Bordspannung")}</span>
            <select value={s.systemVoltage} data-testid="el-voltage" onChange={(ev) => setSystem((q) => void (q.systemVoltage = Number(ev.target.value) as 12 | 24))}>
              <option value={12}>12 V</option>
              <option value={24}>24 V</option>
            </select>
          </label>
          <label className="field">
            <span className="field-label">{tr("Typ")}</span>
            <select
              value={s.battery.chemistry}
              onChange={(ev) => {
                // The guide values of the old chemistry no longer apply
                const chemistry = ev.target.value as BatteryChemistry;
                setP({ usablePct: undefined, system: { ...s, battery: { chemistry, ah: s.battery.ah, count: s.battery.count } } });
              }}
            >
              {Object.entries(CHEMISTRY).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          <NumberField label={tr("Kapazität je Batterie")} unit="Ah" value={s.battery.ah} min={1} max={2000} step={10} onCommit={(v) => setSystem((q) => void (q.battery.ah = v))} testId="el-ah" />
          <NumberField label={tr("Batterien parallel")} unit="×" value={s.battery.count} min={1} max={16} onCommit={(v) => setSystem((q) => void (q.battery.count = Math.round(v)))} testId="el-count" />
          <NumberField label={tr("Nutzbar")} unit="%" value={r.settings.usablePct} min={10} max={100} onCommit={(v) => setP({ usablePct: v })} />
          <NumberField label={tr("Dauerstrom je Batterie (BMS)")} unit="A" value={s.battery.maxDischargeA ?? s.battery.ah * chem.dischargeC} min={1} onCommit={(v) => setSystem((q) => void (q.battery.maxDischargeA = v))} />
          <NumberField label={tr("Ladestrom je Batterie")} unit="A" value={s.battery.maxChargeA ?? s.battery.ah * chem.chargeC} min={1} onCommit={(v) => setSystem((q) => void (q.battery.maxChargeA = v))} />
          <div className="derived">
            <div className="kv">
              <span>{tr("Nutzbare Energie")}</span>
              <b>{n0(r.usableWh)} Wh</b>
            </div>
            <div className="kv">
              <span>{tr("Entnahme höchstens")}</span>
              <b>
                {n0(e.dischargeA)} / {n0(e.maxDischargeA)} A
              </b>
            </div>
            <div className="kv">
              <span>{tr("Laden höchstens")}</span>
              <b>
                {n0(e.chargeA)} / {n0(e.maxChargeA)} A
              </b>
            </div>
          </div>
        </Card>
        <Card title={tr("Wechselrichter (230 V)")} on={!!s.inverter} onToggle={(v) => setSystem((q) => void (q.inverter = v ? { ...DEFAULT_INVERTER } : undefined))} testId="el-inverter">
          {s.inverter && (
            <>
              <NumberField label={tr("Dauerleistung")} unit="W" value={s.inverter.watts} min={0} max={20000} step={100} onCommit={(v) => setSystem((q) => void (q.inverter!.watts = v))} testId="el-inv-watts" />
              <label className="chk">
                <input type="checkbox" checked={s.inverter.combi} onChange={(ev) => setSystem((q) => void (q.inverter!.combi = ev.target.checked))} />
                {tr("Kombigerät mit Ladegerät und Umschaltung")}
              </label>
              <NumberField label={tr("Eigenverbrauch")} unit="W" value={s.inverter.idleW} min={0} onCommit={(v) => setSystem((q) => void (q.inverter!.idleW = v))} />
              <NumberField label={tr("Eingeschaltet pro Tag")} unit="h" value={s.inverter.hoursOn} min={0} max={24} onCommit={(v) => setSystem((q) => void (q.inverter!.hoursOn = v))} />
            </>
          )}
        </Card>
        <Card title={tr("Solar")} on={!!s.solar} onToggle={(v) => setSystem((q) => void (q.solar = v ? { ...DEFAULT_SOLAR } : undefined))} testId="el-solar">
          {s.solar && (
            <>
              <NumberField label={tr("Leistung je Modul")} unit="Wp" value={s.solar.moduleWp} min={0} step={10} onCommit={(v) => setSystem((q) => void (q.solar!.moduleWp = v))} testId="el-wp" />
              <NumberField label={tr("Module in Reihe")} unit="×" value={s.solar.series} min={1} max={10} onCommit={(v) => setSystem((q) => void (q.solar!.series = Math.round(v)))} testId="el-series" />
              <NumberField label={tr("Stränge parallel")} unit="×" value={s.solar.parallel} min={1} max={10} onCommit={(v) => setSystem((q) => void (q.solar!.parallel = Math.round(v)))} />
              <NumberField label={tr("Leerlaufspannung Voc je Modul")} unit="V" value={s.solar.vocV} min={0} onCommit={(v) => setSystem((q) => void (q.solar!.vocV = v))} />
              <NumberField label={tr("Kurzschlussstrom Isc je Modul")} unit="A" value={s.solar.iscA} min={0} step={0.5} onCommit={(v) => setSystem((q) => void (q.solar!.iscA = v))} />
              <NumberField label={tr("Laderegler max. Spannung")} unit="V" value={s.solar.mpptMaxV} min={0} step={5} onCommit={(v) => setSystem((q) => void (q.solar!.mpptMaxV = v))} />
              <NumberField label={tr("Laderegler max. Strom")} unit="A" value={s.solar.mpptMaxA} min={0} step={5} onCommit={(v) => setSystem((q) => void (q.solar!.mpptMaxA = v))} />
              <p className="hint">{tr("Zusammen {0} Wp. Voc und Isc stehen auf dem Typenschild des Moduls.", n0(solarWp(s)))}</p>
            </>
          )}
        </Card>
        <Card title={tr("Ladebooster (Fahrt)")} on={!!s.booster} onToggle={(v) => setSystem((q) => void (q.booster = v ? { ...DEFAULT_BOOSTER } : undefined))} testId="el-booster">
          {s.booster && (
            <>
              <NumberField label={tr("Ladestrom")} unit="A" value={s.booster.amps} min={0} step={5} onCommit={(v) => setSystem((q) => void (q.booster!.amps = v))} />
              <NumberField label={tr("Fahrzeit pro Tag")} unit="h" value={s.booster.hoursPerDay} min={0} max={24} step={0.5} onCommit={(v) => setSystem((q) => void (q.booster!.hoursPerDay = v))} />
            </>
          )}
        </Card>
        <Card title={tr("Landstrom")} on={!!s.shore} onToggle={(v) => setSystem((q) => void (q.shore = v ? { ...DEFAULT_SHORE } : undefined))} testId="el-shore">
          {s.shore && (
            <>
              <NumberField label={tr("Ladestrom")} unit="A" value={s.shore.chargerA} min={0} step={5} onCommit={(v) => setSystem((q) => void (q.shore!.chargerA = v))} />
              <NumberField label={tr("Am Netz pro Tag")} unit="h" value={s.shore.hoursPerDay} min={0} max={24} onCommit={(v) => setSystem((q) => void (q.shore!.hoursPerDay = v))} />
              <p className="hint">{tr("Etwa {0} W aus der Steckdose.", n0((s.shore.chargerA * 13.5 * f) / 0.9))}</p>
            </>
          )}
        </Card>
        <Card title={tr("Verlegung")} testId="el-conditions">
          <NumberField label={tr("Umgebung höchstens")} unit="°C" value={s.ambientC ?? DEFAULT_AMBIENT_C} min={20} max={65} step={5} onCommit={(v) => setSystem((q) => void (q.ambientC = v))} testId="el-ambient" />
          <label className="chk">
            <input type="checkbox" checked={!!s.bundled} onChange={(ev) => setSystem((q) => void (q.bundled = ev.target.checked))} data-testid="el-bundled" />
            {tr("Mehrere belastete Leitungen gebündelt")}
          </label>
          <p className="hint">{tr("Hinter der Verkleidung wird es im Sommer bis 50 °C warm. Wärme und Bündelung senken, was ein Kabel tragen darf.")}</p>
        </Card>
      </div>
    </>
  );
}

const ROW_STATUS: Record<DeviceRow["status"], { cls: string; text: string }> = {
  ok: { cls: "st-ok", text: tr("im Van") },
  unplaced: { cls: "st-open", text: tr("noch nicht im Van") },
  differs: { cls: "st-warn", text: tr("weicht ab") },
  extra: { cls: "st-warn", text: tr("nicht im Plan") },
};

/** Real devices for the plan: choose from the library, place them in the van, or take the placed ones over. */
function DevicesPanel({ r, edit }: { r: PowerResult; edit: Edit }) {
  const project = useStore((s) => s.project);
  const s = r.settings.system!;
  const rows = useMemo(() => deviceRows(project, s), [project, s]);
  const { setSystem } = edit;
  const missing = rows.flatMap((x) => (x.status === "unplaced" && x.chosen ? [{ productId: x.chosen.id, count: x.needed }] : []));
  const open = rows.filter((x) => x.status === "unplaced" && !x.chosen);
  const suggestions = open.map((x) => suggestDevice(x.role, s)).filter((p): p is ElectricProduct => !!p);
  const totals = placedTotals(rows);
  const roof = useMemo(() => roofLoad(project), [project]);
  const option = (p: ElectricProduct) => {
    const n = p.kind === "solar" && !matchesPlan(p, s) ? solarPieces(p, s) : piecesNeeded(p, s);
    return `${n > 1 ? `${n} × ` : ""}${productLabel(p)}`;
  };
  return (
    <section className="el-devices" data-testid="el-devices">
      <h4>{tr("Geräte im Van")}</h4>
      <p className="hint">{tr("Wähle echte Geräte aus der Bibliothek. Ihre Werte übernimmt der Plan, und im Van zählen sie bei Gewicht und Kosten mit.")}</p>
      <div className="el-device-list">
        {rows.map((x) => (
          <div key={x.role} className="el-device" data-testid={`el-device-${x.role}`}>
            <div className="el-device-head">
              <b>{ROLE_LABEL[x.role]}</b>
              <span className={`el-status ${ROW_STATUS[x.status].cls}`}>{ROW_STATUS[x.status].text}</span>
            </div>
            {x.status !== "extra" && (
              <select
                value={x.chosen?.id ?? ""}
                aria-label={ROLE_LABEL[x.role]}
                data-testid={`el-pick-${x.role}`}
                onChange={(ev) => {
                  const p = productsForRole(x.role, s).find((q) => q.id === ev.target.value);
                  if (p) setSystem((q) => applyDevice(q, p));
                }}
              >
                {!x.chosen && <option value="">{tr("Eigene Werte – Gerät wählen …")}</option>}
                {productsForRole(x.role, s).map((p) => (
                  <option key={p.id} value={p.id}>
                    {option(p)}
                  </option>
                ))}
              </select>
            )}
            {x.chosen && <small className="hint">{productFacts(x.chosen)}</small>}
            {(x.status === "differs" || x.status === "extra") && (
              <small className="el-device-placed">{tr("Im Van: {0}", x.placed.map((d) => `${d.nodeIds.length} × ${productLabel(d.product)}`).join(", "))}</small>
            )}
            {x.status === "unplaced" && x.chosen && (
              <button className="small" data-testid={`el-place-${x.role}`} onClick={() => actions.addProducts([{ productId: x.chosen!.id, count: x.needed }])}>
                {x.role === "solar" ? tr("Aufs Dach setzen") : x.needed > 1 ? tr("{0} Stück in den Van stellen", x.needed) : tr("In den Van stellen")}
              </button>
            )}
            {(x.status === "differs" || x.status === "extra") && (
              <button className="small" data-testid={`el-adopt-${x.role}`} onClick={() => setSystem((q) => adoptPlaced(q, x.placed))}>
                {tr("Plan an den Van anpassen")}
              </button>
            )}
          </div>
        ))}
      </div>
      {roof && (
        <p className="hint" data-testid="el-roof">
          {tr("Auf dem Dach: {0} kg Module, Fahrzeughöhe damit etwa {1} m. Zulässige Dachlast im Fahrzeughandbuch prüfen, Halter und Kleber zählen mit.", fmtNum(roof.kg, 1), fmtNum(roof.heightMm / 1000, 2))}
        </p>
      )}
      <div className="el-device-foot">
        {suggestions.length > 0 && (
          <button data-testid="el-suggest" onClick={() => setSystem((q) => suggestions.forEach((p) => applyDevice(q, p)))}>
            {tr("Passende Geräte vorschlagen")}
          </button>
        )}
        {missing.length > 1 && (
          <button className="primary" data-testid="el-place-all" onClick={() => actions.addProducts(missing)}>
            {tr("Alle fehlenden in den Van stellen")}
          </button>
        )}
        {totals.kg > 0 && (
          <span data-testid="el-device-totals">
            {tr("Im Van: {0} kg, ca. {1} €", fmtNum(totals.kg, 1), n0(totals.eur))}
            {totals.unpriced > 0 && ` ${tr("({0} ohne Preis)", totals.unpriced)}`}
          </span>
        )}
      </div>
      <p className="hint">{tr("Kabel, Halter und Kleinteile sind hier noch nicht enthalten.")}</p>
    </section>
  );
}

function SystemView({ r, edit }: { r: PowerResult; edit: Edit }) {
  return (
    <div className="plan-grid">
      <div>{r.settings.kind === "fixed" ? <FixedForm r={r} edit={edit} /> : <StationForm r={r} edit={edit} />}</div>
      <div>
        {r.settings.system && <DevicesPanel r={r} edit={edit} />}
        <h4>{tr("Prüfung")}</h4>
        <Issues r={r} />
        <SafetyBox r={r} />
      </div>
    </div>
  );
}

function SafetyBox({ r }: { r: PowerResult }) {
  return (
    <div className="el-safety" data-testid="el-safety">
      <b>{tr("Planungshilfe, kein Prüfprotokoll")}</b>
      <p>{tr("Falsche Kabel oder Sicherungen können einen Brand auslösen. VanForge rechnet mit Richtwerten, die Handbücher deiner Geräte gehen immer vor. Lass die Anlage vor dem ersten Einschalten von einer Elektrofachkraft prüfen.")}</p>
      {r.settings.system && (
        <ul>
          {safetyNotes(r.settings.system).map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------------- circuits ---------------- */

const SIZES = CABLE_SIZES.filter((a) => a >= MIN_AREA);

function AreaSelect({ c, edit }: { c: CableResult; edit: Edit }) {
  return (
    <select value={c.areaMm2 === c.suggestedAreaMm2 ? "" : c.areaMm2} aria-label={tr("Querschnitt")} data-testid={`area-${c.id}`} onChange={(e) => edit.setCircuit(c.id, { areaMm2: e.target.value === "" ? undefined : Number(e.target.value) })}>
      <option value="">{tr("Vorschlag: {0} mm²", fmtNum(c.suggestedAreaMm2, 2))}</option>
      {SIZES.map((a) => (
        <option key={a} value={a}>
          {fmtNum(a, 2)} mm²
        </option>
      ))}
    </select>
  );
}

function FuseSelect({ c, edit }: { c: CableResult; edit: Edit }) {
  if (!c.suggestedFuseA) return <span className="hint">–</span>;
  return (
    <select value={c.fuseA === c.suggestedFuseA ? "" : c.fuseA} aria-label={tr("Sicherung")} data-testid={`fuse-${c.id}`} onChange={(e) => edit.setCircuit(c.id, { fuseA: e.target.value === "" ? undefined : Number(e.target.value) })}>
      <option value="">{tr("Vorschlag: {0} A", fmtNum(c.suggestedFuseA, 1))}</option>
      {FUSES.map((a) => (
        <option key={a} value={a}>
          {fmtNum(a, 1)} A
        </option>
      ))}
    </select>
  );
}

function CablesView({ r, edit }: { r: PowerResult; edit: Edit }) {
  const fixed = !!r.electrics;
  const parts = r.electrics ? electricsParts(r.electrics, chosenDevices(r.electrics.system)) : [];
  const groups = [
    ["devices", tr("Geräte")],
    ["protection", tr("Schutz und Verteilung")],
    ["cables", tr("Kabel")],
  ] as const;
  return (
    <div>
      <h4>{tr("Kabel und Sicherungen")}</h4>
      <div className="table-scroll">
        <table className="bom compact cables" data-testid="cable-table">
          <thead>
            <tr>
              <th>{tr("Leitung")}</th>
              <th className="num">{tr("Strom")}</th>
              <th className="num">{tr("Länge")}</th>
              <th className="num">{tr("Querschnitt")}</th>
              <th className="num">{tr("Sicherung")}</th>
              <th className="num">{tr("Spannungsfall")}</th>
              {fixed && <th className="num">{tr("trägt")}</th>}
            </tr>
          </thead>
          <tbody>
            {r.cables.map((c) => (
              <tr key={c.id} className={c.problems.length ? "problem" : ""}>
                <td>
                  {tr(c.label)}
                  {c.note && <small className="hint"> {c.note}</small>}
                </td>
                <td className="num">{fmtNum(c.currentA, 1)} A</td>
                <td className="num">{fixed || edit.isConsumer(c.id) ? <NumberField label="" unit="m" value={c.lengthM} min={0} max={50} step={0.5} onCommit={(v) => edit.setCircuit(c.id, { lengthM: v })} /> : `${fmtNum(c.lengthM, 1)} m`}</td>
                <td className="num">
                  {fixed && c.parallel > 1 && `${c.parallel} × `}
                  {fixed ? <AreaSelect c={c} edit={edit} /> : <b>{cableText(c)}</b>}
                </td>
                <td className="num">
                  {fixed && c.parallel > 1 && `${c.parallel} × `}
                  {fixed ? <FuseSelect c={c} edit={edit} /> : <b>{fuseText(c)}</b>}
                </td>
                <td className="num">{fmtNum(c.dropPct, 1)} %</td>
                {fixed && <td className="num">{n0(c.ampacityA)} A</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">{tr("Länge = einfache Strecke, Plus und Minus sind eingerechnet. Regel je Leitung: Strom × 1,25 ≤ Sicherung ≤ was das Kabel trägt. Grundlage: Richtwerte nach DIN VDE 0298-4 für einzeln verlegte Kupferkabel, umgerechnet auf {0} °C. 230-V-Teil und Landstrom von einer Elektrofachkraft prüfen lassen.", r.settings.system?.ambientC ?? DEFAULT_AMBIENT_C)}</p>
      <Issues r={r} />
      {fixed && (
        <>
          <h4>{tr("Teileliste")}</h4>
          <div className="el-parts" data-testid="el-parts">
            {groups.map(([g, label]) => (
              <table key={g} className="bom compact">
                <thead>
                  <tr>
                    <th>{label}</th>
                    <th className="num">{tr("Menge")}</th>
                  </tr>
                </thead>
                <tbody>
                  {parts
                    .filter((x) => x.group === g)
                    .map((x) => (
                      <tr key={x.label}>
                        <td>{x.label}</td>
                        <td className="num">{x.qty}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            ))}
          </div>
        </>
      )}
      <SafetyBox r={r} />
    </div>
  );
}

/* ---------------- circuit diagram ---------------- */

/** Rasterises the diagram for the PDF; twice the drawing size keeps the small labels readable in print. */
async function svgToPng(svg: string, width: number, height: number): Promise<string> {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("SVG"));
      img.src = url;
    });
    const cv = document.createElement("canvas");
    cv.width = width * 2;
    cv.height = height * 2;
    const g = cv.getContext("2d");
    if (!g) throw new Error("Canvas");
    g.drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function DiagramView({ r, edit }: { r: PowerResult; edit: Edit }) {
  const project = useStore((s) => s.project);
  const toast = useStore((s) => s.toast);
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const grab = useRef<{ id: string | null; circuit: string | null; dx: number; dy: number; sx: number; sy: number; moved: boolean } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const layout = r.settings.layout;
  const sc = useMemo(() => buildSchematic(r, drag ? { ...layout, [drag.id]: { x: drag.x, y: drag.y } } : layout), [r, layout, drag]);
  const problems = useMemo(() => new Set((r.electrics?.issues ?? []).flatMap((i) => (i.circuit ? [i.circuit] : []))), [r]);
  const markup = useMemo(() => schematicMarkup(sc, { selected, problems }), [sc, selected, problems]);
  const circuit = r.cables.find((c) => c.id === selected);
  const title = tr(project.meta.name);

  const toSheet = (e: PointerEvent) => {
    const m = svg.current!.getScreenCTM()!.inverse();
    return { x: e.clientX * m.a + m.e, y: e.clientY * m.d + m.f };
  };
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const t = e.target as Element;
    const el = t.closest<SVGGElement>("[data-sym]");
    const sym = el?.dataset.movable ? sc.symbols.find((s) => s.id === el.dataset.sym) : undefined;
    const p = toSheet(e);
    grab.current = { id: sym?.id ?? null, circuit: t.closest<SVGGElement>("[data-circuit]")?.dataset.circuit ?? null, dx: sym ? sym.x - p.x : 0, dy: sym ? sym.y - p.y : 0, sx: e.clientX, sy: e.clientY, moved: false };
    if (sym) e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const g = grab.current;
    if (!g?.id) return;
    if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 5) return;
    g.moved = true;
    const p = toSheet(e);
    // 10 px raster keeps symbols easy to line up
    setDrag({ id: g.id, x: Math.round((p.x + g.dx) / 10) * 10, y: Math.round((p.y + g.dy) / 10) * 10 });
  };
  const up = () => {
    const g = grab.current;
    grab.current = null;
    if (!g) return;
    if (g.moved && drag) {
      // Store the position after clamping, so the next drag starts where the symbol really is
      const s = sc.symbols.find((q) => q.id === drag.id);
      if (s) edit.setLayout(r.settings.kind, { ...layout, [s.id]: { x: s.x, y: s.y } });
    } else if (!g.moved) setSelected(g.circuit);
    setDrag(null);
  };
  const cancel = () => {
    grab.current = null;
    setDrag(null);
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape" && selected) {
      e.stopPropagation();
      setSelected(null);
    }
  };

  const file = () => schematicSvg(sc, tr("Schaltplan: {0}", title));
  const exportSvg = async () => {
    const f = await exportFile(tr("{0} – Schaltplan.svg", title), file(), "SVG", "svg");
    if (f) toast("success", tr("Schaltplan exportiert: {0}", f));
  };
  const exportPdf = async () => {
    const text = file();
    const [, w, h] = /viewBox="0 0 (\d+) (\d+)"/.exec(text)!;
    let png: string;
    try {
      png = await svgToPng(text, Number(w), Number(h));
    } catch {
      toast("error", tr("Der Schaltplan konnte nicht gezeichnet werden. Bitte als SVG exportieren."));
      return;
    }
    const f = await exportFile(tr("{0} – Schaltplan.pdf", title), electricsPdf({ projectName: title, power: r, diagram: { png, width: Number(w), height: Number(h) } }), "PDF", "pdf");
    if (f) toast("success", tr("Schaltplan exportiert: {0}", f));
  };

  return (
    <div className="el-diagram" onKeyDown={key}>
      <div className="row-btns">
        <button onClick={() => setZoom((z) => Math.max(0.4, (z ?? 1) / 1.25))} aria-label={tr("Verkleinern")} title={tr("Verkleinern")}>
          −
        </button>
        <button onClick={() => setZoom((z) => Math.min(3, (z ?? 1) * 1.25))} aria-label={tr("Vergrößern")} title={tr("Vergrößern")}>
          ＋
        </button>
        <button onClick={() => setZoom(null)} className={zoom === null ? "active" : ""}>
          {tr("Einpassen")}
        </button>
        <button onClick={() => edit.setLayout(r.settings.kind, {})} disabled={!Object.keys(layout).length} data-testid="el-reset-layout">
          {tr("Automatisch anordnen")}
        </button>
        <span className="grow" />
        <button onClick={() => void exportSvg()} data-testid="el-svg">
          SVG
        </button>
        <button className="primary" onClick={() => void exportPdf()} data-testid="el-pdf">
          {tr("Schaltplan als PDF")}
        </button>
      </div>
      <div className="el-split">
        <div className="el-sheet">
          <svg
            ref={svg}
            viewBox={`0 0 ${sc.width} ${sc.height}`}
            style={zoom === null ? { width: "100%" } : { width: sc.width * zoom }}
            data-testid="schematic"
            role="img"
            aria-label={tr("Schaltplan")}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={cancel}
            dangerouslySetInnerHTML={{ __html: markup }}
          />
        </div>
        <aside className="el-inspector" data-testid="el-inspector">
          {circuit ? (
            <>
              <h4>{tr(circuit.label)}</h4>
              <div className="derived">
                <div className="kv">
                  <span>{tr("Strom höchstens")}</span>
                  <b>{fmtNum(circuit.currentA, 1)} A</b>
                </div>
                <div className="kv">
                  <span>{tr("Kabel trägt")}</span>
                  <b>{n0(circuit.ampacityA)} A</b>
                </div>
                <div className="kv">
                  <span>{tr("Spannungsfall")}</span>
                  <b>
                    {fmtNum(circuit.dropPct, 1)} % ({tr("Ziel ≤ {0} %", fmtNum(circuit.maxDropPct, 1))})
                  </b>
                </div>
              </div>
              {r.electrics ? (
                <>
                  <NumberField label={tr("Länge (einfach)")} unit="m" value={circuit.lengthM} min={0} max={50} step={0.5} onCommit={(v) => edit.setCircuit(circuit.id, { lengthM: v })} testId="insp-length" />
                  <label className="field">
                    <span className="field-label">{tr("Querschnitt")}</span>
                    <AreaSelect c={circuit} edit={edit} />
                  </label>
                  <label className="field">
                    <span className="field-label">{tr("Sicherung")}</span>
                    <FuseSelect c={circuit} edit={edit} />
                  </label>
                </>
              ) : (
                <div className="kv">
                  <span>{cableText(circuit)}</span>
                  <b>{fuseText(circuit)}</b>
                </div>
              )}
              {circuit.parallel > 1 && <p className="hint">{tr("Zwei gleiche, gleich lange Kabel parallel, jedes mit eigener Sicherung.")}</p>}
              {circuit.note && <p className="hint">{circuit.note}</p>}
              {r.electrics?.issues
                .filter((i) => i.circuit === circuit.id)
                .map((i) => (
                  <div key={i.text} className={`issue ${i.level === "err" ? "error" : "warning"}`}>
                    {i.text}
                  </div>
                ))}
            </>
          ) : (
            <>
              <h4>{tr("Leitung auswählen")}</h4>
              <p className="hint">{tr("Kabel, Sicherung oder Gerät antippen, um Länge, Querschnitt und Sicherung zu ändern. Geräte lassen sich verschieben, die Leitungen folgen.")}</p>
              {r.settings.kind === "station" && <p className="hint">{tr("Du planst mit einer Powerstation. Für Batterie, Laderegler und Sammelschienen oben auf „Feste Anlage“ umschalten.")}</p>}
              <Issues r={r} />
            </>
          )}
          <p className="el-disclaimer">{tr("Planungshilfe mit Richtwerten. Vor dem Bau die Handbücher prüfen und die Anlage von einer Elektrofachkraft abnehmen lassen.")}</p>
        </aside>
      </div>
    </div>
  );
}

/* ---------------- tab ---------------- */

export function ElectricsTab() {
  const project = useStore((s) => s.project);
  const r = useMemo(() => computePower(project), [project]);
  const edit = useElectricsEdit();
  const [view, setViewState] = useState<View>(initialView);
  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      // storage blocked: the choice lasts until the dialog closes
    }
  };
  const kind = r.settings.kind;
  const setKind = (k: "station" | "fixed") => {
    if (k === kind) return;
    edit.setP({ kind: k, usablePct: undefined, ...(k === "fixed" && !project.planning?.power?.system ? { system: defaultSystem() } : {}) });
  };
  return (
    <div>
      <div className="el-head">
        <div className="seg-ctl" role="group" aria-label={tr("Art der Stromversorgung")}>
          <button className={kind === "station" ? "active" : ""} aria-pressed={kind === "station"} onClick={() => setKind("station")} data-testid="el-kind-station">
            {tr("Powerstation")}
          </button>
          <button className={kind === "fixed" ? "active" : ""} aria-pressed={kind === "fixed"} onClick={() => setKind("fixed")} data-testid="el-kind-fixed">
            {tr("Feste Anlage")}
          </button>
        </div>
        <div className="tabs el-views" role="tablist">
          {VIEWS.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={view === k} className={view === k ? "active" : ""} onClick={() => setView(k)} data-testid={`el-view-${k}`}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {view === "demand" && <DemandView r={r} edit={edit} />}
      {view === "system" && <SystemView r={r} edit={edit} />}
      {view === "diagram" && <DiagramView r={r} edit={edit} />}
      {view === "cables" && <CablesView r={r} edit={edit} />}
    </div>
  );
}
