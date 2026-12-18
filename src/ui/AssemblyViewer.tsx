import { useEffect, useMemo, useRef, useState } from "react";
import { explodedDrawing, furnitureAssemblies, partsTable, stageDrawing, type FurnitureAssembly, type IsoDrawing } from "../core/assembly";
import { tr } from "../core/i18n";
import { useStore } from "../state/store";

/** SVG of an isometric drawing; ghost faces are pale and see-through so the highlighted parts stay visible. */
export function IsoSvg({ d, className, testId }: { d: IsoDrawing; className?: string; testId?: string }) {
  const size = Math.max(d.maxX - d.minX, d.maxY - d.minY, 1);
  const pad = size * 0.04;
  const r = size * 0.03;
  const sw = size / 600;
  return (
    <svg className={className} viewBox={`${d.minX - pad} ${d.minY - pad} ${d.maxX - d.minX + 2 * pad} ${d.maxY - d.minY + 2 * pad}`} role="img" data-testid={testId}>
      {d.faces.map((f, i) => (
        <polygon key={i} points={f.pts.map((p) => p.join(",")).join(" ")} fill={f.fill} fillOpacity={f.state === "ghost" ? 0.18 : 1} stroke={f.state === "ghost" ? "#9aa3ad" : "#2b3038"} strokeOpacity={f.state === "ghost" ? 0.35 : 0.9} strokeWidth={f.state === "new" ? sw * 1.6 : sw} strokeLinejoin="round" />
      ))}
      {d.balloons.map((b, i) => (
        <g key={i} className="iso-balloon">
          <line x1={b.ax} y1={b.ay} x2={b.x} y2={b.y} stroke="#2b3038" strokeWidth={sw} />
          <circle cx={b.ax} cy={b.ay} r={sw * 2.5} fill="#2b3038" />
          <circle cx={b.x} cy={b.y} r={r} fill="#fff" stroke="#2b3038" strokeWidth={sw} />
          <text x={b.x} y={b.y + r * 0.36} fontSize={r * (b.text.length > 2 ? 0.85 : 1.05)} textAnchor="middle">
            {b.text}
          </text>
        </g>
      ))}
    </svg>
  );
}

const FLY_MS = 900;

/** Step-by-step assembly of one piece of furniture: exploded view, stage player with fly-in animation, parts list. */
export function AssemblyViewer() {
  const project = useStore((s) => s.project);
  const assemblies = useMemo(() => furnitureAssemblies(project), [project]);
  const [groupId, setGroupId] = useState<string | null>(null);
  const a: FurnitureAssembly | undefined = assemblies.find((x) => x.groupId === groupId) ?? assemblies[0];
  const [stage, setStage] = useState(0); // 0 = exploded overview
  const [fly, setFly] = useState(0);
  const [playing, setPlaying] = useState(false);
  const raf = useRef(0);

  useEffect(() => setStage(0), [a?.groupId]);

  // Fly-in animation of the current stage's parts
  useEffect(() => {
    if (stage === 0) return;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / FLY_MS);
      setFly(1 - (1 - (1 - k) ** 3));
      if (k < 1) raf.current = requestAnimationFrame(tick);
    };
    setFly(1);
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [stage, a?.groupId]);

  // Play: next stage after each animation
  useEffect(() => {
    if (!playing || !a) return;
    if (stage >= a.stages.length) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => setStage((s) => s + 1), stage === 0 ? 400 : FLY_MS + 1300);
    return () => clearTimeout(t);
  }, [playing, stage, a]);

  const drawing = useMemo(() => {
    if (!a) return null;
    return stage === 0 ? explodedDrawing(project, a) : stageDrawing(project, a, stage, { fly, ghost: true });
  }, [project, a, stage, fly]);
  const table = useMemo(() => (a ? partsTable(a) : []), [a]);
  if (!a || !drawing) return <p className="hint">{tr("Keine Möbel im Ausbau.")}</p>;
  const cur = a.stages.find((s) => s.no === stage);

  return (
    <div className="assembly" data-testid="assembly-viewer">
      <div className="assembly-head">
        <select value={a.groupId} onChange={(e) => setGroupId(e.target.value)} data-testid="assembly-select">
          {assemblies.map((x) => (
            <option key={x.groupId} value={x.groupId}>
              {x.name}
            </option>
          ))}
        </select>
        <div className="seg">
          <button onClick={() => setStage(Math.max(0, stage - 1))} disabled={stage === 0} title={tr("Zurück")}>
            ◀
          </button>
          <button className={playing ? "active" : ""} onClick={() => (playing ? setPlaying(false) : (setStage(stage >= a.stages.length ? 0 : stage), setPlaying(true)))} data-testid="assembly-play">
            {playing ? tr("❚❚ Pause") : tr("▶ Abspielen")}
          </button>
          <button onClick={() => setStage(Math.min(a.stages.length, stage + 1))} disabled={stage >= a.stages.length} title={tr("Weiter")} data-testid="assembly-next">
            ▶
          </button>
        </div>
        <span className="hint" data-testid="assembly-stage">
          {stage === 0 ? tr("Explosionszeichnung · {0} Teile", a.parts.length) : tr("Schritt {0} von {1}", stage, a.stages.length)}
        </span>
      </div>
      <div className="assembly-body">
        <IsoSvg d={drawing} className="assembly-svg" testId="assembly-svg" />
        <div className="assembly-side">
          <ol className="assembly-stages">
            <li className={stage === 0 ? "active" : ""}>
              <button onClick={() => setStage(0)}>{tr("Übersicht (Explosionszeichnung)")}</button>
            </li>
            {a.stages.map((s) => (
              <li key={s.no} className={s.no === stage ? "active" : s.no < stage ? "done" : ""}>
                <button onClick={() => setStage(s.no)}>
                  {s.no}. {s.title} <small>({s.partIds.length})</small>
                </button>
              </li>
            ))}
          </ol>
          {cur && <p className="assembly-text">{cur.text}</p>}
        </div>
      </div>
      <details className="assembly-parts">
        <summary>{tr("Teileliste mit Positionsnummern ({0} Zeilen)", table.length)}</summary>
        <table className="bom compact">
          <thead>
            <tr>
              <th>{tr("Pos.")}</th>
              <th>{tr("Bezeichnung")}</th>
              <th className="num">{tr("Anz.")}</th>
              <th>{tr("Maße (mm)")}</th>
              <th>{tr("Material")}</th>
              <th>{tr("Nr.")}</th>
            </tr>
          </thead>
          <tbody>
            {table.map((r) => (
              <tr key={r.pos}>
                <td>{r.pos}</td>
                <td>{r.name}</td>
                <td className="num">{r.count}</td>
                <td>{r.dims}</td>
                <td>{r.material}</td>
                <td>{r.partNos}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
