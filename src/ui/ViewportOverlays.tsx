import { useStore } from "../state/store";
import { findProduct } from "../core/products";
import { FASTENERS, FASTENER_KIND_LABEL, fastenerHint, findFastener, type FastenerKind } from "../core/fasteners";
import { actions } from "./actions";
import { useSketchDraft } from "../viewport/SketchLayer";
import type { SketchPlaneKind, SketchTool } from "../core/sketch";
import { usePhotoProgress } from "../viewport/render/PhotoRenderer";

const TOOLS: { t: SketchTool; label: string; title: string }[] = [
  { t: "line", label: "📏 Lineal", title: "Gerade Linien / Linienzug. Klick setzt Punkte, 15°-Winkelfang (Umschalt = frei), Länge eintippen + Enter" },
  { t: "free", label: "✍ Freihand", title: "Mit gedrückter Maustaste frei zeichnen" },
  { t: "rect", label: "▭ Rechteck", title: "Zwei Ecken klicken oder Maße eintippen, z. B. 600x400 + Enter" },
];
const PLANES: { k: SketchPlaneKind; label: string }[] = [
  { k: "floor", label: "Boden" },
  { k: "height", label: "Höhe …" },
  { k: "wallLeft", label: "Wand links" },
  { k: "wallRight", label: "Wand rechts" },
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
        ? "Startpunkt klicken"
        : "Nächster Punkt: klicken oder Länge tippen (z. B. 1200 oder 1200<45) + Enter · Doppelklick/Esc beendet · Klick auf Startpunkt schließt"
      : tool === "rect"
        ? nPoints === 0
          ? "Erste Ecke klicken"
          : "Gegenecke klicken oder Maße tippen (z. B. 600x400) + Enter"
        : "Mit gedrückter linker Maustaste zeichnen";
  return (
    <div className="sketch-palette" data-testid="sketch-palette" onPointerDown={(e) => e.stopPropagation()}>
      <div className="sp-row">
        {TOOLS.map((x) => (
          <button key={x.t} className={`tb ${tool === x.t ? "active" : ""}`} title={x.title} onClick={() => setUi({ sketchTool: x.t })} data-testid={`sketch-tool-${x.t}`}>
            {x.label}
          </button>
        ))}
        <span className="sp-sep" />
        <select className="tb-select" value={plane.kind} title="Zeichenebene" data-testid="sketch-plane" onChange={(e) => setUi({ sketchPlane: { kind: e.target.value as SketchPlaneKind, offset: plane.kind === "height" ? plane.offset : 800 } })}>
          {PLANES.map((p) => (
            <option key={p.k} value={p.k}>
              {p.label}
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
          <button key={c} className={`sp-color ${color === c ? "active" : ""}`} style={{ background: c }} title="Strichfarbe" onClick={() => setUi({ sketchColor: c })} />
        ))}
        <span className="sp-sep" />
        <button className="tb primary" onClick={() => setUi({ sketchTool: null })} data-testid="sketch-done">
          Fertig
        </button>
      </div>
      <div className="sp-hint">
        {typed ? (
          <span className="sp-typed" data-testid="sketch-typed">
            Eingabe: <b>{typed}</b> mm ⏎
          </span>
        ) : (
          hint
        )}
        <span className="sp-mouse"> · Kamera: rechte Maustaste drehen, mittlere verschieben, W/A/S/D</span>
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
        <b>🔩 Befestiger setzen</b>
        <select className="tb-select" value={f.id} onChange={(e) => actions.startFastenerTool(e.target.value)} data-testid="fastener-type" title="Typ wechseln">
          {kinds.map((k) => (
            <optgroup key={k} label={FASTENER_KIND_LABEL[k]}>
              {FASTENERS.filter((x) => x.kind === k).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <button className="tb primary" onClick={() => actions.startFastenerTool(null)} data-testid="fastener-done">
          Fertig
        </button>
      </div>
      <div className="sp-hint">
        {fastenerHint(f)}
        <br />
        Klick auf eine Fläche setzt ihn senkrecht zur Fläche – auf einem Bauteil fährt er mit, sonst sitzt er in der Karosserie. Esc beendet.
        <span className="sp-mouse"> · Kamera: linke Maustaste ziehen</span>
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
      <button className={`tb ${open ? "active" : ""}`} onClick={() => setUi({ slideDoorOpen: !open })} data-testid="slide-door-toggle" title="Schiebetür rechts öffnen/schließen (Darstellung)">
        {open ? "Schiebetür schließen" : "Schiebetür öffnen"}
      </button>
      <button className={`tb ${rearOpen ? "active" : ""}`} onClick={() => setUi({ rearDoorOpen: !rearOpen })} data-testid="rear-door-toggle" title="Hecktüren (60/40) öffnen/schließen (Darstellung)">
        {rearOpen ? "Hecktüren schließen" : "Hecktüren öffnen"}
      </button>
      {hasWindows && (
        <button className={`tb ${windowsOpen ? "active" : ""}`} onClick={() => setUi({ windowsOpen: !windowsOpen })} data-testid="windows-toggle" title="Aufstellfenster aufstellen/schließen (Darstellung)">
          {windowsOpen ? "Fenster schließen" : "Fenster aufstellen"}
        </button>
      )}
      <button className={`tb ${scenery ? "active" : ""}`} onClick={() => setUi({ scenery: !scenery })} data-testid="scenery-toggle" title="Natur-Szenerie ein/aus (Taste L)">
        Natur
      </button>
      <button className="tb" onClick={() => setUi({ bodyTransparency: 0, view: "outside", viewNonce: useStore.getState().ui.viewNonce + 1 })} data-testid="photo-view" title="Geschlossenes Auto von außen in Stehhöhe ansehen">
        Fotoansicht
      </button>
      <label className="vc-slider" title="Wie durchsichtig das Außenblech ist. 0 % = geschlossenes Auto">
        Blech-Transparenz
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
    a.download = `${useStore.getState().project.meta.name || "VanForge"} – Foto.png`;
    a.click();
  };
  return (
    <div className="photo-bar" data-testid="photo-bar">
      <div className="pb-title">
        <span className="pb-dot" /> Foto-Rendering
      </div>
      <div className="pb-progress" title="Jeder Durchgang verfolgt neue Lichtstrahlen; das Bild wird mit der Zeit rauschfrei.">
        <div className="pb-track">
          <div className="pb-fill" style={{ width: `${preparing ? 0 : pct}%` }} />
        </div>
        <span className="pb-label" data-testid="photo-samples">
          {error ? `Fehler: ${error}` : preparing ? "Szene wird vorbereitet …" : samples >= target ? `fertig · ${samples} Durchgänge` : `${samples} / ${target} Durchgänge`}
        </span>
      </div>
      <button className="tb" onClick={save} disabled={preparing} data-testid="photo-save" title="Aktuelles Bild als PNG speichern">
        Bild speichern
      </button>
      <button className="tb primary" onClick={() => setUi({ photoRender: false })} data-testid="photo-close" title="Zurück zur Planungsansicht">
        Fertig
      </button>
      <div className="pb-hint">Kamera bewegen startet das Rendering neu. Am schönsten in der Fotoansicht oder im Innenraum.</div>
    </div>
  );
}
