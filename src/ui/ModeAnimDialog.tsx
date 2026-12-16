import { useMemo, useState } from "react";
import type { LivingMode, ModeAnimStep } from "../core/model";
import { animationLength, generateModeAnimation, modeAnimationOutdated } from "../core/modeAnimation";
import { hasLivingModes } from "../core/modes";
import { useStore } from "../state/store";
import { Modal } from "./Dialogs";
import { numberLocale, tr } from "../core/i18n";

const KIND_LABEL: Record<ModeAnimStep["kind"], string> = {
  out: tr("ausblenden"),
  in: tr("einblenden"),
  move: tr("umsetzen"),
  joint: tr("fahren/klappen"),
};

const sec = (ms: number) => (ms / 1000).toLocaleString(numberLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function StepTable({ dir, steps }: { dir: "dayToNight" | "nightToDay"; steps: ModeAnimStep[] }) {
  const nodes = useStore((s) => s.project.nodes);
  const commit = useStore((s) => s.commit);
  const select = useStore((s) => s.select);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const order = steps.map((s, i) => ({ s, i })).sort((a, b) => a.s.start - b.s.start || a.i - b.i);
  const upd = (i: number, patch: Partial<ModeAnimStep>) =>
    commit(tr("Umbau-Animation anpassen"), (d) => {
      const st = d.modeAnimation?.[dir][i];
      if (st) Object.assign(st, patch);
    });
  if (!steps.length) return <p className="ma-muted">{tr("Keine Unterschiede in dieser Richtung.")}</p>;
  return (
    <table className="mode-anim-table" data-testid={`modeanim-${dir}`}>
      <thead>
        <tr>
          <th>{tr("Teil")}</th>
          <th>{tr("Aktion")}</th>
          <th title={tr("Start in Sekunden ab dem Umschalten")}>{tr("Start s")}</th>
          <th title={tr("Dauer in Sekunden")}>{tr("Dauer s")}</th>
          <th title={tr("Anheben über andere Teile hinweg (nur beim Umsetzen)")}>{tr("Hub mm")}</th>
        </tr>
      </thead>
      <tbody>
        {order.map(({ s, i }) => (
          <tr key={`${s.nodeId}-${s.kind}`}>
            <td>
              <button className="linkish" onClick={() => select([s.nodeId])} title={tr("Auswählen")}>
                {tr(byId.get(s.nodeId)?.name ?? "(gelöscht)")}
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
      toast("info", tr("Tag und Nacht sind noch gleich aufgebaut – erst im Nachtmodus umbauen (Getrennt bearbeiten an)."));
      return;
    }
    commit(tr("Umbau-Animation erzeugen"), (d) => void (d.modeAnimation = a));
    toast("success", tr("Umbau-Animation erzeugt: {0} Schritte Tag → Nacht, {1} Schritte Nacht → Tag.", a.dayToNight.length, a.nightToDay.length));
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
    <Modal title={tr("Tag/Nacht-Umbau")} onClose={close} wide>
      <div className="mode-anim">
        <p className="hint">
          {tr("So baust du einen eigenen Umbau:")} <b>{tr("Getrennt bearbeiten")}</b> {tr("einschalten, im Tagmodus (☀) den Sitzplatz aufbauen, mit")} <b>U</b> {tr("in den Nachtmodus (☾) wechseln und dort das Bett aufbauen. Verschobene Teile behalten im anderen Modus ihre Lage, neue Teile gibt es nur im aktuellen Modus, gelöschte bleiben im anderen erhalten. Danach mit einem Klick die Animation erzeugen.")}
        </p>
        <label className="ma-check">
          <input type="checkbox" checked={modeSplit} onChange={(e) => setUi({ modeSplit: e.target.checked })} data-testid="modeanim-split" /> {tr("Tag und Nacht getrennt bearbeiten (gerade:")}{" "}
          {mode === "day" ? tr("☀ Tagaufbau") : tr("☾ Nachtaufbau")})
        </label>
        <div className="row-btns">
          <button className="primary" onClick={generate} disabled={!hasLivingModes(project)} data-testid="modeanim-generate">
            {anim ? tr("Animation neu erzeugen") : tr("Umbau-Animation erzeugen")}
          </button>
          {anim && (
            <button onClick={() => commit(tr("Umbau-Animation entfernen"), (d) => void delete d.modeAnimation)} data-testid="modeanim-remove">
              {tr("Animation entfernen")}
            </button>
          )}
        </div>
        {!hasLivingModes(project) && <p className="ma-muted">{tr("Noch kein Unterschied zwischen Tag und Nacht. Schalte „Getrennt bearbeiten“ ein und baue im Nachtmodus um.")}</p>}
        {anim && outdated && (
          <p className="ma-warn" data-testid="modeanim-outdated">
            {tr("Der Aufbau hat sich seit dem Erzeugen geändert (Teile dazu oder weg). Neu erzeugen, damit alle Teile mitfahren.")}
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
                {tr("▶ Abspielen")}
              </button>
            </div>
            <StepTable dir={dir} steps={anim[dir]} />
          </>
        )}
      </div>
    </Modal>
  );
}
