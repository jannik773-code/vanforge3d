import { useMemo, useState } from "react";
import type { LivingMode, ModeAnimStep } from "../core/model";
import { animationLength, generateModeAnimation, modeAnimationOutdated } from "../core/modeAnimation";
import { hasLivingModes } from "../core/modes";
import { useStore } from "../state/store";
import { Modal } from "./Dialogs";

const KIND_LABEL: Record<ModeAnimStep["kind"], string> = {
  out: "ausblenden",
  in: "einblenden",
  move: "umsetzen",
  joint: "fahren/klappen",
};

const sec = (ms: number) => (ms / 1000).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function StepTable({ dir, steps }: { dir: "dayToNight" | "nightToDay"; steps: ModeAnimStep[] }) {
  const nodes = useStore((s) => s.project.nodes);
  const commit = useStore((s) => s.commit);
  const select = useStore((s) => s.select);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const order = steps.map((s, i) => ({ s, i })).sort((a, b) => a.s.start - b.s.start || a.i - b.i);
  const upd = (i: number, patch: Partial<ModeAnimStep>) =>
    commit("Umbau-Animation anpassen", (d) => {
      const st = d.modeAnimation?.[dir][i];
      if (st) Object.assign(st, patch);
    });
  if (!steps.length) return <p className="ma-muted">Keine Unterschiede in dieser Richtung.</p>;
  return (
    <table className="mode-anim-table" data-testid={`modeanim-${dir}`}>
      <thead>
        <tr>
          <th>Teil</th>
          <th>Aktion</th>
          <th title="Start in Sekunden ab dem Umschalten">Start s</th>
          <th title="Dauer in Sekunden">Dauer s</th>
          <th title="Anheben über andere Teile hinweg (nur beim Umsetzen)">Hub mm</th>
        </tr>
      </thead>
      <tbody>
        {order.map(({ s, i }) => (
          <tr key={`${s.nodeId}-${s.kind}`}>
            <td>
              <button className="linkish" onClick={() => select([s.nodeId])} title="Auswählen">
                {byId.get(s.nodeId)?.name ?? "(gelöscht)"}
              </button>
            </td>
            <td>{KIND_LABEL[s.kind]}</td>
            <td>
              <input type="number" step={0.1} min={0} value={Math.round(s.start / 100) / 10} onChange={(e) => Number.isFinite(e.target.valueAsNumber) && upd(i, { start: Math.max(0, Math.round(e.target.valueAsNumber * 1000)) })} />
            </td>
            <td>
              <input type="number" step={0.1} min={0.1} value={Math.round(s.duration / 100) / 10} onChange={(e) => Number.isFinite(e.target.valueAsNumber) && e.target.valueAsNumber > 0 && upd(i, { duration: Math.round(e.target.valueAsNumber * 1000) })} />
            </td>
            <td>
              {s.kind === "move" ? (
                <input type="number" step={10} min={0} value={s.lift ?? 0} onChange={(e) => Number.isFinite(e.target.valueAsNumber) && upd(i, { lift: Math.max(0, e.target.valueAsNumber) })} />
              ) : (
                "–"
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Dialog „Tag/Nacht-Umbau“: getrennt bearbeiten, Animation erzeugen/anpassen/abspielen. */
export function ModeAnimDialog() {
  const project = useStore((s) => s.project);
  const setUi = useStore((s) => s.setUi);
  const modeSplit = useStore((s) => s.ui.modeSplit);
  const commit = useStore((s) => s.commit);
  const setLivingMode = useStore((s) => s.setLivingMode);
  const toast = useStore((s) => s.toast);
  const [dir, setDir] = useState<"dayToNight" | "nightToDay">((project.mode ?? "day") === "day" ? "dayToNight" : "nightToDay");
  const anim = project.modeAnimation;
  const outdated = useMemo(() => modeAnimationOutdated(project), [project]);
  const mode: LivingMode = project.mode ?? "day";
  const close = () => setUi({ dialog: null });
  const generate = () => {
    const a = generateModeAnimation(project);
    if (!a.dayToNight.length && !a.nightToDay.length) {
      toast("info", "Tag und Nacht sind noch gleich aufgebaut – erst im Nachtmodus umbauen (Getrennt bearbeiten an).");
      return;
    }
    commit("Umbau-Animation erzeugen", (d) => void (d.modeAnimation = a));
    toast("success", `Umbau-Animation erzeugt: ${a.dayToNight.length} Schritte Tag → Nacht, ${a.nightToDay.length} Schritte Nacht → Tag.`);
  };
  const play = () => {
    const target: LivingMode = dir === "dayToNight" ? "night" : "day";
    close();
    if (mode === target) {
      // erst zurück in den Ausgangsmodus, dann in der gewählten Richtung
      setLivingMode(target === "night" ? "day" : "night");
      const back = anim ? animationLength(dir === "dayToNight" ? anim.nightToDay : anim.dayToNight) : 0;
      setTimeout(() => setLivingMode(target), back + 500);
    } else setLivingMode(target);
  };
  return (
    <Modal title="Tag/Nacht-Umbau" onClose={close} wide>
      <div className="mode-anim">
        <p className="hint">
          So baust du einen eigenen Umbau: <b>Getrennt bearbeiten</b> einschalten, im Tagmodus (☀) den Sitzplatz aufbauen, mit <b>U</b> in den Nachtmodus (☾) wechseln und dort das Bett
          aufbauen. Verschobene Teile behalten im anderen Modus ihre Lage, neue Teile gibt es nur im aktuellen Modus, gelöschte bleiben im anderen erhalten. Danach mit einem Klick die
          Animation erzeugen.
        </p>
        <label className="ma-check">
          <input type="checkbox" checked={modeSplit} onChange={(e) => setUi({ modeSplit: e.target.checked })} data-testid="modeanim-split" /> Tag und Nacht getrennt bearbeiten (gerade:{" "}
          {mode === "day" ? "☀ Tagaufbau" : "☾ Nachtaufbau"})
        </label>
        <div className="row-btns">
          <button className="primary" onClick={generate} disabled={!hasLivingModes(project)} data-testid="modeanim-generate">
            {anim ? "Animation neu erzeugen" : "Umbau-Animation erzeugen"}
          </button>
          {anim && (
            <button onClick={() => commit("Umbau-Animation entfernen", (d) => void delete d.modeAnimation)} data-testid="modeanim-remove">
              Animation entfernen
            </button>
          )}
        </div>
        {!hasLivingModes(project) && <p className="ma-muted">Noch kein Unterschied zwischen Tag und Nacht. Schalte „Getrennt bearbeiten“ ein und baue im Nachtmodus um.</p>}
        {anim && outdated && (
          <p className="ma-warn" data-testid="modeanim-outdated">
            Der Aufbau hat sich seit dem Erzeugen geändert (Teile dazu oder weg). Neu erzeugen, damit alle Teile mitfahren.
          </p>
        )}
        {anim && (
          <>
            <div className="row-btns">
              <div className="seg">
                <button className={dir === "dayToNight" ? "active" : ""} onClick={() => setDir("dayToNight")}>
                  ☀ → ☾ ({sec(animationLength(anim.dayToNight))} s)
                </button>
                <button className={dir === "nightToDay" ? "active" : ""} onClick={() => setDir("nightToDay")}>
                  ☾ → ☀ ({sec(animationLength(anim.nightToDay))} s)
                </button>
              </div>
              <button onClick={play} data-testid="modeanim-play">
                ▶ Abspielen
              </button>
            </div>
            <StepTable dir={dir} steps={anim[dir]} />
          </>
        )}
      </div>
    </Modal>
  );
}
