import { useEffect, useMemo, useState } from "react";
import {
  BED_SYSTEMS,
  CRITERIA,
  defaultRequirements,
  generateConcepts,
  normalizeRequirements,
  type BedSystem,
  type BuildRequirements,
  type CheckState,
  type Concept,
  type ConceptMetrics,
  type Criterion,
  type GeneratorResult,
  type PlanKind,
  type PlanRect,
} from "../core/buildGenerator";
import type { LivingMode } from "../core/model";
import { numberLocale, tr } from "../core/i18n";
import { composedCandidates } from "../examples/composer";
import { conceptGeometry, presetCandidates } from "../examples/concepts";
import { useGenerator } from "../state/generator";
import { useStore } from "../state/store";
import { getDefinition, vehicleName } from "../vehicle/resolve";
import { actions } from "./actions";
import { Modal } from "./Dialogs";

export const STORAGE_KEY = "vanforge.buildRequirements";

export const CRITERION_LABEL: Record<Criterion, string> = {
  storage: tr("Stauraum"),
  sleep: tr("Schlafkomfort"),
  dog: tr("Hundekomfort"),
  space: tr("Bewegungsfreiheit"),
  weight: tr("Geringes Gewicht"),
  simplicity: tr("Einfacher Umbau und Bau"),
  cost: tr("Kosten"),
};

const CRITERION_HINT: Record<Criterion, string> = {
  storage: tr("Überdachter Leerraum in Schubladen, Schränken und unter dem Bett (Liter, am 3D-Modell gemessen)"),
  sleep: tr("Bettlänge zur Körpergröße, Bettbreite zum Wunsch, Kopfhöhe über der Matratze"),
  dog: tr("Liegeplatz tagsüber und nachts: Größe zur Liegelänge, freie Höhe darüber"),
  space: tr("Bodenfläche mit mindestens 90 cm Luft darüber im Tagmodus"),
  weight: tr("Gewicht aller Einbauten (Möbel und Kaufteile)"),
  simplicity: tr("Handgriffe beim Umbau Tag → Nacht und Anzahl der Platten zum Zuschneiden"),
  cost: tr("Richtpreise der Materialien und Kaufteile im Verhältnis zum Budget"),
};

export const BED_SYSTEM_LABEL: Record<BedSystem | "any", string> = {
  any: tr("egal – der Generator entscheidet"),
  pullout: tr("Ausziehbett (Lattenrost-Auszug)"),
  fold: tr("Klappbett / Klappsofa"),
  infill: tr("Einlegeplatten / Rollrost"),
  fixed: tr("Festbett"),
  raised: tr("Hochbett mit Garage"),
  rooftent: tr("Dachzelt"),
  modular: tr("Modulboxen (herausnehmbar)"),
};

const LETTERS = ["A", "B", "C", "D", "E"];
const ICON: Record<CheckState, string> = { ok: "✓", warn: "!", fail: "✗" };

const fmt = (v: number, d = 0) => v.toLocaleString(numberLocale(), { maximumFractionDigits: d, minimumFractionDigits: d });

export function loadRequirements(): BuildRequirements {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? normalizeRequirements(JSON.parse(raw)) : defaultRequirements();
  } catch {
    return defaultRequirements();
  }
}

/** Metrics do not depend on the requirements: measure each candidate once per session. */
const metricsCache = new Map<string, ConceptMetrics>();

function runGenerator(req: BuildRequirements): GeneratorResult {
  // Presets plus new layouts composed from the furniture kit for these requirements; all candidates bring their own
  // build layers (floor, walls, ceiling): measure them in that geometry
  return generateConcepts(req, [...presetCandidates(), ...composedCandidates(req)], conceptGeometry(), { cache: metricsCache });
}

function Num({ label, value, min, max, step = 1, unit, onChange, testId }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void; testId?: string }) {
  return (
    <label className="gen-field">
      <span>{label}</span>
      <span className="gen-num">
        <input type="number" value={value} min={min} max={max} step={step} data-testid={testId} onChange={(e) => Number.isFinite(e.target.valueAsNumber) && onChange(Math.min(max, Math.max(min, e.target.valueAsNumber)))} />
        {unit && <small>{unit}</small>}
      </span>
    </label>
  );
}

function RequirementsForm({ req, set }: { req: BuildRequirements; set: (r: BuildRequirements) => void }) {
  const up = (patch: Partial<BuildRequirements>) => set({ ...req, ...patch });
  return (
    <div className="gen-form" data-testid="gen-form">
      <h4>{tr("Wer reist mit?")}</h4>
      <div className="seg" role="group" aria-label={tr("Reisende")}>
        {([1, 2] as const).map((n) => (
          <button key={n} className={req.persons === n ? "active" : ""} onClick={() => up({ persons: n, bedWidthCm: n === 1 ? Math.min(req.bedWidthCm, 90) : Math.max(req.bedWidthCm, 120) })} data-testid={`gen-persons-${n}`}>
            {n === 1 ? tr("1 Person") : tr("2 Personen")}
          </button>
        ))}
      </div>
      <Num label={tr("Körpergröße (größte Person)")} value={req.sleeperHeightCm} min={120} max={210} unit="cm" onChange={(v) => up({ sleeperHeightCm: v })} testId="gen-height" />
      <label className="gen-check">
        <input type="checkbox" checked={req.dog.enabled} onChange={(e) => up({ dog: { ...req.dog, enabled: e.target.checked } })} data-testid="gen-dog" />
        {tr("Hund berücksichtigen")}
      </label>
      {req.dog.enabled && (
        <div className="gen-dog">
          <label className="gen-field">
            <span>{tr("Name")}</span>
            <input value={req.dog.name} maxLength={30} onChange={(e) => up({ dog: { ...req.dog, name: e.target.value } })} data-testid="gen-dog-name" />
          </label>
          <Num label={tr("Liegelänge (Nase bis Rutenansatz)")} value={req.dog.lengthCm} min={30} max={130} unit="cm" onChange={(v) => up({ dog: { ...req.dog, lengthCm: v } })} testId="gen-dog-length" />
        </div>
      )}

      <h4>{tr("Bett")}</h4>
      <label className="gen-field">
        <span>{tr("Bettsystem")}</span>
        <select value={req.bedSystem} onChange={(e) => up({ bedSystem: e.target.value as BedSystem | "any" })} data-testid="gen-bed-system">
          {(["any", ...BED_SYSTEMS] as const).map((b) => (
            <option key={b} value={b}>
              {BED_SYSTEM_LABEL[b]}
            </option>
          ))}
        </select>
      </label>
      <Num label={tr("Gewünschte Bettbreite")} value={req.bedWidthCm} min={60} max={160} unit="cm" onChange={(v) => up({ bedWidthCm: v })} testId="gen-bed-width" />

      <h4>{tr("Rahmen")}</h4>
      <Num label={tr("Materialbudget")} value={req.budgetEur} min={500} max={20000} step={100} unit="€" onChange={(v) => up({ budgetEur: v })} testId="gen-budget" />
      <label className="gen-check">
        <input type="checkbox" checked={req.bodyHoles} onChange={(e) => up({ bodyHoles: e.target.checked })} data-testid="gen-holes" />
        {tr("Löcher im Blech erlaubt (Fenster, Dachhaube)")}
      </label>
      <label className="gen-check">
        <input type="checkbox" checked={req.roofTent} onChange={(e) => up({ roofTent: e.target.checked })} data-testid="gen-rooftent" />
        {tr("Dachzelt kommt in Frage")}
      </label>

      <h4 title={tr("0 = egal, 5 = sehr wichtig")}>{tr("Was ist dir wichtig?")}</h4>
      {CRITERIA.map((c) =>
        c === "dog" && !req.dog.enabled ? null : (
          <label key={c} className="gen-weight" title={CRITERION_HINT[c]}>
            <span>{c === "dog" ? tr("{0}-Komfort", req.dog.name) : CRITERION_LABEL[c]}</span>
            <input type="range" min={0} max={5} step={1} value={req.weights[c]} onChange={(e) => up({ weights: { ...req.weights, [c]: e.target.valueAsNumber } })} data-testid={`gen-weight-${c}`} />
            <b>{req.weights[c]}</b>
          </label>
        ),
      )}
    </div>
  );
}

const PLAN_FILL: Record<PlanKind, string> = { wood: "#cfae86", cushion: "#93a9c4", product: "#4b5563", dog: "#e5a33d" };
const CARGO = { x: 781, y: 2167 };

/** Top view of a concept (front of the van at the top, sliding door on the right). */
function PlanView({ rects, mode, dogName }: { rects: PlanRect[]; mode: LivingMode; dogName: string }) {
  const yMax = Math.max(CARGO.y, ...rects.map((r) => r.y1)) + 20;
  const pad = 30;
  return (
    <svg className="gen-plan" viewBox={`${-CARGO.x - pad} ${-yMax} ${2 * (CARGO.x + pad)} ${yMax + pad}`} role="img" aria-label={mode === "day" ? tr("Grundriss Tag") : tr("Grundriss Nacht")}>
      <rect x={-CARGO.x} y={-CARGO.y} width={2 * CARGO.x} height={CARGO.y} className="gen-plan-cargo" />
      {yMax > CARGO.y + 40 && <rect x={-CARGO.x} y={-yMax + 10} width={2 * CARGO.x} height={yMax - CARGO.y - 10} className="gen-plan-cab" />}
      {/* wheel arches (ESTIMATED position) and sliding door opening */}
      <rect x={-CARGO.x} y={-1230} width={182} height={880} className="gen-plan-arch" />
      <rect x={CARGO.x - 182} y={-1230} width={182} height={880} className="gen-plan-arch" />
      <line x1={CARGO.x + 14} x2={CARGO.x + 14} y1={-2130} y2={-1489} className="gen-plan-door" />
      {rects.map((r, i) => (
        <rect key={i} x={r.x0} y={-r.y1} width={r.x1 - r.x0} height={r.y1 - r.y0} fill={PLAN_FILL[r.kind]} className="gen-plan-part">
          {r.kind === "dog" && <title>{dogName}</title>}
        </rect>
      ))}
    </svg>
  );
}

export function Plans({ m, dogName }: { m: ConceptMetrics; dogName: string }) {
  const [mode, setMode] = useState<LivingMode>("day");
  return (
    <div className="gen-plans">
      <PlanView rects={m.plan[mode]} mode={mode} dogName={dogName} />
      <div className="seg">
        {(["day", "night"] as const).map((md) => (
          <button key={md} className={mode === md ? "active" : ""} onClick={() => setMode(md)}>
            {md === "day" ? tr("☀ Tag") : tr("☾ Nacht")}
          </button>
        ))}
      </div>
      <div className="gen-legend">
        <span><i style={{ background: PLAN_FILL.wood }} />{tr("Möbel")}</span>
        <span><i style={{ background: PLAN_FILL.cushion }} />{tr("Polster")}</span>
        <span><i style={{ background: PLAN_FILL.product }} />{tr("Geräte")}</span>
        <span><i style={{ background: PLAN_FILL.dog }} />{dogName}</span>
      </div>
    </div>
  );
}

export function Figures({ m }: { m: ConceptMetrics }) {
  const rows: [string, string][] = [
    [tr("Stauraum"), `${fmt(m.storageL)} l`],
    [tr("Liegefläche"), m.bed ? `${fmt(m.bed.length / 10)} × ${fmt(m.bed.width / 10)} cm` : "–"],
    [tr("Kopfhöhe über Matratze"), m.headroomMm === null ? tr("Dachzelt") : `${fmt(m.headroomMm / 10)} cm`],
    [tr("Freie Bodenfläche (Tag)"), `${fmt(m.freeFloorM2, 2)} m²`],
    [tr("Gewicht Einbauten"), `${fmt(m.buildKg)} kg`],
    [tr("Kosten (Richtpreise)"), `${fmt(m.costEur)} €`],
    [tr("Handgriffe Tag → Nacht"), fmt(m.conversionSteps)],
    [tr("Platten zuschneiden"), fmt(m.panelCount)],
  ];
  return (
    <table className="gen-figures">
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k}>
            <td>{k}</td>
            <td>{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ConceptCard({ c, letter, req, best, keptAs }: { c: Concept; letter: string; req: BuildRequirements; best: boolean; keptAs?: string }) {
  const fails = c.checks.filter((x) => x.state === "fail").length;
  return (
    <div className={`gen-card ${best ? "best" : ""}`} data-testid={`gen-concept-${c.candidate.id}`}>
      <div className="gen-card-head">
        <span className="gen-letter">{letter}</span>
        <div className="gen-title">
          <b>{c.candidate.label}</b>
          <small>
            {BED_SYSTEM_LABEL[c.candidate.bedSystem]}
            {c.candidate.composed && <span className="gen-new"> · {tr("neu aus Werkbank-Möbeln zusammengesetzt")}</span>}
          </small>
        </div>
        <div className="gen-total" title={tr("Gewichtete Gesamtnote 0–100, abzüglich nicht bestandener Prüfungen")} data-testid="gen-total">
          {c.total}
        </div>
      </div>
      <p className="gen-short">{c.candidate.short}</p>
      <Plans m={c.metrics} dogName={req.dog.enabled ? req.dog.name : tr("Hund")} />
      <div className="gen-bars">
        {CRITERIA.map((k) =>
          k === "dog" && !req.dog.enabled ? null : (
            <div key={k} className={`gen-bar ${req.weights[k] === 0 ? "muted" : ""}`} title={CRITERION_HINT[k]}>
              <span>{k === "dog" ? tr("{0}-Komfort", req.dog.name) : CRITERION_LABEL[k]}</span>
              <i>
                <em style={{ width: `${c.scores[k]}%` }} />
              </i>
              <b>{c.scores[k]}</b>
            </div>
          ),
        )}
      </div>
      <Figures m={c.metrics} />
      <details className="gen-checks" open={fails > 0}>
        <summary>
          {tr("Funktionsprüfung")}: {c.checks.filter((x) => x.state === "ok").length}/{c.checks.length} {tr("bestanden")}
        </summary>
        <ul>
          {c.checks.map((ch) => (
            <li key={ch.id} className={`gen-check-${ch.state}`} data-testid={`gen-check-${ch.id}`} data-state={ch.state}>
              <span className="gen-icon">{ICON[ch.state]}</span>
              <span>
                <b>{ch.title}</b> <small>{ch.detail}</small>
              </span>
            </li>
          ))}
        </ul>
      </details>
      {keptAs && (
        <p className="gen-kept" data-testid="gen-kept">
          {tr("✓ Behalten als „{0}“ (Planung → Varianten)", keptAs)}
        </p>
      )}
      <button className="primary" onClick={() => actions.viewConcept(c, letter)} data-testid={`gen-view-${c.candidate.id}`}>
        {tr("In 3D ansehen")}
      </button>
    </div>
  );
}

/** Dialog "Ausbau-Generator": requirements in, three measured and checked layout concepts out. */
export function GeneratorDialog() {
  const setUi = useStore((s) => s.setUi);
  const [req, setReq] = useState<BuildRequirements>(loadRequirements);
  // The proposals outlive the dialog: it closes while one of them is viewed in 3D
  const { result, requirements, kept, setResult } = useGenerator();
  const versions = useStore((s) => (s.preview?.base ?? s.project).versions);
  const [busy, setBusy] = useState(false);
  const stale = result !== null && JSON.stringify(req) !== JSON.stringify(requirements);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(req));
    } catch {
      // storage unavailable: requirements stay for this session only
    }
  }, [req]);

  const generate = () => {
    setBusy(true);
    // let the button show its busy state before the main thread is occupied
    setTimeout(() => {
      try {
        setResult(runGenerator(req), req);
      } finally {
        setBusy(false);
      }
    }, 30);
  };
  const best = useMemo(() => (result ? Math.max(...result.concepts.map((c) => c.total)) : -1), [result]);

  // Layouts are tied to a vehicle: never swap the user's van for the one a layout was drawn for.
  const vehicle = useStore((s) => s.project.vehicle);
  if (!getDefinition(vehicle.definitionId).layoutLibrary)
    return (
      <Modal title={tr("Ausbau-Generator")} onClose={() => setUi({ dialog: null })}>
        <p data-testid="gen-no-layouts">{tr("Die fertigen Grundrisse sind für den Toyota Proace City gerechnet. Für dein Fahrzeug ({0}) gibt es noch keine – baue es mit Werkbank und Bibliothek frei auf.", vehicleName(vehicle))}</p>
      </Modal>
    );

  return (
    <Modal title={tr("Ausbau-Generator")} onClose={() => setUi({ dialog: null })} wide>
      <div className="gen-layout">
        <div>
          <RequirementsForm req={req} set={setReq} />
          <div className="modal-foot">
            <button onClick={() => setReq(defaultRequirements())} title={tr("Anforderungen auf die Standardwerte zurücksetzen")}>
              {tr("Zurücksetzen")}
            </button>
            <button className="primary" onClick={generate} disabled={busy} data-testid="gen-run">
              {busy ? tr("Rechne …") : tr("Drei Ausbaukonzepte entwerfen")}
            </button>
          </div>
        </div>
        <div className="gen-results" data-testid="gen-results">
          {!result && (
            <div className="gen-intro">
              <p>{tr("Trage links ein, wer mitfährt und was dir wichtig ist. Der Generator setzt aus den Werkbank-Möbeln neue Grundrisse in deinen Maßen zusammen, rechnet sie zusammen mit fertigen Grundrissen gegen deine Anforderungen durch und schlägt drei unterschiedliche Konzepte vor.")}</p>
              <p className="hint">
                {tr("Alle Werte werden am 3D-Modell gemessen (Stauraum per Raumraster, Bettmaße, Kopfhöhe, Gewicht, Umbau-Schritte). Kollisionen und Auszüge werden auf dem ganzen Bewegungsweg geprüft – keine geschätzten Punktzahlen.")}
              </p>
            </div>
          )}
          {result && (
            <>
              {stale && <p className="gen-stale">{tr("Anforderungen geändert – neu entwerfen, um die Konzepte zu aktualisieren.")}</p>}
              {result.concepts.length === 0 ? (
                <p className="st-err">{tr("Kein Grundriss erfüllt die festen Anforderungen. Erlaube Löcher im Blech, ein Dachzelt oder erhöhe das Budget.")}</p>
              ) : (
                <div className="gen-cards">
                  {result.concepts.map((c, i) => (
                    <ConceptCard key={c.candidate.id} c={c} letter={LETTERS[i] ?? String(i + 1)} req={req} best={c.total === best} keptAs={versions?.find((v) => v.id === kept[c.candidate.id])?.name} />
                  ))}
                </div>
              )}
              <p className="hint">
                {tr("{0} Grundrisse bewertet.", result.ranked)}{" "}
                {tr("Sieh dir einen Vorschlag in 3D an und entscheide dann, ob du ihn behältst. Dein Ausbau bleibt solange unverändert.")}
              </p>
              {result.excluded.length > 0 && (
                <details className="gen-excluded">
                  <summary>{tr("Ausgeschlossen: {0}", result.excluded.length)}</summary>
                  <ul>
                    {result.excluded.map((e) => (
                      <li key={e.id}>
                        {e.label}: {e.reason}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
