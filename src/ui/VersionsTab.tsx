import { useEffect, useMemo, useState } from "react";
import { CRITERIA, type BuildRequirements, type CheckState, type Criterion } from "../core/buildGenerator";
import { numberLocale, tr } from "../core/i18n";
import type { Project } from "../core/model";
import { compareBuilds, defaultVersionName, deleteVersion, measureBuild, restoreVersion, saveVersion, versionProject, type ComparedBuild, type MeasuredBuild } from "../core/versions";
import { useStore } from "../state/store";
import { CRITERION_LABEL, loadRequirements, Plans, STORAGE_KEY } from "./GeneratorDialog";

const CURRENT = "current";
const fmt = (v: number, d = 0) => v.toLocaleString(numberLocale(), { maximumFractionDigits: d, minimumFractionDigits: d });
const ICON: Record<CheckState, string> = { ok: "✓", warn: "!", fail: "✗" };

/** Measuring a build takes a moment: versions never change, so measure each once per session. */
const versionCache = new Map<string, MeasuredBuild>();
const currentCache = new WeakMap<Project, MeasuredBuild>();

function measureEntry(project: Project, id: string): MeasuredBuild | null {
  if (id === CURRENT) {
    let m = currentCache.get(project);
    if (!m) currentCache.set(project, (m = measureBuild(CURRENT, tr("Aktueller Stand"), project)));
    return m;
  }
  const v = project.versions?.find((x) => x.id === id);
  if (!v) return null;
  let m = versionCache.get(v.id);
  if (!m) versionCache.set(v.id, (m = measureBuild(v.id, v.name, versionProject(project, v))));
  return { ...m, label: v.name };
}

interface Row {
  label: string;
  value: (b: ComparedBuild) => number | null;
  text: (b: ComparedBuild) => string;
  /** Higher is better (true), lower is better (false), no ranking (null). */
  higher: boolean | null;
}

const ROWS: Row[] = [
  { label: tr("Stauraum"), value: (b) => b.metrics.storageL, text: (b) => `${fmt(b.metrics.storageL)} l`, higher: true },
  { label: tr("Liegefläche"), value: (b) => (b.metrics.bed ? b.metrics.bed.length * b.metrics.bed.width : null), text: (b) => (b.metrics.bed ? `${fmt(b.metrics.bed.length / 10)} × ${fmt(b.metrics.bed.width / 10)} cm` : "–"), higher: true },
  { label: tr("Kopfhöhe über Matratze"), value: (b) => b.metrics.headroomMm, text: (b) => (b.metrics.headroomMm != null ? `${fmt(b.metrics.headroomMm / 10)} cm` : "–"), higher: true },
  { label: tr("Freie Bodenfläche (Tag)"), value: (b) => b.metrics.freeFloorM2, text: (b) => `${fmt(b.metrics.freeFloorM2, 2)} m²`, higher: true },
  { label: tr("Gewicht Ausbau"), value: (b) => b.metrics.buildKg, text: (b) => `${fmt(b.metrics.buildKg)} kg`, higher: false },
  { label: tr("Kosten (Soll)"), value: (b) => b.costEur, text: (b) => `${fmt(b.costEur)} €`, higher: false },
  { label: tr("Handgriffe Tag → Nacht"), value: (b) => b.metrics.conversionSteps, text: (b) => fmt(b.metrics.conversionSteps), higher: false },
  { label: tr("Platten zum Zuschneiden"), value: (b) => b.metrics.panelCount, text: (b) => fmt(b.metrics.panelCount), higher: false },
  { label: tr("Kühlbox erreichbar (Tag / Nacht)"), value: () => null, text: (b) => (b.metrics.cooler ? `${b.metrics.cooler.day ? "✓" : "✗"} / ${b.metrics.cooler.night ? "✓" : "✗"}` : "–"), higher: null },
];

function bestOf(builds: ComparedBuild[], row: Row): number | null {
  if (row.higher === null || builds.length < 2) return null;
  const vals = builds.map(row.value).filter((v): v is number => v != null);
  if (!vals.length) return null;
  return row.higher ? Math.max(...vals) : Math.min(...vals);
}

export function VersionsTab() {
  const project = useStore((s) => s.project);
  const commit = useStore((s) => s.commit);
  const toast = useStore((s) => s.toast);
  const versions = project.versions ?? [];
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string[]>(() => [CURRENT, ...versions.map((v) => v.id)]);
  const [req, setReq] = useState<BuildRequirements>(loadRequirements);
  const [measured, setMeasured] = useState<MeasuredBuild[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(req));
    } catch {
      // storage unavailable: weights stay for this session only
    }
  }, [req]);

  const ids = useMemo(() => [CURRENT, ...versions.map((v) => v.id)].filter((id) => picked.includes(id)), [versions, picked]);
  const stale = measured != null && (measured.length !== ids.length || measured.some((m, i) => m.id !== ids[i]) || (ids.includes(CURRENT) && !currentCache.has(project)));

  const run = () => {
    setBusy(true);
    // Let the button show its busy state before the (synchronous) measuring starts
    setTimeout(() => {
      try {
        setMeasured(ids.map((id) => measureEntry(project, id)).filter((m): m is MeasuredBuild => m != null));
      } finally {
        setBusy(false);
      }
    }, 30);
  };

  const compared = useMemo(() => (measured ? compareBuilds(measured, req) : []), [measured, req]);

  /** Versions belong to the user's own build: nothing to save, load or delete while a proposal is previewed. */
  const previewing = () => {
    if (!useStore.getState().preview) return false;
    toast("info", tr("Erst die Vorschau übernehmen oder verwerfen."));
    return true;
  };
  const save = () => {
    if (previewing()) return;
    let v = "";
    commit(tr("Version speichern"), (d) => void (v = saveVersion(d, name).name));
    setName("");
    const id = useStore.getState().project.versions?.at(-1)?.id;
    if (id) setPicked((p) => [...p, id]);
    toast("success", tr("Version „{0}“ gespeichert.", v));
  };
  const restore = (id: string, label: string) => {
    if (previewing()) return;
    commit(tr("Version wiederherstellen"), (d) => void restoreVersion(d, id));
    toast("info", tr("„{0}“ wiederhergestellt – Strg+Z holt den vorherigen Stand zurück.", label));
  };
  const remove = (id: string) => {
    if (previewing()) return;
    commit(tr("Version löschen"), (d) => deleteVersion(d, id));
    versionCache.delete(id);
  };
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const dogName = req.dog.name || tr("Hund");

  return (
    <div className="versions">
      <div className="versions-side">
        <h4>{tr("Versionen")}</h4>
        <div className="version-save">
          <input className="text" value={name} placeholder={defaultVersionName(project)} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} data-testid="version-name" />
          <button className="primary" onClick={save} data-testid="version-save">
            {tr("Stand speichern")}
          </button>
        </div>
        <ul className="version-list" data-testid="version-list">
          <li>
            <label>
              <input type="checkbox" checked={picked.includes(CURRENT)} onChange={() => toggle(CURRENT)} />
              <b>{tr("Aktueller Stand")}</b>
            </label>
          </li>
          {versions.map((v) => (
            <li key={v.id}>
              <label>
                <input type="checkbox" checked={picked.includes(v.id)} onChange={() => toggle(v.id)} data-testid="version-pick" />
                <span>
                  <b>{v.name}</b>
                  <small>{new Date(v.createdAt).toLocaleString(numberLocale(), { dateStyle: "short", timeStyle: "short" })}</small>
                </span>
              </label>
              <button className="small" onClick={() => restore(v.id, v.name)} title={tr("Diese Version als aktuellen Stand laden")} data-testid="version-restore">
                {tr("Laden")}
              </button>
              <button className="icon" onClick={() => remove(v.id)} title={tr("Entfernen")}>
                ✕
              </button>
            </li>
          ))}
        </ul>
        {versions.length === 0 && <p className="hint">{tr("Speichere Varianten deines Ausbaus als Versionen – sie stehen in der Projektdatei und lassen sich hier vergleichen und wieder laden.")}</p>}
        <h4 title={tr("0 = egal, 5 = sehr wichtig")}>{tr("Gewichtung")}</h4>
        {CRITERIA.map((c) =>
          c === "dog" && !req.dog.enabled ? null : (
            <label key={c} className="gen-weight">
              <span>{c === "dog" ? tr("{0}-Komfort", dogName) : CRITERION_LABEL[c]}</span>
              <input type="range" min={0} max={5} step={1} value={req.weights[c]} onChange={(e) => setReq({ ...req, weights: { ...req.weights, [c]: e.target.valueAsNumber } })} data-testid={`cmp-weight-${c}`} />
              <b>{req.weights[c]}</b>
            </label>
          ),
        )}
        <p className="hint">{tr("Dieselbe Gewichtung wie im Generator. Anforderungen (Körpergröße, Hund, Bettbreite, Budget) stellst du dort ein.")}</p>
        <button className="primary" onClick={run} disabled={busy || ids.length === 0} data-testid="compare-run">
          {busy ? tr("Messe …") : measured && !stale ? tr("Neu vergleichen") : tr("Vergleichen")}
        </button>
      </div>
      <div className="versions-main">
        {!measured && <p className="hint">{tr("Wähle links die Stände aus und klicke auf „Vergleichen“. Jeder Ausbau wird am 3D-Modell gemessen (Stauraum, Bett, Kopfhöhe, Boden, Gewicht, Kosten, Umbau) und mit Kollisions- und Bewegungsprüfung bewertet.")}</p>}
        {stale && <p className="issue warning">{tr("Auswahl oder Ausbau geändert – „Neu vergleichen“ aktualisiert die Messung.")}</p>}
        {compared.length > 0 && <CompareTable builds={compared} req={req} dogName={dogName} />}
      </div>
    </div>
  );
}

function CompareTable({ builds, req, dogName }: { builds: ComparedBuild[]; req: BuildRequirements; dogName: string }) {
  const criteria = CRITERIA.filter((c) => req.weights[c] > 0 && (c !== "dog" || req.dog.enabled));
  const bestScore = (c: Criterion) => Math.max(...builds.map((b) => b.scores[c]));
  const label = (c: Criterion) => (c === "dog" ? tr("{0}-Komfort", dogName) : CRITERION_LABEL[c]);
  return (
    <div className="compare-scroll">
      <table className="compare" data-testid="compare-table">
        <thead>
          <tr>
            <th />
            {builds.map((b) => (
              <th key={b.id} className={b.rank === 1 && builds.length > 1 ? "winner" : ""}>
                <div className="cmp-name">{b.label}</div>
                <div className="cmp-total" data-testid="compare-total">
                  {b.total}
                  <small>/100</small>
                </div>
                <small>{tr("Platz {0}", b.rank)}</small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{tr("Grundriss")}</td>
            {builds.map((b) => (
              <td key={b.id}>
                <Plans m={b.metrics} dogName={dogName} />
              </td>
            ))}
          </tr>
          <tr className="cmp-section">
            <td colSpan={builds.length + 1}>{tr("Bewertung (0–100, gewichtet)")}</td>
          </tr>
          {criteria.map((c) => (
            <tr key={c}>
              <td>
                {label(c)} <small className="hint">×{req.weights[c]}</small>
              </td>
              {builds.map((b) => (
                <td key={b.id} className={builds.length > 1 && b.scores[c] === bestScore(c) ? "best" : ""}>
                  <div className="cmp-bar">
                    <div style={{ width: `${b.scores[c]}%` }} />
                  </div>
                  <span>{b.scores[c]}</span>
                </td>
              ))}
            </tr>
          ))}
          <tr className="cmp-section">
            <td colSpan={builds.length + 1}>{tr("Kennzahlen")}</td>
          </tr>
          {ROWS.map((r) => {
            const best = bestOf(builds, r);
            return (
              <tr key={r.label}>
                <td>{r.label}</td>
                {builds.map((b) => (
                  <td key={b.id} className={best != null && r.value(b) === best ? "best" : ""}>
                    {r.text(b)}
                  </td>
                ))}
              </tr>
            );
          })}
          <tr className="cmp-section">
            <td colSpan={builds.length + 1}>{tr("Prüfungen")}</td>
          </tr>
          <tr>
            <td>{tr("Funktionsprüfung")}</td>
            {builds.map((b) => (
              <td key={b.id}>
                <ul className="cmp-checks">
                  {b.checks
                    .filter((ch) => ch.state !== "ok")
                    .map((ch) => (
                      <li key={ch.id} className={`gen-check-${ch.state}`} title={ch.detail}>
                        {ICON[ch.state]} {ch.title}
                      </li>
                    ))}
                  {b.checks.every((ch) => ch.state === "ok") && <li className="gen-check-ok">✓ {tr("alles in Ordnung")}</li>}
                </ul>
              </td>
            ))}
          </tr>
          <tr>
            <td>{tr("Stärken")}</td>
            {builds.map((b) => (
              <td key={b.id} className="cmp-strengths">
                {b.strengths.map(label).join(", ") || "–"}
              </td>
            ))}
          </tr>
          <tr>
            <td>{tr("Schwächen")}</td>
            {builds.map((b) => (
              <td key={b.id} className="cmp-weaknesses" data-testid="compare-weaknesses">
                {b.weaknesses.map((c) => `${label(c)} (${b.scores[c]})`).join(", ") || "–"}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
