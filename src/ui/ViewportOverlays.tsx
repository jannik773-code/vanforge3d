import { useStore } from "../state/store";
import { findProduct } from "../core/products";
import { FASTENERS, FASTENER_KIND_LABEL, fastenerHint, findFastener, type FastenerKind } from "../core/fasteners";
import { actions } from "./actions";
import { MEASURE_TEXT } from "./measureText";
import { useSketchDraft } from "../viewport/SketchLayer";
import type { SketchPlaneKind, SketchTool } from "../core/sketch";
import { tr } from "../core/i18n";
import { usePhotoProgress } from "../viewport/render/PhotoRenderer";

const TOOLS: { t: SketchTool; label: string; title: string }[] = [
  { t: "line", label: tr("📏 Lineal"), title: tr("Gerade Linien / Linienzug. Klick setzt Punkte, 15°-Winkelfang (Umschalt = frei), Länge eintippen + Enter") },
  { t: "free", label: tr("✍ Freihand"), title: tr("Mit gedrückter Maustaste frei zeichnen") },
  { t: "rect", label: tr("▭ Rechteck"), title: tr("Zwei Ecken klicken oder Maße eintippen, z. B. 600x400 + Enter") },
];
const PLANES: { k: SketchPlaneKind; label: string }[] = [
  { k: "floor", label: tr("Boden") },
  { k: "height", label: tr("Höhe …") },
  { k: "wallLeft", label: tr("Wand links") },
  { k: "wallRight", label: tr("Wand rechts") },
];
const COLORS = ["#e0532f", "#2f6fe0", "#16a34a", "#111827", "#d97706"];

/** Werkzeugpalette und Eingabeanzeige für den Zeichenmodus. */
export function SketchPalette() {
  const tool = useStore((s) => s.ui.sketchTool);
  const plane = useStore((s) => s.ui.sketchPlane);
  const color = useStore((s) => s.ui.sketchColor);
  const setUi = useStore((s) => s.setUi);
  const typed = useSketchDraft((s) => s.typed);
  const nPoints = useSketchDraft((s) => s.points.length);
  if (!tool) return null;
  const hint =
    tool === "line"
      ? nPoints === 0
        ? tr("Startpunkt klicken")
        : tr("Nächster Punkt: klicken oder Länge tippen (z. B. 1200 oder 1200<45) + Enter · Doppelklick/Esc beendet · Klick auf Startpunkt schließt")
      : tool === "rect"
        ? nPoints === 0
          ? tr("Erste Ecke klicken")
          : tr("Gegenecke klicken oder Maße tippen (z. B. 600x400) + Enter")
        : tr("Mit gedrückter linker Maustaste zeichnen");
  return (
    <div className="sketch-palette" data-testid="sketch-palette" onPointerDown={(e) => e.stopPropagation()}>
      <div className="sp-row">
        {TOOLS.map((x) => (
          <button key={x.t} className={`tb ${tool === x.t ? "active" : ""}`} title={tr(x.title)} onClick={() => setUi({ sketchTool: x.t })} data-testid={`sketch-tool-${x.t}`}>
            {tr(x.label)}
          </button>
        ))}
        <span className="sp-sep" />
        <select className="tb-select" value={plane.kind} title={tr("Zeichenebene")} data-testid="sketch-plane" onChange={(e) => setUi({ sketchPlane: { kind: e.target.value as SketchPlaneKind, offset: plane.kind === "height" ? plane.offset : 800 } })}>
          {PLANES.map((p) => (
            <option key={p.k} value={p.k}>
              {tr(p.label)}
            </option>
          ))}
        </select>
        {plane.kind === "height" && (
          <label className="sp-height">
            Z
            <input type="number" step={10} value={plane.offset} onChange={(e) => setUi({ sketchPlane: { kind: "height", offset: Number(e.target.value) || 0 } })} />
            mm
          </label>
        )}
        <span className="sp-sep" />
        {COLORS.map((c) => (
          <button key={c} className={`sp-color ${color === c ? "active" : ""}`} style={{ background: c }} title={tr("Strichfarbe")} onClick={() => setUi({ sketchColor: c })} />
        ))}
        <span className="sp-sep" />
        <button className="tb primary" onClick={() => setUi({ sketchTool: null })} data-testid="sketch-done">
          {tr("Fertig")}
        </button>
      </div>
      <div className="sp-hint">
        {typed ? (
          <span className="sp-typed" data-testid="sketch-typed">
            {tr("Eingabe:")} <b>{typed}</b> {tr("mm ⏎")}
          </span>
        ) : (
          hint
        )}
        <span className="sp-mouse"> {tr("· Kamera: rechte Maustaste drehen, mittlere verschieben, W/A/S/D")}</span>
      </div>
    </div>
  );
}

/** Leiste des Befestiger-Werkzeugs: Typ wechseln, Hinweis, Fertig */
export function FastenerBar() {
  const tool = useStore((s) => s.ui.fastenerTool);
  const f = findFastener(tool ?? undefined);
  if (!f) return null;
  const kinds = [...new Set(FASTENERS.map((x) => x.kind))] as FastenerKind[];
  return (
    <div className="sketch-palette" data-testid="fastener-bar" onPointerDown={(e) => e.stopPropagation()}>
      <div className="sp-row">
        <b>{tr("🔩 Befestiger setzen")}</b>
        <select className="tb-select" value={f.id} onChange={(e) => actions.startFastenerTool(e.target.value)} data-testid="fastener-type" title={tr("Typ wechseln")}>
          {kinds.map((k) => (
            <optgroup key={k} label={FASTENER_KIND_LABEL[k]}>
              {FASTENERS.filter((x) => x.kind === k).map((x) => (
                <option key={x.id} value={x.id}>
                  {tr(x.label)}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <button className="tb primary" onClick={() => actions.startFastenerTool(null)} data-testid="fastener-done">
          {tr("Fertig")}
        </button>
      </div>
      <div className="sp-hint">
        {fastenerHint(f)}
        <br />
        {tr("Klick auf eine Fläche setzt ihn senkrecht zur Fläche – auf einem Bauteil fährt er mit, sonst sitzt er in der Karosserie. Esc beendet.")}
        <span className="sp-mouse"> {tr("· Kamera: linke Maustaste ziehen")}</span>
      </div>
    </div>
  );
}

/** Fahrzeug-Steuerung im Ansichtsfenster: Schiebetür und Blech-Transparenz. */
export function VehicleControls() {
  const exteriorHidden = useStore((s) => s.ui.hidden.exterior);
  const transparency = useStore((s) => s.ui.bodyTransparency);
  const open = useStore((s) => s.ui.slideDoorOpen);
  const rearOpen = useStore((s) => s.ui.rearDoorOpen);
  const scenery = useStore((s) => s.ui.scenery);
  const windowsOpen = useStore((s) => s.ui.windowsOpen);
  const hasWindows = useStore((s) => s.project.nodes.some((n) => n.type === "part" && findProduct(n.productId)?.kind === "window"));
  const setUi = useStore((s) => s.setUi);
  if (exteriorHidden) return null;
  return (
    <div className="vehicle-controls" data-testid="vehicle-controls">
      <button className={`tb ${open ? "active" : ""}`} onClick={() => setUi({ slideDoorOpen: !open })} data-testid="slide-door-toggle" title={tr("Schiebetür rechts öffnen/schließen (Darstellung)")}>
        {open ? tr("Schiebetür schließen") : tr("Schiebetür öffnen")}
      </button>
      <button className={`tb ${rearOpen ? "active" : ""}`} onClick={() => setUi({ rearDoorOpen: !rearOpen })} data-testid="rear-door-toggle" title={tr("Hecktüren (60/40) öffnen/schließen (Darstellung)")}>
        {rearOpen ? tr("Hecktüren schließen") : tr("Hecktüren öffnen")}
      </button>
      {hasWindows && (
        <button className={`tb ${windowsOpen ? "active" : ""}`} onClick={() => setUi({ windowsOpen: !windowsOpen })} data-testid="windows-toggle" title={tr("Aufstellfenster aufstellen/schließen (Darstellung)")}>
          {windowsOpen ? tr("Fenster schließen") : tr("Fenster aufstellen")}
        </button>
      )}
      <button className={`tb ${scenery ? "active" : ""}`} onClick={() => setUi({ scenery: !scenery })} data-testid="scenery-toggle" title={tr("Natur-Szenerie ein/aus (Taste L)")}>
        {tr("Natur")}
      </button>
      <button className="tb" onClick={() => setUi({ bodyTransparency: 0, view: "outside", viewNonce: useStore.getState().ui.viewNonce + 1 })} data-testid="photo-view" title={tr("Geschlossenes Auto von außen in Stehhöhe ansehen")}>
        {tr("Fotoansicht")}
      </button>
      <label className="vc-slider" title={tr("Wie durchsichtig das Außenblech ist. 0 % = geschlossenes Auto")}>
        {tr("Blech-Transparenz")}
        <input type="range" min={0} max={100} step={5} value={transparency} onChange={(e) => setUi({ bodyTransparency: Number(e.target.value) })} data-testid="body-transparency" />
        <span className="vc-val">{transparency} %</span>
      </label>
    </div>
  );
}

/** Status and actions while the path-traced photo render runs: progress, save as PNG, back to planning. */
export function PhotoBar() {
  const active = useStore((s) => s.ui.photoRender);
  const setUi = useStore((s) => s.setUi);
  const samples = usePhotoProgress((s) => s.samples);
  const preparing = usePhotoProgress((s) => s.preparing);
  const error = usePhotoProgress((s) => s.error);
  if (!active) return null;
  const target = 300;
  const pct = Math.min(100, Math.round((samples / target) * 100));
  const save = () => {
    const canvas = document.querySelector<HTMLCanvasElement>(".viewport canvas");
    if (!canvas) return;
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `${useStore.getState().project.meta.name || "VanForge"} – ${tr("Foto")}.png`;
    a.click();
  };
  return (
    <div className="photo-bar" data-testid="photo-bar">
      <div className="pb-title">
        <span className="pb-dot" /> {tr("Foto-Rendering")}
      </div>
      <div className="pb-progress" title={tr("Jeder Durchgang verfolgt neue Lichtstrahlen; das Bild wird mit der Zeit rauschfrei.")}>
        <div className="pb-track">
          <div className="pb-fill" style={{ width: `${preparing ? 0 : pct}%` }} />
        </div>
        <span className="pb-label" data-testid="photo-samples">
          {error ? tr("Fehler: {0}", error) : preparing ? tr("Szene wird vorbereitet …") : samples >= target ? tr("fertig · {0} Durchgänge", samples) : tr("{0} / {1} Durchgänge", samples, target)}
        </span>
      </div>
      <button className="tb" onClick={save} disabled={preparing} data-testid="photo-save" title={tr("Aktuelles Bild als PNG speichern")}>
        {tr("Bild speichern")}
      </button>
      <button className="tb primary" onClick={() => setUi({ photoRender: false })} data-testid="photo-close" title={tr("Zurück zur Planungsansicht")}>
        {tr("Fertig")}
      </button>
      <div className="pb-hint">{tr("Kamera bewegen startet das Rendering neu. Am schönsten in der Fotoansicht oder im Innenraum.")}</div>
    </div>
  );
}

/** Bar of the measuring tool ("Zollstock"): hint, number of lines, clear all, done. */
export function MeasureBar() {
  const active = useStore((s) => s.ui.measureMode);
  const hasStart = useStore((s) => s.ui.measureStart !== null);
  const count = useStore((s) => s.ui.measureLines.length);
  if (!active) return null;
  return (
    <div className="sketch-palette" data-testid="measure-bar" onPointerDown={(e) => e.stopPropagation()}>
      <div className="sp-row">
        <b>{MEASURE_TEXT.barTitle}</b>
        <span className="sp-sep" />
        <span className="sp-hint" data-testid="measure-count">
          {MEASURE_TEXT.count(count)}
        </span>
        <button className="tb" title={MEASURE_TEXT.clearAllTitle} disabled={count === 0} onClick={() => actions.removeMeasureLine(null)} data-testid="measure-clear">
          {MEASURE_TEXT.clearAll}
        </button>
        <button className="tb primary" title={MEASURE_TEXT.doneTitle} onClick={() => actions.setMeasureMode(false)} data-testid="measure-done">
          {MEASURE_TEXT.done}
        </button>
      </div>
      <div className="sp-hint">
        {hasStart ? MEASURE_TEXT.hintEnd : MEASURE_TEXT.hintStart}
        <span className="sp-mouse"> · {MEASURE_TEXT.hintMouse}</span>
      </div>
    </div>
  );
}
