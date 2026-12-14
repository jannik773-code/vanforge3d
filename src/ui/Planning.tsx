import { useEffect, useMemo, useState } from "react";
import { computeCutPlan, cutPlanToCsv, cutTemplates, resolveCut, type CutGroup } from "../core/cutlist";
import { armaflexUsage } from "../core/insulation";
import { cutSvgPath, rotateCut90, templatesToDxf, templatesToSvg } from "../core/panelCut";
import { buildInstructions } from "../core/instructions";
import type { LoadItem, PlanningData, PowerConsumer, Project } from "../core/model";
import { computePower, consumerWhPerDay, defaultConsumers, SEASONS } from "../core/power";
import { computeRegistration, type RegCheck } from "../core/registration";
import { encodeShare, extractShareCode, decodeShare, shareUrl } from "../core/share";
import { computeWeight, defaultLoads, WEIGHT_DEFAULTS, type Level, type WeightResult } from "../core/weight";
import { newId } from "../core/ids";
import { exportFile, isTauri } from "../io/files";
import { cutPlanPdf, instructionsPdf } from "../io/pdf";
import { canMakeViewerFile, viewerHtml } from "../io/selfHtml";
import { useVehicle } from "../state/derived";
import { useStore, type PlanningTab } from "../state/store";
import { isEmbedded } from "./confirm";
import { Modal } from "./Dialogs";
import { NumberField, fmtNum } from "./NumberField";

/** Online-Kopie der Browser-Version (Claude-Artifact); Ziel für Links aus Desktop-App und lokaler Datei */
export const ONLINE_URL = "https://claude.ai/artifact/M34FZjXJcAABagSSQhbShh";

const n0 = (v: number) => fmtNum(Math.round(v), 0);
const LEVEL_TEXT: Record<Level, string> = { ok: "im Rahmen", warn: "knapp", err: "überschritten", unknown: "unbekannt" };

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
    <button className={`weight-pill lvl-${worst}`} onClick={() => setUi({ dialog: "planning", planningTab: "weight" })} title="Gewicht und Achslasten (live) – Klick öffnet die Details" data-testid="weight-pill">
      <span className={`dot lvl-${w.payloadLevel}`} />
      {w.remainingKg != null ? `${n0(w.remainingKg)} kg frei` : "Zuladung ?"}
      <span className={`dot lvl-${w.front.level}`} />
      VA {w.front.pct != null ? `${n0(w.front.pct)} %` : "?"}
      <span className={`dot lvl-${w.rear.level}`} />
      HA {w.rear.pct != null ? `${n0(w.rear.pct)} %` : "?"}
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
    "Armaflex-Verbrauch (Nettofläche, ohne Verschnitt):",
    ...u.rows.map((r) => `${fmtNum(r.thickness, 0)} mm: ${m2(r.totalM2)} m²${r.pieces ? ` – ${r.pieces} Zuschnitt${r.pieces > 1 ? "e" : ""} ${m2(r.piecesM2)} m²` : ""}${r.layersM2 ? ` – Schichten ${m2(r.layersM2)} m²` : ""} ≈ ${Math.ceil(r.totalM2 / 2)} Platte(n) 2 × 1 m`),
    `Gesamt ${m2(u.totalM2)} m² · Klick: Stückliste`,
  ].join("\n");
  return (
    <button className="weight-pill arma-pill" onClick={() => setUi({ dialog: "bom" })} title={tip} data-testid="armaflex-pill">
      <span className="arma-dot" />
      Armaflex {u.rows.map((r) => `${fmtNum(r.thickness, 0)} mm ${m2(r.totalM2)} m²`).join(" · ")}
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
    <svg className="sideview" viewBox={`0 0 ${W} 120`} role="img" aria-label="Lage der Gewichte zwischen den Achsen">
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
              {i.label}: {fmtNum(i.kg, 1)} kg bei {n0(i.y)} mm
            </title>
          </circle>
        ))}
    </svg>
  );
}

function WeightTab() {
  const w = useWeight();
  const project = useStore((s) => s.project);
  const pc = usePlanningCommit();
  const ws = project.planning?.weight ?? {};
  const loads: LoadItem[] = ws.loads ?? defaultLoads();
  const setLoads = (fn: (l: LoadItem[]) => void) =>
    pc("Beladung", (pl) => {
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
            <small>Reserve bis {w.gvwKg != null ? `${n0(w.gvwKg)} kg` : "F.2"}</small>
            <b>{w.remainingKg != null ? `${n0(w.remainingKg)} kg` : "?"}</b>
            <small>von {w.payloadKg != null ? `${n0(w.payloadKg)} kg` : "?"} Zuladung · {LEVEL_TEXT[w.payloadLevel]}</small>
          </div>
          <div className="fig-card">
            <small>Gesamtmasse fahrbereit</small>
            <b>{w.totalKg != null ? `${n0(w.totalKg)} kg` : "?"}</b>
            <small>
              Leer {w.emptyKg != null ? n0(w.emptyKg) : "?"} + Ausbau {n0(w.buildKg)} + Dämmung {n0(w.layersKg)} + Beladung {n0(w.loadKg)}
            </small>
          </div>
        </div>
        <Meter label={`Vorderachse ${n0(w.front.kg)} / ${n0(w.front.maxKg ?? 0)} kg`} pct={w.front.pct} level={w.front.level} text={w.front.pct != null ? `${n0(w.front.pct)} %` : "?"} />
        <Meter label={`Hinterachse ${n0(w.rear.kg)} / ${n0(w.rear.maxKg ?? 0)} kg`} pct={w.rear.pct} level={w.rear.level} text={w.rear.pct != null ? `${n0(w.rear.pct)} %` : "?"} />
        <p className="hint">
          Anteil Vorderachse {w.frontSharePct != null ? `${fmtNum(w.frontSharePct, 1)} %` : "?"} (für Wohnmobile mindestens 30 %). Ampel: grün bis 90 %, gelb bis 100 %, rot darüber.
        </p>
        <SideView w={w} />
        <h4>Größte Posten</h4>
        <table className="bom compact">
          <thead>
            <tr>
              <th>Posten</th>
              <th className="num">kg</th>
              <th className="num">ab Ladekante</th>
              <th className="num">davon vorne</th>
            </tr>
          </thead>
          <tbody>
            {w.items.slice(0, 14).map((i, k) => (
              <tr key={k}>
                <td>
                  <span className={`tag tag-${i.source}`}>{i.source === "einbau" ? "Ausbau" : i.source === "schicht" ? "Dämmung" : "Beladung"}</span> {i.label}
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
        <h4>Fahrzeug (Zulassungsbescheinigung)</h4>
        <NumberField label="Zul. Achslast vorne (8.1)" unit="kg" value={ws.axleFrontMaxKg ?? WEIGHT_DEFAULTS.axleFrontMaxKg} min={300} onCommit={(v) => setW({ axleFrontMaxKg: v })} testId="w-axle-front" />
        <NumberField label="Zul. Achslast hinten (8.2)" unit="kg" value={ws.axleRearMaxKg ?? WEIGHT_DEFAULTS.axleRearMaxKg} min={300} onCommit={(v) => setW({ axleRearMaxKg: v })} />
        <NumberField label="Vorderachse leer (gewogen)" unit="kg" value={ws.emptyFrontKg ?? Math.round((w.emptyKg ?? 0) * WEIGHT_DEFAULTS.emptyFrontShare)} min={100} onCommit={(v) => setW({ emptyFrontKg: v })} />
        <NumberField label="Sitzplätze (S.1)" unit="" value={ws.seats ?? WEIGHT_DEFAULTS.seats} min={1} max={9} onCommit={(v) => setW({ seats: Math.round(v) })} />
        <p className="hint">
          {ws.axleFrontMaxKg || ws.axleRearMaxKg ? "" : "Zulässige Achslasten laut Fahrzeugschein (8.1 = 1.200 kg, 8.2 = 1.400 kg). "}
          {w.emptyFrontEstimated ? "Achslastverteilung leer GESCHÄTZT (60 % vorne) – beim Wiegen vorne einzeln messen. " : ""}F.2 und G stehen im Reiter Fahrzeug. G enthält Fahrer (75 kg) und Tank.
        </p>
        <h4>Beladung unterwegs</h4>
        <div className="load-list">
          {loads.map((l, i) => (
            <div key={l.id} className="load-row">
              <input type="checkbox" checked={l.enabled} onChange={() => setLoads((ls) => void (ls[i]!.enabled = !ls[i]!.enabled))} title="mitrechnen" />
              <input className="text" value={l.label} onChange={(e) => setLoads((ls) => void (ls[i]!.label = e.target.value))} />
              <NumberField label="" unit="kg" value={l.kg} min={0} onCommit={(v) => setLoads((ls) => void (ls[i]!.kg = v))} />
              <NumberField label="" unit="mm" value={l.y} title="Schwerpunkt ab hinterer Ladekante (Y)" onCommit={(v) => setLoads((ls) => void (ls[i]!.y = v))} />
              <button className="icon" title="Entfernen" onClick={() => setLoads((ls) => void ls.splice(i, 1))}>
                ✕
              </button>
            </div>
          ))}
        </div>
        <div className="row-btns">
          <button onClick={() => setLoads((ls) => void ls.push({ id: newId("l"), label: "Neue Last", kg: 10, y: 1000, enabled: true }))}>＋ Last</button>
          <button onClick={() => setW({ loads: defaultLoads() })}>Standard</button>
        </div>
        <p className="hint">Lage: Abstand ab hinterer Ladekante. Hinterachse bei {n0(w.rearAxleY)} mm (Radkastenmitte, GESCHÄTZT), Vorderachse bei {n0(w.frontAxleY)} mm, Beifahrersitz ca. {n0(2417)} mm.</p>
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
  const setP = (patch: Partial<NonNullable<PlanningData["power"]>>) => pc("Strom", (pl) => void (pl.power = { ...(pl.power ?? {}), ...patch }));
  const setC = (fn: (c: PowerConsumer[]) => void) =>
    pc("Verbraucher", (pl) => {
      pl.power ??= {};
      const list = structuredClone(pl.power.consumers ?? defaultConsumers());
      fn(list);
      pl.power.consumers = list;
    });
  const autonomy = Number.isFinite(r.autonomyDays) ? `${fmtNum(r.autonomyDays, 1)} Tage` : "unbegrenzt";
  const level: Level = r.issues.some((i) => i.level === "err") ? "err" : r.issues.some((i) => i.level === "warn") ? "warn" : "ok";
  return (
    <div className="plan-grid">
      <div>
        <div className="big-figures">
          <div className={`fig-card lvl-${level}`} data-testid="power-autonomy">
            <small>Autarkie mit Solar ({fmtNum(s.sunHours, 1)} h Sonne)</small>
            <b>{autonomy}</b>
            <small>ohne Nachladen {fmtNum(r.autonomyDaysNoCharge, 1)} Tage</small>
          </div>
          <div className="fig-card">
            <small>Bedarf pro Tag</small>
            <b>{n0(r.dailyWh)} Wh</b>
            <small>
              12 V {n0(r.daily12Wh)} Wh · 230 V {n0(r.daily230Wh)} Wh · Solar +{n0(r.solarWhPerDay)} Wh
            </small>
          </div>
        </div>
        <div className="stack-bar" title="Anteil am Tagesbedarf">
          {s.consumers
            .filter((c) => c.enabled && consumerWhPerDay(c) > 0)
            .map((c, i) => (
              <div key={c.id} style={{ flex: consumerWhPerDay(c) }} className={`seg seg-${i % 6}`} title={`${c.label}: ${n0(consumerWhPerDay(c))} Wh`}>
                <span>{c.label.split(" (")[0]}</span>
              </div>
            ))}
        </div>
        {r.issues.map((i) => (
          <div key={i.text} className={`issue ${i.level === "err" ? "error" : i.level === "warn" ? "warning" : "ok"}`}>
            {i.text}
          </div>
        ))}
        <h4>Verbraucher</h4>
        <table className="bom compact consumers">
          <thead>
            <tr>
              <th />
              <th>Gerät</th>
              <th className="num">Watt</th>
              <th className="num">h/Tag</th>
              <th className="num">Takt %</th>
              <th>Spannung</th>
              <th className="num">Leitung m</th>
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
                  <input className="text" value={c.label} onChange={(e) => setC((l) => void (l[i]!.label = e.target.value))} />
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
                <td>{c.voltage === 12 ? <NumberField label="" unit="" value={c.cableM} min={0} onCommit={(v) => setC((l) => void (l[i]!.cableM = v))} /> : <span className="hint">Steckdose</span>}</td>
                <td className="num">{n0(consumerWhPerDay(c))}</td>
                <td>
                  <button className="icon" title="Entfernen" onClick={() => setC((l) => void l.splice(i, 1))}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row-btns">
          <button onClick={() => setC((l) => void l.push({ id: newId("c"), label: "Neuer Verbraucher", watts: 10, hoursPerDay: 1, duty: 1, voltage: 12, cableM: 2, enabled: true }))}>＋ Verbraucher</button>
          <button onClick={() => setP({ consumers: defaultConsumers() })}>Standard</button>
        </div>
        <h4>Leitungen und Sicherungen (12 V)</h4>
        <table className="bom compact" data-testid="cable-table">
          <thead>
            <tr>
              <th>Leitung</th>
              <th className="num">Strom</th>
              <th className="num">Länge</th>
              <th className="num">Querschnitt</th>
              <th className="num">Sicherung</th>
              <th className="num">Spannungsfall</th>
            </tr>
          </thead>
          <tbody>
            {r.cables.map((c) => (
              <tr key={c.id} title={c.note}>
                <td>{c.label}</td>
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
        <p className="hint">Querschnitt nach 3 % Spannungsfall (Kupfer) und Belastbarkeit, Sicherung ≥ 1,25 × Strom und ≤ Belastbarkeit. Länge = einfache Strecke. Richtwerte – 230-V-Teil und Landstrom von einer Elektrofachkraft prüfen lassen.</p>
      </div>
      <div>
        <h4>Speicher und Laden</h4>
        <p className="hint">Quelle: {s.batterySource}</p>
        <NumberField label="Akku" unit="Wh" value={s.batteryWh} min={0} onCommit={(v) => setP({ batteryWh: v })} testId="p-battery" />
        <NumberField label="Nutzbar" unit="%" value={s.usablePct} min={10} max={100} onCommit={(v) => setP({ usablePct: v })} />
        <NumberField label="Wechselrichter" unit="W" value={s.inverterW} min={0} onCommit={(v) => setP({ inverterW: v })} />
        <NumberField label="12-V-Ausgang max." unit="A" value={s.dc12MaxA} min={0} onCommit={(v) => setP({ dc12MaxA: v })} />
        <NumberField label="Solar" unit="W" value={s.solarW} min={0} onCommit={(v) => setP({ solarW: v })} testId="p-solar" />
        <NumberField label="Sonnenstunden (Volllast)" unit="h" value={s.sunHours} min={0} max={12} step={0.5} onCommit={(v) => setP({ sunHours: v })} />
        <div className="presets">
          {Object.entries(SEASONS).map(([k, v]) => (
            <button key={k} className={s.sunHours === v.sunHours ? "active" : ""} onClick={() => setP({ sunHours: v.sunHours })}>
              {v.label}
            </button>
          ))}
        </div>
        <NumberField label="Laden während der Fahrt" unit="Wh" value={s.driveWhPerDay} min={0} onCommit={(v) => setP({ driveWhPerDay: v })} />
        <p className="hint">Solar mit 75 % Systemwirkungsgrad, 230-V-Geräte mit 88 % Wechselrichter-Wirkungsgrad. Sonnenstunden = Volllaststunden in Deutschland bei flach liegendem Modul (Richtwerte).</p>
        <p className="hint">Tipp: Induktion braucht den größten Teil. Ein Wasserkocher oder ein 2.300-W-Kochfeld überlastet den 1.200-W-Wechselrichter.</p>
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
    <svg viewBox={`-5 -5 ${g.sheetLength + 10} ${g.sheetWidth + 10}`} className="sheet-svg" role="img" aria-label={`Platte ${s.index}`}>
      <rect x={0} y={0} width={g.sheetLength} height={g.sheetWidth} className="sheet-bg" />
      {s.placements.map((p, i) => (
        <g key={i}>
          {p.piece.cut ? (
            <>
              <rect x={p.x} y={p.y} width={p.w} height={p.h} className="sheet-piece-box" />
              <path d={cutSvgPath(p.rotated ? rotateCut90(p.piece.cut, p.piece.length) : p.piece.cut, p.h, p.x, p.y)} fillRule="evenodd" fill={SHEET_COLORS[groups.indexOf(p.piece.assembly) % SHEET_COLORS.length]} className="sheet-piece" data-testid="sheet-cut-shape">
                <title>
                  {p.piece.partNo} {p.piece.name} – {fmtNum(p.piece.length, 1)} × {fmtNum(p.piece.width, 1)} mm, {p.piece.shape} ({p.piece.assembly})
                </title>
              </path>
            </>
          ) : (
            <rect x={p.x} y={p.y} width={p.w} height={p.h} fill={SHEET_COLORS[groups.indexOf(p.piece.assembly) % SHEET_COLORS.length]} className="sheet-piece">
              <title>
                {p.piece.partNo} {p.piece.name} – {fmtNum(p.piece.length, 1)} × {fmtNum(p.piece.width, 1)} mm ({p.piece.assembly})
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
    </svg>
  );
}

function CutTab() {
  const project = useStore((s) => s.project);
  const pc = usePlanningCommit();
  const toast = useStore((s) => s.toast);
  const plan = useMemo(() => computeCutPlan(project), [project]);
  const cs = resolveCut(project.planning?.cut);
  const setCut = (patch: Partial<NonNullable<PlanningData["cut"]>>) => pc("Zuschnitt", (pl) => void (pl.cut = { ...(pl.cut ?? {}), ...patch }));
  const totalSheets = plan.groups.reduce((s, g) => s + g.sheets.length, 0);
  const csv = async () => {
    const r = await exportFile(`${project.meta.name} – Zuschnitt.csv`, cutPlanToCsv(plan, project.meta.name), "CSV (Excel)", "csv");
    if (r) toast("success", `Zuschnittliste exportiert: ${r}`);
  };
  const pdf = async () => {
    const r = await exportFile(`${project.meta.name} – Zuschnitt.pdf`, cutPlanPdf(plan, project.meta.name), "PDF", "pdf");
    if (r) toast("success", `Zuschnittplan exportiert: ${r}`);
  };
  const templates = useMemo(() => cutTemplates(plan), [plan]);
  const exportTemplates = async (kind: "svg" | "dxf") => {
    const r =
      kind === "svg"
        ? await exportFile(`${project.meta.name} – Schablonen.svg`, templatesToSvg(templates, `Schablonen ${project.meta.name}`), "SVG (1:1 in mm)", "svg")
        : await exportFile(`${project.meta.name} – Schablonen.dxf`, templatesToDxf(templates), "DXF (CNC/Laser)", "dxf");
    if (r) toast("success", `Schablonen exportiert: ${r}`);
  };
  return (
    <div>
      <div className="cut-head">
        <div className="big-figures">
          <div className="fig-card" data-testid="cut-sheets">
            <small>Platten gesamt</small>
            <b>{totalSheets}</b>
            <small>{plan.groups.map((g) => `${g.sheets.length} × ${g.materialName} ${fmtNum(g.thickness, 0)} mm`).join(" · ") || "keine Platten im Ausbau"}</small>
          </div>
        </div>
        <div className="cut-settings">
          <NumberField label="Schnittfuge" unit="mm" value={cs.kerf} min={0} max={10} step={0.5} onCommit={(v) => setCut({ kerf: v })} />
          <NumberField label="Besäumung" unit="mm" value={cs.trim} min={0} max={50} onCommit={(v) => setCut({ trim: v })} />
          <label className="chk">
            <input type="checkbox" checked={cs.respectGrain} onChange={() => setCut({ respectGrain: !cs.respectGrain })} /> Maserung beachten
          </label>
        </div>
      </div>
      {plan.groups.map((g) => {
        const used = g.sheets.reduce((s, x) => s + x.usedM2, 0);
        return (
          <section key={`${g.materialId}${g.thickness}`} className="cut-group">
            <h4>
              {g.materialName} {fmtNum(g.thickness, 1)} mm – {g.sheets.length} Platte(n) {fmtNum(g.sheetLength, 0)} × {fmtNum(g.sheetWidth, 0)} mm · Ausnutzung {n0(g.areaM2 ? (used / g.areaM2) * 100 : 0)} % · Verschnitt {fmtNum(g.wasteM2, 2)} m²
              {g.costEur != null ? ` · ${n0(g.costEur)} €` : ""}
            </h4>
            {g.tooLarge.length > 0 && <div className="issue error">Zu groß für das Plattenformat: {g.tooLarge.map((p) => `${p.partNo} ${p.name} (${n0(p.length)} × ${n0(p.width)})`).join(", ")}</div>}
            <div className="sheets">
              {g.sheets.map((s, i) => (
                <figure key={s.index}>
                  <SheetSvg g={g} index={i} />
                  <figcaption>
                    Platte {s.index}: {s.placements.length} Teile, {n0(s.yieldPct)} %
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>
        );
      })}
      {plan.unplanned.length > 0 && (
        <p className="hint">
          {plan.unplanned.length} Teile ohne Plattenformat (z. B. Massivholz-Lamellen) stehen nur in der Liste: {[...new Set(plan.unplanned.map((p) => p.name.replace(/\s*\d+$/, "")))].join(", ")}.
        </p>
      )}
      <p className="hint">Längenangabe = Maserrichtung. Plattenformate kommen aus der Materialbibliothek (Birke/Pappel 2.500 × 1.250 mm). Für Online-Zuschnitt die CSV hochladen oder abtippen; im Baumarkt den PDF-Plan mitnehmen.</p>
      {templates.length > 0 && (
        <p className="hint" data-testid="cut-shaped-info">
          {templates.length} Teil{templates.length > 1 ? "e" : ""} mit freiem Zuschnitt ({templates.map((t) => t.partNo).join(", ")}): im Plan als Kontur auf dem Hüllrechteck. Für das genaue Anzeichnen die Schablonen 1:1 exportieren (SVG zum Drucken, DXF für CNC/Laser).
        </p>
      )}
      <div className="modal-foot">
        {templates.length > 0 && (
          <>
            <button onClick={() => void exportTemplates("svg")} data-testid="cut-templates-svg">
              Schablonen SVG 1:1
            </button>
            <button onClick={() => void exportTemplates("dxf")} data-testid="cut-templates-dxf">
              Schablonen DXF
            </button>
          </>
        )}
        <button onClick={() => void csv()} data-testid="cut-csv">
          Zuschnittliste CSV
        </button>
        <button className="primary" onClick={() => void pdf()} data-testid="cut-pdf">
          Schnittplan als PDF
        </button>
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
          <small>Pflichtpunkte Wohnmobil (M1, Einzelabnahme § 21 StVZO)</small>
          <b>
            {done} / {req.length} erfüllt
          </b>
          <small>{fails ? `${fails} fehlen` : done === req.length ? "bereit für die Vorabsprache mit dem Prüfer" : "Rest bitte bestätigen"}</small>
        </div>
      </div>
      <div className="checks">
        {checks.map((c) => (
          <div key={c.id} className={`check reg-${c.status}`} data-testid={`reg-${c.id}`}>
            <span className="check-icon">{CHECK_ICON[c.status]}</span>
            <div>
              <b>
                {c.title}
                {!c.required && <small> (empfohlen)</small>}
              </b>
              <div className="hint">{c.detail}</div>
            </div>
            {c.manual && (
              <label className="chk">
                <input type="checkbox" checked={c.status === "ok"} onChange={(e) => pc("Zulassung", (pl) => void (pl.registration = { ...(pl.registration ?? {}), [c.id]: e.target.checked }))} /> erledigt
              </label>
            )}
          </div>
        ))}
      </div>
      <p className="hint">
        Grundlage: Pflichtausstattung nach Anhang I Teil A Nr. 5.1 VO (EU) 2018/858 (Sitze und Tisch, Schlafgelegenheit, Kochgelegenheit, Stauraum, fest im Wohnteil) und TÜV-Merkblatt FZMO 740 (Mindestzuladung 10 · (n + L) kg, Vorderachse ≥ 30 %). Die Prüforganisation entscheidet im Einzelfall – vorher anrufen und Bilder zeigen.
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
  const [open, setOpen] = useState<number | null>(null);
  const pdf = async () => {
    const blob = instructionsPdf({
      projectName: project.meta.name,
      vehicle: `Toyota Proace City ${project.vehicle.variant}`,
      steps,
      weight: computeWeight(project, measurements, geometry),
      power: computePower(project),
      registration: computeRegistration(project, measurements, geometry),
      cut: computeCutPlan(project),
    });
    const r = await exportFile(`${project.meta.name} – Bauanleitung.pdf`, blob, "PDF", "pdf");
    if (r) toast("success", `Bauanleitung exportiert: ${r}`);
  };
  return (
    <div>
      <p className="hint">Reihenfolge aus deinem Ausbau: erst Karosserie und Leitungen, dann Dämmung, Verkleidung und Möbel von hinten nach vorne. Kleinteile sind geschätzt. Das PDF enthält zusätzlich Überblick, Zulassungs-Check, Leitungsliste und Zuschnittpläne.</p>
      <ol className="steps" data-testid="steps">
        {steps.map((s) => (
          <li key={s.no} className={open === s.no ? "open" : ""}>
            <button className="step-head" onClick={() => setOpen(open === s.no ? null : s.no)}>
              <span className="step-no">{s.no}</span>
              <span className="step-title">{s.title}</span>
              <span className="tag">{s.phase}</span>
              <span className="hint">{s.parts.reduce((t, p) => t + p.count, 0) || ""}{s.parts.length ? " Teile" : ""}</span>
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
                        <th>Bauteil</th>
                        <th className="num">Anz.</th>
                        <th>Maße (mm)</th>
                        <th>Material</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.parts.map((p) => (
                        <tr key={p.partNos.join()}>
                          <td title={p.partNos.join(", ")}>{p.name}</td>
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
                      <li key={h.label}>
                        {h.label}: <b>{h.qty}</b>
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
                    Im Modell zeigen
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>
      <div className="modal-foot">
        <button className="primary" onClick={() => void pdf()} data-testid="instr-pdf">
          Bauanleitung als PDF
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
      .catch((e) => toast("error", `Link konnte nicht erzeugt werden: ${(e as Error).message}`));
    return () => {
      alive = false;
    };
  }, [project, toast]);
  const url = code ? shareUrl(base, code) : "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast("success", "Link kopiert.");
    } catch {
      toast("info", "Kopieren nicht erlaubt – Link im Feld markieren und mit Strg+C kopieren.");
    }
  };
  const viewer = async () => {
    if (!code) return;
    const html = viewerHtml(code, project.meta.name);
    if (!html) return;
    const r = await exportFile(`${project.meta.name} – Ansicht.html`, new Blob([html], { type: "text/html" }), "HTML", "html");
    if (r) toast("success", `Ansichtsdatei gespeichert: ${r}`);
  };
  const openIncoming = async () => {
    const c = extractShareCode(incoming);
    if (!c) {
      toast("error", "Kein VanForge-Link erkannt.");
      return;
    }
    try {
      const p = await decodeShare(c);
      replaceProject(p, null);
      setUi({ dialog: null, sharedView: true });
      toast("success", `Geteilter Ausbau geöffnet: ${p.meta.name}`);
    } catch (e) {
      toast("error", `Link ist beschädigt: ${(e as Error).message}`);
    }
  };
  return (
    <div className="share">
      <h4>Link zu diesem Ausbau</h4>
      <p className="hint">Der ganze Ausbau steckt im Link (komprimiert, {code ? `${fmtNum(code.length / 1024, 0)} KB` : "…"}). Es wird nichts hochgeladen. Wer den Link öffnet, sieht den Ausbau in der Browser-Version und kann ihn drehen, Schubladen öffnen und Tag/Nacht umschalten.</p>
      <textarea className="share-url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} data-testid="share-url" />
      <div className="row-btns">
        <button className="primary" onClick={() => void copy()} disabled={!code} data-testid="share-copy">
          Link kopieren
        </button>
        {canMakeViewerFile() && (
          <button onClick={() => void viewer()} disabled={!code} data-testid="share-file">
            Ansichtsdatei speichern (HTML)
          </button>
        )}
      </div>
      <label className="field">
        <span className="field-label">Adresse der Browser-Version</span>
        <input className="text wide" value={base} onChange={(e) => setBase(e.target.value)} />
      </label>
      <p className="hint">
        Standard ist die Online-Kopie. Damit Freunde den Link dort öffnen können, die Seite auf claude.ai über „Teilen“ freigeben. Ohne Freigabe ist die <b>Ansichtsdatei</b> am einfachsten: eine HTML-Datei, die man per Messenger oder Mail schickt und mit jedem Browser öffnet{canMakeViewerFile() ? "" : " (nur in der Browser-Version verfügbar)"}.
      </p>
      <h4>Geteilten Link öffnen</h4>
      <div className="row-btns">
        <input className="text wide" placeholder="Link oder Code einfügen" value={incoming} onChange={(e) => setIncoming(e.target.value)} data-testid="share-incoming" />
        <button onClick={() => void openIncoming()}>Öffnen</button>
      </div>
    </div>
  );
}

/* ---------------- Dialog ---------------- */

const TABS: [PlanningTab, string][] = [
  ["weight", "⚖ Gewicht & Achslast"],
  ["power", "⚡ Strom"],
  ["cut", "✂ Zuschnitt"],
  ["registration", "✓ Zulassung"],
  ["instructions", "☰ Bauanleitung"],
  ["share", "🔗 Teilen"],
];

export function PlanningDialog() {
  const tab = useStore((s) => s.ui.planningTab);
  const setUi = useStore((s) => s.setUi);
  return (
    <Modal title="Planung" onClose={() => setUi({ dialog: null })} wide>
      <div className="tabs plan-tabs" role="tablist">
        {TABS.map(([k, l]) => (
          <button key={k} className={tab === k ? "active" : ""} onClick={() => setUi({ planningTab: k })} role="tab" aria-selected={tab === k} data-testid={`plan-tab-${k}`}>
            {l}
          </button>
        ))}
      </div>
      <div className="plan-body">
        {tab === "weight" && <WeightTab />}
        {tab === "power" && <PowerTab />}
        {tab === "cut" && <CutTab />}
        {tab === "registration" && <RegistrationTab />}
        {tab === "instructions" && <InstructionsTab />}
        {tab === "share" && <ShareTab />}
      </div>
    </Modal>
  );
}
