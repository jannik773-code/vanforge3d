import { useMemo, useRef, useState } from "react";
import type { PanelCut, PanelCutHole, PartNode } from "../core/model";
import {
  CUT_TEMPLATES,
  cutAreaMm2,
  effectiveCut,
  flattenOutline,
  holePolygon,
  maxRadiusAt,
  outlineBounds,
  outlineLength,
  planeAxes,
  planeSize,
  templateCut,
  validateCut,
  type CutTemplateId,
  type UV,
} from "../core/panelCut";
import { findNode, setPanelCut } from "../core/project";
import { newId } from "../core/ids";
import { useStore } from "../state/store";
import { Modal } from "./Dialogs";
import { NumberField, fmtNum } from "./NumberField";
import { tr } from "../core/i18n";

const AXIS_HINT: Record<string, string> = { x: tr("X (quer)"), y: tr("Y (längs)"), z: tr("Z (Höhe)") };

type Sel = { kind: "pt"; i: number } | { kind: "hole"; id: string } | null;

/**
 * Zuschnitt-Editor: Kontur einer Platte frei formen (Ecken ziehen, Ecken einfügen, Radien, Schrägen,
 * Ausklinkungen) und Ausschnitte setzen – z. B. um eine Verkleidung genau in ein Blechfeld zu passen.
 */
export function CutEditor() {
  const setUi = useStore((s) => s.setUi);
  const id = useStore((s) => s.ui.cutEditorTarget);
  const node = useStore((s) => (id ? s.project.nodes.find((n) => n.id === id) : undefined));
  const close = () => setUi({ dialog: null, cutEditorTarget: null });
  if (!node || node.type !== "part" || node.category !== "panel") {
    return (
      <Modal title={tr("Zuschnitt")} onClose={close}>
        <p className="hint">{tr("Bitte zuerst eine Platte auswählen.")}</p>
      </Modal>
    );
  }
  return <CutEditorBody node={node} close={close} />;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

function CutEditorBody({ node, close }: { node: PartNode; close: () => void }) {
  const commit = useStore((s) => s.commit);
  const { w: W, h: H } = planeSize(node);
  const [ua, va] = planeAxes(node.thicknessAxis);
  const [cut, setCut] = useState<PanelCut>(() => structuredClone(effectiveCut(node)));
  const [sel, setSel] = useState<Sel>(null);
  const [grid, setGrid] = useState(5);
  const [allR, setAllR] = useState(30);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drag = useRef<null | { kind: "pt"; i: number } | { kind: "hole"; id: string; du: number; dv: number }>(null);

  const flat = useMemo(() => flattenOutline(cut.outline), [cut]);
  const bounds = useMemo(() => outlineBounds([...flat, { u: 0, v: 0 }, { u: W, v: H }]), [flat, W, H]);
  const span = Math.max(bounds.u1 - bounds.u0, bounds.v1 - bounds.v0, 50);
  const pad = span * 0.12;
  const vb = { x: bounds.u0 - pad, y: -bounds.v1 - pad, w: bounds.u1 - bounds.u0 + 2 * pad, h: bounds.v1 - bounds.v0 + 2 * pad };
  const px = vb.w / 640; // mm je Bildschirmpixel (ungefähr)
  const issues = useMemo(() => validateCut(cut), [cut]);
  const nb = outlineBounds(flat);

  const snapV = (v: number, e?: { shiftKey: boolean }) => {
    const g = e?.shiftKey ? 1 : grid;
    return g > 0 ? Math.round(v / g) * g : r1(v);
  };
  const toPlane = (e: { clientX: number; clientY: number }): UV => {
    const svg = svgRef.current!;
    const m = svg.getScreenCTM();
    if (!m) return { u: 0, v: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { u: p.x, v: -p.y };
  };
  const update = (fn: (c: PanelCut) => void) =>
    setCut((cur) => {
      const next = structuredClone(cur);
      fn(next);
      return next;
    });

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const q = toPlane(e);
    if (d.kind === "pt") update((c) => void Object.assign(c.outline[d.i]!, { u: snapV(q.u, e), v: snapV(q.v, e) }));
    else
      update((c) => {
        const h = c.holes?.find((x) => x.id === d.id);
        if (h) Object.assign(h, { u: snapV(q.u - d.du, e), v: snapV(q.v - d.dv, e) });
      });
  };
  const endDrag = () => (drag.current = null);

  const insertOnEdge = (i: number, e: React.PointerEvent) => {
    e.stopPropagation();
    const q = toPlane(e);
    const p = { u: snapV(q.u, e), v: snapV(q.v, e) };
    update((c) => void c.outline.splice(i + 1, 0, p));
    setSel({ kind: "pt", i: i + 1 });
    drag.current = { kind: "pt", i: i + 1 };
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const applyTemplate = (t: CutTemplateId) => {
    // Vorlage im aktuellen Hüllmaß der Kontur
    const tw = r1(nb.u1 - nb.u0) || W;
    const th = r1(nb.v1 - nb.v0) || H;
    const c = templateCut(t, tw, th, t === "rounded" ? { r: allR } : {});
    setCut({ outline: c.outline.map((p) => ({ ...p, u: p.u + nb.u0, v: p.v + nb.v0 })), ...(cut.holes?.length ? { holes: cut.holes } : {}) });
    setSel(null);
  };
  const addHole = (kind: "rect" | "circle") => {
    const cu = r1((nb.u0 + nb.u1) / 2);
    const cv = r1((nb.v0 + nb.v1) / 2);
    const h: PanelCutHole = kind === "circle" ? { id: newId("h"), kind, u: cu, v: cv, w: 68, h: 68 } : { id: newId("h"), kind, u: cu, v: cv, w: 120, h: 80, r: 10 };
    update((c) => void (c.holes = [...(c.holes ?? []), h]));
    setSel({ kind: "hole", id: h.id });
  };
  const apply = () => {
    commit(tr("Zuschnitt"), (d) => {
      const n = findNode(d, node.id);
      if (n && n.type === "part") setPanelCut(n, cut);
    });
    close();
  };
  const reset = () => {
    commit(tr("Zuschnitt entfernen"), (d) => {
      const n = findNode(d, node.id);
      if (n && n.type === "part") setPanelCut(n, null);
    });
    close();
  };

  const selPt = sel?.kind === "pt" ? cut.outline[sel.i] : undefined;
  const selHole = sel?.kind === "hole" ? cut.holes?.find((h) => h.id === sel.id) : undefined;
  const path = (pts: UV[]) => pts.map((p, i) => `${i ? "L" : "M"}${p.u} ${-p.v}`).join(" ") + " Z";
  const fs = 13 * px;

  return (
    <Modal title={tr("Zuschnitt: {0} {1}", node.partNo, tr(node.name))} onClose={close} wide>
      <div className="cut-editor" data-testid="cut-editor">
        <div className="cut-canvas">
          <div className="cut-tools">
            {CUT_TEMPLATES.map((t) => (
              <button key={t.id} title={tr(t.hint)} onClick={() => applyTemplate(t.id)} data-testid={`cut-tpl-${t.id}`}>
                {tr(t.label)}
              </button>
            ))}
            <span className="sep" />
            <button onClick={() => addHole("rect")} data-testid="cut-add-rect" title={tr("Rechteckiger Ausschnitt, z. B. für Schalter, Lüftungsgitter, Durchgriff")}>
              {tr("+ Ausschnitt eckig")}
            </button>
            <button onClick={() => addHole("circle")} data-testid="cut-add-circle" title={tr("Runder Ausschnitt, Standard Ø 68 mm (Unterputzdose)")}>
              {tr("+ Ausschnitt rund")}
            </button>
          </div>
          <svg
            ref={svgRef}
            viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
            className="cut-svg"
            onPointerMove={onMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onPointerDown={() => setSel(null)}
            data-testid="cut-svg"
          >
            {/* Raster */}
            <defs>
              <pattern id="cutgrid" width={50} height={50} patternUnits="userSpaceOnUse" x={0} y={0}>
                <path d="M50 0 L0 0 0 50" fill="none" stroke="#dfe3e8" strokeWidth={px} />
              </pattern>
            </defs>
            <rect x={vb.x} y={vb.y} width={vb.w} height={vb.h} fill="url(#cutgrid)" />
            {/* ursprüngliches Hüllrechteck */}
            <rect x={0} y={-H} width={W} height={H} fill="none" stroke="#9aa1ab" strokeDasharray={`${6 * px} ${5 * px}`} strokeWidth={px} />
            <path d={[path(flat), ...(cut.holes ?? []).map((h) => path(holePolygon(h)))].join(" ")} fillRule="evenodd" className="cut-shape" strokeWidth={2 * px} />
            {/* Kanten: Klick fügt eine Ecke ein */}
            {cut.outline.map((p, i) => {
              const q = cut.outline[(i + 1) % cut.outline.length]!;
              const len = Math.hypot(q.u - p.u, q.v - p.v);
              const mu = (p.u + q.u) / 2;
              const mv = (p.v + q.v) / 2;
              return (
                <g key={`e${i}`}>
                  <line x1={p.u} y1={-p.v} x2={q.u} y2={-q.v} className="cut-edge" strokeWidth={12 * px} onPointerDown={(e) => insertOnEdge(i, e)} data-testid={`cut-edge-${i}`}>
                    <title>{tr("Klicken: hier eine Ecke einfügen")}</title>
                  </line>
                  {len > 60 * px && (
                    <text x={mu} y={-mv} fontSize={fs} className="cut-dim" textAnchor="middle" dominantBaseline="middle">
                      {fmtNum(len, 0)}
                    </text>
                  )}
                </g>
              );
            })}
            {(cut.holes ?? []).map((h) => (
              <path
                key={h.id}
                d={path(holePolygon(h))}
                className={`cut-hole ${sel?.kind === "hole" && sel.id === h.id ? "sel" : ""}`}
                strokeWidth={2 * px}
                data-testid={`cut-hole-${h.id}`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const q = toPlane(e);
                  setSel({ kind: "hole", id: h.id });
                  drag.current = { kind: "hole", id: h.id, du: q.u - h.u, dv: q.v - h.v };
                  svgRef.current?.setPointerCapture(e.pointerId);
                }}
              />
            ))}
            {cut.outline.map((p, i) => (
              <circle
                key={`p${i}`}
                cx={p.u}
                cy={-p.v}
                r={7 * px}
                className={`cut-pt ${sel?.kind === "pt" && sel.i === i ? "sel" : ""}`}
                strokeWidth={2 * px}
                data-testid={`cut-pt-${i}`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setSel({ kind: "pt", i });
                  drag.current = { kind: "pt", i };
                  svgRef.current?.setPointerCapture(e.pointerId);
                }}
              />
            ))}
            <text x={bounds.u0} y={-bounds.v0 + 2.2 * fs} fontSize={fs} className="cut-axis">
              → {AXIS_HINT[ua]}   ↑ {AXIS_HINT[va]}
            </text>
          </svg>
          <p className="hint">{tr("Ecken ziehen · Kante anklicken = neue Ecke · Ausschnitt ziehen zum Verschieben · Umschalt = 1-mm-Schritte")}</p>
        </div>
        <div className="cut-side">
          <h4>{tr("Raster")}</h4>
          <div className="presets">
            {[1, 5, 10, 50].map((g) => (
              <button key={g} className={grid === g ? "active" : ""} onClick={() => setGrid(g)}>
                {g} mm
              </button>
            ))}
          </div>
          <h4>{tr("Alle Ecken")}</h4>
          <div className="row">
            <NumberField label={tr("Radius")} value={allR} min={0} max={1000} onCommit={setAllR} testId="cut-all-r" />
            <button onClick={() => update((c) => c.outline.forEach((p) => (allR > 0 ? (p.r = allR) : delete p.r)))} data-testid="cut-all-r-apply">
              {tr("Runden")}
            </button>
          </div>
          {selPt && sel?.kind === "pt" && (
            <section className="cut-sel" data-testid="cut-sel-pt">
              <h4>{tr("Ecke {0}", sel.i + 1)}</h4>
              <NumberField label={tr("Lage {0}", AXIS_HINT[ua])} value={selPt.u} onCommit={(v) => update((c) => void (c.outline[sel.i]!.u = v))} testId="cut-pt-u" />
              <NumberField label={tr("Lage {0}", AXIS_HINT[va])} value={selPt.v} onCommit={(v) => update((c) => void (c.outline[sel.i]!.v = v))} testId="cut-pt-v" />
              <NumberField label={tr("Eckradius")} value={selPt.r ?? 0} min={0} onCommit={(v) => update((c) => void (v > 0 ? (c.outline[sel.i]!.r = v) : delete c.outline[sel.i]!.r))} testId="cut-pt-r" />
              <small className="hint">{tr("größter möglicher Radius hier: {0} mm", fmtNum(maxRadiusAt(cut.outline, sel.i), 0))}</small>
              <button
                disabled={cut.outline.length <= 3}
                onClick={() => {
                  update((c) => void c.outline.splice(sel.i, 1));
                  setSel(null);
                }}
                data-testid="cut-pt-del"
              >
                {tr("Ecke löschen")}
              </button>
            </section>
          )}
          {selHole && (
            <section className="cut-sel" data-testid="cut-sel-hole">
              <h4>{tr("Ausschnitt {0}", selHole.kind === "circle" ? "rund" : "eckig")}</h4>
              <NumberField label={tr("Mitte {0}", AXIS_HINT[ua])} value={selHole.u} onCommit={(v) => update((c) => void (c.holes!.find((h) => h.id === selHole.id)!.u = v))} testId="cut-hole-u" />
              <NumberField label={tr("Mitte {0}", AXIS_HINT[va])} value={selHole.v} onCommit={(v) => update((c) => void (c.holes!.find((h) => h.id === selHole.id)!.v = v))} testId="cut-hole-v" />
              {selHole.kind === "circle" ? (
                <NumberField label={tr("Durchmesser")} value={selHole.w} min={1} onCommit={(v) => update((c) => void Object.assign(c.holes!.find((h) => h.id === selHole.id)!, { w: v, h: v }))} testId="cut-hole-d" />
              ) : (
                <>
                  <NumberField label={tr("Breite")} value={selHole.w} min={1} onCommit={(v) => update((c) => void (c.holes!.find((h) => h.id === selHole.id)!.w = v))} testId="cut-hole-w" />
                  <NumberField label={tr("Höhe")} value={selHole.h} min={1} onCommit={(v) => update((c) => void (c.holes!.find((h) => h.id === selHole.id)!.h = v))} testId="cut-hole-h" />
                  <NumberField label={tr("Eckradius")} value={selHole.r ?? 0} min={0} onCommit={(v) => update((c) => void (c.holes!.find((h) => h.id === selHole.id)!.r = v))} testId="cut-hole-r" />
                </>
              )}
              <button
                onClick={() => {
                  update((c) => void (c.holes = c.holes!.filter((h) => h.id !== selHole.id)));
                  setSel(null);
                }}
                data-testid="cut-hole-del"
              >
                {tr("Ausschnitt löschen")}
              </button>
            </section>
          )}
          <h4>{tr("Ergebnis")}</h4>
          <div className="kv">
            <span>{tr("Hüllmaß")}</span>
            <b data-testid="cut-bounds">
              {tr("{0} × {1} mm", fmtNum(nb.u1 - nb.u0, 1), fmtNum(nb.v1 - nb.v0, 1))}
            </b>
          </div>
          <div className="kv">
            <span>{tr("Fläche")}</span>
            <b>{fmtNum(cutAreaMm2(cut) / 1e6, 3)} m²</b>
          </div>
          <div className="kv">
            <span>{tr("Umfang (Kante)")}</span>
            <b>{fmtNum(outlineLength(cut) / 1000, 2)} m</b>
          </div>
          {issues.map((m) => (
            <div key={m} className="issue error">
              {m}
            </div>
          ))}
        </div>
      </div>
      <div className="modal-foot">
        <button onClick={reset} disabled={!node.cut} data-testid="cut-reset" title={tr("Zuschnitt entfernen, Platte wieder als Rechteck")}>
          {tr("Rechteck (Zuschnitt entfernen)")}
        </button>
        <span style={{ flex: 1 }} />
        <button onClick={close}>{tr("Abbrechen")}</button>
        <button className="primary" onClick={apply} disabled={issues.length > 0} data-testid="cut-apply">
          {tr("Übernehmen")}
        </button>
      </div>
    </Modal>
  );
}

/** Kleine Vorschau der Kontur für die Eigenschaften-Leiste */
export function CutPreview({ node }: { node: PartNode }) {
  const cut = effectiveCut(node);
  const { w, h } = planeSize(node);
  const flat = flattenOutline(cut.outline);
  const path = (pts: UV[]) => pts.map((p, i) => `${i ? "L" : "M"}${p.u} ${h - p.v}`).join(" ") + " Z";
  const m = Math.max(w, h) * 0.04;
  return (
    <svg viewBox={`${-m} ${-m} ${w + 2 * m} ${h + 2 * m}`} className="cut-preview" data-testid="cut-preview">
      <path d={[path(flat), ...(cut.holes ?? []).map((x) => path(holePolygon(x)))].join(" ")} fillRule="evenodd" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
