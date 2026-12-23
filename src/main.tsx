import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
import { captureSelfHtml } from "./io/selfHtml";
import { useStore } from "./state/store";
import { buildExampleProject } from "./examples/example";
import { buildPresetProject, type PresetId } from "./examples/presets";
import { actions } from "./ui/actions";

captureSelfHtml();

// Für automatisierte Oberflächentests und Bildschirmfotos (nur Entwicklungsserver)
if (import.meta.env.DEV) (window as unknown as { __vfStore?: typeof useStore }).__vfStore = useStore;

// Example project and complete layouts (not offered in the library) for automated UI tests
(window as unknown as { __vanforgeLoadExample?: () => void }).__vanforgeLoadExample = () => useStore.getState().replaceProject(buildExampleProject(), null);
(window as unknown as { __vanforgeLoadLayout?: (id: PresetId) => Promise<void> }).__vanforgeLoadLayout = (id) => actions.loadLayout(id, () => buildPresetProject(id, "day"));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
