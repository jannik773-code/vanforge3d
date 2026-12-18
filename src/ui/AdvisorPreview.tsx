import { useEffect, useState } from "react";
import { applyProposal, compareBuilds, measureBuild, parseProposal, type FigureDelta, type Proposal } from "../core/advisor";
import { profileFrom } from "../core/everydayTest";
import { tr } from "../core/i18n";
import { readRequirements, useEveryday } from "../state/everyday";
import { useVehicle } from "../state/derived";
import { useStore } from "../state/store";
import { buildVehicleGeometry } from "../vehicle/geometry";
import { getDefinition, resolveMeasurements } from "../vehicle/resolve";

/** Vehicle geometry of a project outside React (same derivation as useVehicle). */
function geometryOf(p = useStore.getState().project) {
  try {
    const ms = resolveMeasurements(getDefinition(p.vehicle.definitionId), p.vehicle.variant, p.vehicle.overrides);
    return buildVehicleGeometry(ms, p.layers);
  } catch {
    return null;
  }
}

/** Applies a proposal as a preview in the viewport. Returns false when nothing could be applied. */
export function previewProposal(proposal: Proposal): boolean {
  const st = useStore.getState();
  const base = st.preview?.base ?? st.project;
  const { project, results } = applyProposal(base, proposal, geometryOf(base));
  if (!results.some((r) => r.ok)) {
    st.toast("error", tr("Der Vorschlag ließ sich nicht anwenden: {0}", results.map((r) => r.text).join(" · ")));
    return false;
  }
  st.startPreview(project, { title: proposal.title, results });
  return true;
}

/** Card under an advisor answer that carries a proposal. */
export function ProposalCard({ text }: { text: string }) {
  const { proposal, error } = parseProposal(text);
  const previewTitle = useStore((s) => s.preview?.title ?? null);
  if (error) return <div className="advisor-card advisor-error" data-testid="advisor-error">{error}</div>;
  if (!proposal) return null;
  const active = previewTitle === proposal.title;
  return (
    <div className="advisor-card" data-testid="advisor-card">
      <div className="advisor-card-title">
        {tr("Änderungsvorschlag")}: <b>{proposal.title}</b>
      </div>
      <div className="ev-note">{tr("{0} Schritte – VanForge rechnet sie nach und zeigt sie als Vorschau.", proposal.ops.length)}</div>
      <button className="primary" disabled={active} onClick={() => previewProposal(proposal)} data-testid="advisor-preview">
        {active ? tr("Vorschau läuft") : tr("Vorschau zeigen")}
      </button>
    </div>
  );
}

const TREND = { 1: "▲", 0: "", [-1]: "▼" } as const;

/** Bar over the viewport while a proposal is previewed: what was done, before/after figures, accept or discard. */
export function PreviewBar() {
  const preview = useStore((s) => s.preview);
  const project = useStore((s) => s.project);
  const accept = useStore((s) => s.acceptPreview);
  const discard = useStore((s) => s.discardPreview);
  const settings = useEveryday((s) => s.settings);
  const { geometry } = useVehicle();
  const [delta, setDelta] = useState<FigureDelta[] | null>(null);
  useEffect(() => {
    setDelta(null);
    if (!preview || !geometry) return;
    // Measuring both builds takes a moment; let the preview render first
    const t = setTimeout(() => {
      const profile = profileFrom(readRequirements(), settings);
      setDelta(compareBuilds(measureBuild(preview.base, geometry, profile), measureBuild(project, geometry, profile)));
    }, 50);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview?.base, preview?.title, geometry, settings]);
  if (!preview) return null;
  return (
    <div className="advisor-preview" data-testid="advisor-preview-bar" onPointerDown={(e) => e.stopPropagation()}>
      <div className="ev-head">
        <b>{tr("Vorschau: {0}", preview.title)}</b>
        <span className="grow" />
        <button onClick={discard} data-testid="advisor-discard">
          {tr("Verwerfen")}
        </button>
        <button className="primary" onClick={accept} data-testid="advisor-accept">
          {tr("Übernehmen")}
        </button>
      </div>
      <ul className="advisor-ops">
        {preview.results.map((r, i) => (
          <li key={i} className={r.ok ? "ok" : "skip"}>
            {r.ok ? "✓" : "✕"} {r.text}
          </li>
        ))}
      </ul>
      {delta ? (
        <table className="advisor-delta" data-testid="advisor-delta">
          <thead>
            <tr>
              <th />
              <th>{tr("vorher")}</th>
              <th>{tr("nachher")}</th>
            </tr>
          </thead>
          <tbody>
            {delta.map((d) => (
              <tr key={d.id} className={d.trend > 0 ? "better" : d.trend < 0 ? "worse" : ""} data-testid={`advisor-delta-${d.id}`}>
                <td>{d.label}</td>
                <td>{d.before}</td>
                <td>
                  {d.after} {TREND[d.trend]}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="ev-note">{tr("Rechne nach …")}</div>
      )}
      <div className="ev-note">{tr("Strg+Z verwirft die Vorschau. Übernehmen lässt sich wie jede Änderung rückgängig machen.")}</div>
    </div>
  );
}
