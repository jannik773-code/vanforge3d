import { vehicleName } from "./vehicle/resolve";
import { useEffect } from "react";
import { ModeAnimDialog } from "./ui/ModeAnimDialog";
import { CutEditor } from "./ui/CutEditor";
import { Toolbar } from "./ui/Toolbar";
import { LeftPanel, handleLibraryDrop } from "./ui/LeftPanel";
import { RightPanel } from "./ui/RightPanel";
import { AboutDialog, BomDialog, CabinetWizard, NewPartDialog } from "./ui/Dialogs";
import { LegalDialog } from "./ui/legal/LegalDialog";
import { legalTabFromHash } from "./core/legal";
import { DrawerEditor } from "./ui/DrawerEditor";
import { Viewport } from "./viewport/Viewport";
import { useStore } from "./state/store";
import { useAnalysis, useVehicle } from "./state/derived";
import { actions } from "./ui/actions";
import { MEASURE_TEXT } from "./ui/measureText";
import { readAutosave, writeAutosave, isTauri } from "./io/files";
import { useCollisionHighlight } from "./viewport/NodesView";
import { ArmaflexPill, PlanningDialog, WeightPill } from "./ui/Planning";
import { GeneratorDialog } from "./ui/GeneratorDialog";
import { Workbench } from "./ui/Workbench";
import { decodeShare, fragmentToCode } from "./core/share";
import { sharedCodeFromWindow } from "./io/selfHtml";
import { GeminiChat } from "./ui/GeminiChat";
import { StoragePanel } from "./ui/StoragePanel";
import { enterScenario } from "./ui/EverydayPanel";
import { useEveryday } from "./state/everyday";
import { numberLocale, tr } from "./core/i18n";
import { useDevice } from "./state/device";
import { MobileMenu, MobileNav, MobileToolbar, Sheet, useTouchHint } from "./ui/MobileShell";

function StatusBar() {
  const { issues, enabled: collisionOn } = useAnalysis();
  const { measurements } = useVehicle();
  const filePath = useStore((s) => s.filePath);
  const dirty = useStore((s) => s.dirty);
  const vehicle = useStore((s) => s.project.vehicle);
  const setHighlight = useCollisionHighlight((s) => s.set);
  const errs = issues.filter((i) => i.severity === "error");
  const warns = issues.filter((i) => i.severity === "warning");
  const unconfirmed = [...measurements.values()].filter((m) => m.usedInGeometry && (m.status === "GESCHAETZT" || m.status === "UNBEKANNT")).length;
  const measure = useStore((s) => s.ui.measureMode);
  useEffect(() => {
    setHighlight([...new Set(errs.flatMap((i) => (i.otherNodeId ? [i.nodeId, i.otherNodeId] : [i.nodeId])))]);
  }, [issues]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="statusbar" data-testid="statusbar">
      <span>
        {tr("{0} · {1} {2}", vehicleName(vehicle), filePath ?? tr("nicht gespeichert"), dirty ? " •" : "")}
      </span>
      {collisionOn ? (
        <>
          <span className={errs.length ? "st-err" : "st-ok"} data-testid="status-errors">
            {tr("{0} Konflikte", errs.length)}
          </span>
          <span className={warns.length ? "st-warn" : ""}>{tr("{0} Warnungen", warns.length)}</span>
        </>
      ) : (
        <span className="st-info" data-testid="status-errors" title={tr("Kollisionsprüfung ist ausgeschaltet – mit K oder dem Toolbar-Schalter wieder einschalten")}>
          {tr("Kollisionsprüfung aus (K)")}
        </span>
      )}
      <span className="st-warn" title={tr("Für die Fahrzeuggeometrie verwendete Maße mit Status GESCHÄTZT/UNBEKANNT")}>
        {tr("{0} unbestätigte Fahrzeugmaße", unconfirmed)}
      </span>
      <WeightPill />
      <ArmaflexPill />
      {measure && <span className="st-info">{MEASURE_TEXT.status}</span>}
      <span className="grow" />
      <span>{tr("{0} · offline", isTauri() ? tr("Desktop") : tr("Browser"))}</span>
      <LegalLinks />
    </div>
  );
}

/** Always-visible links to the legal notice and privacy policy (required to be reachable from every page). */
function LegalLinks() {
  const setUi = useStore((s) => s.setUi);
  const open = (legalTab: "impressum" | "datenschutz") => () => setUi({ dialog: "legal", legalTab });
  return (
    <span className="legal-links">
      <button className="linkish" onClick={open("impressum")} data-testid="status-impressum">{tr("Impressum")}</button>
      <button className="linkish" onClick={open("datenschutz")} data-testid="status-datenschutz">{tr("Datenschutz")}</button>
    </span>
  );
}

function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} onClick={() => dismiss(t.id)} role="status">
          {t.text}
        </div>
      ))}
    </div>
  );
}

function useKeyboard() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      const st = useStore.getState();
      const k = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (k === "z" && !e.shiftKey) st.undo();
        else if (k === "y" || (k === "z" && e.shiftKey)) st.redo();
        else if (k === "s") void actions.save(e.shiftKey);
        else if (k === "o") void actions.open();
        else if (k === "n") actions.newProject();
        else if (k === "d") actions.duplicateSelection();
        else if (k === "g") actions.groupSelection();
        else return;
        e.preventDefault();
        return;
      }
      const arrows: Record<string, [number, number, number]> = { arrowleft: [-1, 0, 0], arrowright: [1, 0, 0], arrowup: [0, 1, 0], arrowdown: [0, -1, 0], pageup: [0, 0, 1], pagedown: [0, 0, -1] };
      if (arrows[k] && st.selection.length > 0) {
        const step = (st.project.settings.snapEnabled ? st.project.settings.gridMm : 10) * (e.shiftKey ? 10 : 1);
        const [dx, dy, dz] = arrows[k]!;
        actions.nudgeSelection(dx * step, dy * step, dz * step);
        e.preventDefault();
        return;
      }
      if (k === "delete" || k === "backspace") {
        if (!st.ui.sketchTool) actions.deleteSelection();
      }
      else if (k === "x" && st.selection.length > 0) actions.rotateSelection(e.shiftKey ? -90 : 90);
      else if (k === "n") st.setUi({ dialog: "newPart" });
      else if (k === "escape") {
        if (st.ui.dialog) st.setUi({ dialog: null });
        else if (useEveryday.getState().scenario) enterScenario(null);
        else if (st.ui.fastenerTool) st.setUi({ fastenerTool: null });
        else if (st.ui.sketchTool) st.setUi({ sketchTool: null });
        else if (st.ui.measureMode) {
          // First Esc drops the pending point, the second one leaves the tool
          if (st.ui.measureStart) st.setUi({ measureStart: null });
          else actions.setMeasureMode(false);
        }
        else st.select([]);
      } else if (k === "g") st.setUi({ focusNonce: st.ui.focusNonce + 1 });
      else if (k === "v") st.setUi({ transformMode: "translate" });
      else if (k === "t") st.setUi({ transformMode: "rotate" });
      else if (k === "b") st.setUi({ sketchTool: st.ui.sketchTool ? null : "line", fastenerTool: null, measureMode: false, measureStart: null });
      else if (k === "m") actions.setMeasureMode(!st.ui.measureMode);
      else if (k === "k") {
        const on = !st.ui.collisionEnabled;
        st.setUi({ collisionEnabled: on });
        st.toast("info", on ? tr("Kollisionsprüfung eingeschaltet.") : tr("Kollisionsprüfung ausgeschaltet – Konflikte werden nicht mehr gemeldet (K schaltet wieder ein)."));
      }
      else if (k === "j") st.setUi({ chatOpen: !st.ui.chatOpen });
      else if (k === "h") st.setUi({ storageOpen: !st.ui.storageOpen, storageFocus: null });
      else if (k === "l") st.setUi({ scenery: !st.ui.scenery });
      else if (k === "u") st.setLivingMode((st.project.mode ?? "day") === "day" ? "night" : "day");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function useAutosave() {
  // A preview (AI advisor, generator concept) is not saved until it is accepted
  const project = useStore((s) => s.preview?.base ?? s.project);
  useEffect(() => {
    // Every project state is saved (freshly loaded presets too), so reloading the page loses nothing
    const t = setTimeout(() => {
      writeAutosave(project).catch((e) => useStore.getState().toast("error", tr("Automatische Sicherung fehlgeschlagen: {0}", (e as Error).message)));
    }, 800);
    return () => clearTimeout(t);
  }, [project]);
  useEffect(() => {
    const flush = () => void writeAutosave(useStore.getState().preview?.base ?? useStore.getState().project).catch(() => {});
    const onBefore = (e: BeforeUnloadEvent) => {
      flush();
      if (useStore.getState().dirty) e.preventDefault();
    };
    const onHide = () => document.visibilityState === "hidden" && flush();
    window.addEventListener("beforeunload", onBefore);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("beforeunload", onBefore);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, []);
}

/** Restore the last state automatically on start (e.g. after reloading the online version). */
function RestoreOnStart() {
  useRestoreOnStart();
  return null;
}

function useRestoreOnStart() {
  useEffect(() => {
    const auto = readAutosave();
    // An empty van can still hold kept generator concepts
    if (!auto || (auto.project.nodes.length === 0 && !auto.project.versions?.length)) return;
    const st = useStore.getState();
    if (st.project.nodes.length > 0) return;
    st.replaceProject(auto.project, null);
    useStore.setState({ dirty: true });
    st.toast("info", tr("Letzter Stand wiederhergestellt ({0}, {1}).", tr(auto.project.meta.name), new Date(auto.savedAt).toLocaleString(numberLocale())));
  }, []);
}

/** `#impressum`, `#datenschutz`, `#nutzung`, `#lizenzen` open the legal dialog (direct links from the website). */
function useLegalHash() {
  useEffect(() => {
    const open = () => {
      const tab = legalTabFromHash(location.hash);
      if (tab) useStore.getState().setUi({ dialog: "legal", legalTab: tab });
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
}

/** Shared build from a link (#vf-…) or a viewer file: load on start and when the fragment changes. */
function useSharedLink() {
  useEffect(() => {
    const load = async (code: string | null) => {
      if (!code) return;
      try {
        const p = await decodeShare(code);
        const st = useStore.getState();
        st.replaceProject(p, null);
        st.setUi({ sharedView: true, leftTab: "tree" });
        st.toast("success", tr("Geteilter Ausbau geöffnet: {0}", tr(p.meta.name)));
      } catch (e) {
        useStore.getState().toast("error", tr("Geteilter Link ist beschädigt: {0}", (e as Error).message));
      }
    };
    void load(sharedCodeFromWindow() ?? fragmentToCode(location.hash));
    const onHash = () => void load(fragmentToCode(location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
}

const sharedOnStart = typeof window !== "undefined" && (!!sharedCodeFromWindow() || !!fragmentToCode(window.location.hash));

function SharedBanner() {
  const shared = useStore((s) => s.ui.sharedView);
  const name = useStore((s) => s.project.meta.name);
  const setUi = useStore((s) => s.setUi);
  if (!shared) return null;
  return (
    <div className="banner shared-banner" data-testid="shared-banner">
      {tr("Geteilter Ausbau „{0}“ – du kannst alles ansehen und ausprobieren. Speichern legt eine eigene Kopie an.", name)}
      <button onClick={() => setUi({ dialog: "planning", planningTab: "weight" })}>{tr("Planung ansehen")}</button>
      <button onClick={() => setUi({ sharedView: false })}>{tr("Ausblenden")}</button>
    </div>
  );
}

/** Dialogs shared by both layouts. */
function Dialogs() {
  const dialog = useStore((s) => s.ui.dialog);
  return (
    <>
      {dialog === "cabinet" && <CabinetWizard />}
      {dialog === "bom" && <BomDialog />}
      {dialog === "about" && <AboutDialog />}
      {dialog === "legal" && <LegalDialog />}
      {dialog === "newPart" && <NewPartDialog />}
      {dialog === "drawer" && <DrawerEditor />}
      {dialog === "planning" && <PlanningDialog />}
      {dialog === "modeAnim" && <ModeAnimDialog />}
      {dialog === "cut" && <CutEditor />}
      {dialog === "generator" && <GeneratorDialog />}
      {dialog === "workbench" && <Workbench />}
    </>
  );
}

/** Phone layout: full-screen 3D view, panels as bottom sheets, bottom navigation. */
function CompactApp() {
  const theme = useStore((s) => s.ui.theme);
  const chatOpen = useStore((s) => s.ui.chatOpen);
  const storageOpen = useStore((s) => s.ui.storageOpen);
  const setUi = useStore((s) => s.setUi);
  const sheet = useDevice((s) => s.sheet);
  const setSheet = useDevice((s) => s.setSheet);
  const close = () => setSheet(null);
  return (
    <div className={`app compact theme-${theme}`}>
      <MobileToolbar />
      <SharedBanner />
      {!sharedOnStart && <RestoreOnStart />}
      <div className="main">
        <div className="center">
          <Viewport />
        </div>
        {sheet === "library" && (
          <Sheet onClose={close} tall testId="sheet-library">
            <LeftPanel />
          </Sheet>
        )}
        {sheet === "properties" && (
          <Sheet onClose={close} testId="sheet-properties">
            <RightPanel />
          </Sheet>
        )}
        {sheet === "menu" && (
          <Sheet onClose={close} tall testId="sheet-menu">
            <MobileMenu />
          </Sheet>
        )}
        {sheet === null && (chatOpen || storageOpen) && (
          <Sheet onClose={() => setUi({ chatOpen: false, storageOpen: false, storageFocus: null })} tall>
            {chatOpen ? <GeminiChat /> : <StoragePanel />}
          </Sheet>
        )}
      </div>
      <MobileNav />
      <Toasts />
      <Dialogs />
    </div>
  );
}

export function App() {
  const compact = useDevice((s) => s.compact);
  useKeyboard();
  useAutosave();
  useSharedLink();
  useLegalHash();
  useTouchHint();
  return compact ? <CompactApp /> : <DesktopApp />;
}

function DesktopApp() {
  const theme = useStore((s) => s.ui.theme);
  const chatOpen = useStore((s) => s.ui.chatOpen);
  const storageOpen = useStore((s) => s.ui.storageOpen);
  return (
    <div className={`app theme-${theme}`}>
      <Toolbar />
      <SharedBanner />
      {!sharedOnStart && <RestoreOnStart />}
      <div className={`main ${chatOpen || storageOpen ? "with-chat" : ""}`}>
        <LeftPanel />
        <div className="center" onDragOver={(e) => e.preventDefault()} onDrop={handleLibraryDrop}>
          <Viewport />
        </div>
        <RightPanel />
        {chatOpen ? <GeminiChat /> : storageOpen && <StoragePanel />}
      </div>
      <StatusBar />
      <Toasts />
      <Dialogs />
    </div>
  );
}
