import { useEffect, useMemo } from "react";
import { profileFrom, runScenario, scenarioSummary, SCENARIOS, type Scenario, type ScenarioResult } from "../core/everydayTest";
import { numberLocale, tr } from "../core/i18n";
import { readRequirements, useEveryday } from "../state/everyday";
import { useVehicle } from "../state/derived";
import { useStore } from "../state/store";

const LABEL: Record<Scenario, () => string> = {
  day: () => tr("Tag"),
  night: () => tr("Nacht"),
  cooking: () => tr("Kochen"),
  dog: () => tr("Hund"),
};

const HINT: Record<Scenario, () => string> = {
  day: () => tr("Sitzen, essen, bewegen, Hundeplatz – Tagmodus."),
  night: () => tr("Liegen, aufsitzen, nachts raus, ins Fahrerhaus – Nachtmodus."),
  cooking: () => tr("Küche ausgefahren, Türen offen: Arbeitshöhe, Kühlbox, Wasser."),
  dog: () => tr("Liegen, aufstehen, drehen, ein- und aussteigen, Luft."),
};

const ICON = { ok: "✓", warn: "!", fail: "✕" } as const;
const fmtNum = (v: number) => v.toLocaleString(numberLocale(), { maximumFractionDigits: 0 });

/**
 * Runs the chosen scenario whenever the project or the travellers change (debounced: joint animations change the
 * project every frame) and moves the view into the scenario: living mode, doors, kitchen pull-outs.
 */
function useScenarioRunner() {
  const scenario = useEveryday((s) => s.scenario);
  const settings = useEveryday((s) => s.settings);
  const project = useStore((s) => s.project);
  const { geometry, measurements } = useVehicle();
  const sill = measurements.get("door.rearSillHeight")?.value ?? 560;
  useEffect(() => {
    if (!scenario || !geometry) return;
    const ev = useEveryday.getState();
    const first = ev.entered !== scenario;
    const t = setTimeout(
      () => {
        const profile = profileFrom(readRequirements(), settings);
        const result = runScenario(project, geometry, profile, scenario, sill);
        useEveryday.getState().setResult(result);
        if (first) applyView(result);
      },
      first ? 0 : 250,
    );
    return () => clearTimeout(t);
  }, [scenario, settings, project, geometry, sill]);
}

/** Moves the view into the scenario once: living mode, doors, kitchen pull-outs (restored when the scenario ends). */
function applyView(result: ScenarioResult) {
  const st = useStore.getState();
  const ev = useEveryday.getState();
  ev.setEntered(result.scenario);
  st.setLivingMode(result.mode);
  st.setUi({ slideDoorOpen: result.doors.slide, rearDoorOpen: result.doors.rear });
  const before: Record<string, number> = {};
  for (const [id, v] of Object.entries(result.joints)) {
    const n = useStore.getState().project.nodes.find((x) => x.id === id);
    if (n?.type === "group" && n.joint) before[id] = n.joint.value;
    st.animateJoint(id, v, 700, 300);
  }
  ev.setMovedJoints(before);
}

/** Opens the panel with a scenario, switches it, or closes it (null). */
export function enterScenario(next: Scenario | null) {
  const ev = useEveryday.getState();
  const st = useStore.getState();
  // Restore pull-outs the previous scenario moved
  for (const [id, v] of Object.entries(ev.movedJoints)) st.animateJoint(id, v, 450);
  ev.setMovedJoints({});
  ev.setEntered(null);
  ev.setScenario(next);
  if (!next) st.setUi({ slideDoorOpen: false, rearDoorOpen: false });
}

export function EverydayPanel() {
  const scenario = useEveryday((s) => s.scenario);
  const result = useEveryday((s) => s.result);
  const busy = useEveryday((s) => s.busy);
  const settings = useEveryday((s) => s.settings);
  const setSettings = useEveryday((s) => s.setSettings);
  const showFigures = useEveryday((s) => s.showFigures);
  const setShowFigures = useEveryday((s) => s.setShowFigures);
  useScenarioRunner();
  const setDogTravels = useEveryday((s) => s.setDogTravels);
  const req = useMemo(() => (scenario ? readRequirements() : null), [scenario, settings]);
  const withDog = req?.dog.enabled ?? false;
  if (!scenario) return null;
  const current = result && result.scenario === scenario ? result : null;
  const summary = current ? scenarioSummary(current) : null;
  return (
    <div className="everyday-panel" data-testid="everyday-panel" onPointerDown={(e) => e.stopPropagation()}>
      <div className="ev-head">
        <b>{tr("Alltagstest")}</b>
        <span className="grow" />
        <label className="ev-toggle" title={tr("Maßstäbliche Figuren im Fahrzeug zeigen")}>
          <input type="checkbox" checked={showFigures} onChange={(e) => setShowFigures(e.target.checked)} data-testid="everyday-figures" />
          {tr("Figuren")}
        </label>
        <button className="chat-icon" title={tr("Alltagstest schließen")} onClick={() => enterScenario(null)} data-testid="everyday-close">
          ×
        </button>
      </div>
      <div className="seg ev-tabs">
        {SCENARIOS.filter((s) => s !== "dog" || withDog).map((s) => (
          <button key={s} className={s === scenario ? "active" : ""} onClick={() => s !== scenario && enterScenario(s)} data-testid={`everyday-tab-${s}`}>
            {LABEL[s]()}
          </button>
        ))}
      </div>
      <div className="ev-hint">{HINT[scenario]()}</div>
      {!current || busy ? (
        <div className="ev-hint">{tr("Prüfe …")}</div>
      ) : (
        <>
          <div className={`ev-summary ev-${summary!.state}`} data-testid="everyday-summary" data-state={summary!.state}>
            {summary!.state === "ok" ? tr("Alles passt.") : tr("{0} in Ordnung, {1} knapp, {2} geht nicht.", summary!.ok, summary!.warn, summary!.fail)}
          </div>
          <ul className="gen-checks ev-checks">
            {current.checks.map((c) => (
              <li key={c.id} className={`gen-check-${c.state}`} data-testid={`everyday-check-${c.id}`} data-state={c.state}>
                <span className="gen-icon">{ICON[c.state]}</span>
                <span>
                  {c.title}
                  <br />
                  <small>{c.detail}</small>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <details className="ev-settings">
        <summary>{tr("Reisende")}</summary>
        <div className="ev-grid">
          <label>
            {tr("Name")}
            <input value={settings.ownerName} onChange={(e) => setSettings({ ownerName: e.target.value })} onKeyDown={(e) => e.stopPropagation()} data-testid="everyday-owner" />
          </label>
          <span className="ev-note">{tr("{0} cm (Generator)", fmtNum(req?.sleeperHeightCm ?? 0))}</span>
          {req?.persons === 2 && (
            <>
              <label>
                {tr("Begleitung")}
                <input value={settings.companionName} onChange={(e) => setSettings({ companionName: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
              </label>
              <label>
                {tr("Größe cm")}
                <input type="number" min={120} max={210} value={settings.companionHeightCm} onChange={(e) => setSettings({ companionHeightCm: Number(e.target.value) })} onKeyDown={(e) => e.stopPropagation()} data-testid="everyday-companion-height" />
              </label>
            </>
          )}
          <label className="gen-check">
            <input
              type="checkbox"
              checked={withDog}
              onChange={(e) => {
                setDogTravels(e.target.checked);
                if (!e.target.checked && scenario === "dog") enterScenario("day");
              }}
              data-testid="everyday-dog"
            />
            {tr("Hund berücksichtigen")}
          </label>
          {req?.dog.enabled && (
            <>
              <span className="ev-note">{tr("{0}: {1} cm Liegelänge (Generator)", req.dog.name, fmtNum(req.dog.lengthCm))}</span>
              <label>
                {tr("Schulterhöhe cm")}
                <input type="number" min={20} max={90} value={settings.dogShoulderCm} onChange={(e) => setSettings({ dogShoulderCm: Number(e.target.value) })} onKeyDown={(e) => e.stopPropagation()} />
              </label>
            </>
          )}
        </div>
        <div className="ev-note">{tr("Körpergröße und Personenzahl sowie Name und Größe des Hundes stellst du im Generator ein.")}</div>
      </details>
    </div>
  );
}
