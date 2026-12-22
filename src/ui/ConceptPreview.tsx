import { useEffect, useState } from "react";
import { tr } from "../core/i18n";
import { projectMode } from "../core/modes";
import { useStore } from "../state/store";
import { actions } from "./actions";
import { Figures } from "./GeneratorDialog";

/** Bar over the viewport while a generator concept is viewed: look at it first, then keep, apply or drop it. */
export function ConceptPreviewBar() {
  const preview = useStore((s) => s.preview);
  const mode = useStore((s) => projectMode(s.project));
  const setLivingMode = useStore((s) => s.setLivingMode);
  const [name, setName] = useState("");
  useEffect(() => setName(preview?.concept ? preview.title : ""), [preview?.concept, preview?.title]);
  if (!preview?.concept) return null;
  const { letter, concept } = preview.concept;
  return (
    <div className="advisor-preview concept-preview" data-testid="concept-preview-bar" onPointerDown={(e) => e.stopPropagation()}>
      <b>{tr("Vorschlag {0}: {1}", letter, preview.title)}</b>
      <div className="seg">
        {(["day", "night"] as const).map((m) => (
          <button key={m} className={mode === m ? "active" : ""} onClick={() => setLivingMode(m)} data-testid={`concept-${m}`}>
            {m === "day" ? tr("☀ Tag") : tr("☾ Nacht")}
          </button>
        ))}
      </div>
      <form
        className="concept-keep"
        onSubmit={(e) => {
          e.preventDefault();
          actions.keepConcept(name);
        }}
      >
        <input className="text" value={name} maxLength={80} aria-label={tr("Name der Variante")} title={tr("Name der Variante")} onChange={(e) => setName(e.target.value)} data-testid="concept-name" />
        <button type="submit" className="primary" data-testid="concept-keep">
          {tr("Behalten")}
        </button>
      </form>
      <div className="concept-actions">
        <button onClick={() => actions.discardConcept()} data-testid="concept-discard">
          {tr("Nicht behalten")}
        </button>
        <button onClick={() => actions.applyConcept()} data-testid="concept-apply">
          {tr("Übernehmen und bearbeiten")}
        </button>
      </div>
      <div className="ev-note">{tr("Behalten legt den Vorschlag als Variante ab, dein Ausbau bleibt. Übernehmen ersetzt deinen Ausbau (Strg+Z holt ihn zurück).")}</div>
      {/* closed at first: the panel should leave the view on the van free */}
      <details>
        <summary>{tr("Kennzahlen")}</summary>
        <Figures m={concept.metrics} />
      </details>
    </div>
  );
}
