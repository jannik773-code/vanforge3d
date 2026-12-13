import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
import { captureSelfHtml } from "./io/selfHtml";
import { useStore } from "./state/store";
import { buildExampleProject } from "./examples/example";

captureSelfHtml();

// Für automatisierte Oberflächentests und Bildschirmfotos (nur Entwicklungsserver)
if (import.meta.env.DEV) (window as unknown as { __vfStore?: typeof useStore }).__vfStore = useStore;

// Beispielprojekt (nicht mehr in der Bibliothek) für automatisierte Oberflächentests
(window as unknown as { __vanforgeLoadExample?: () => void }).__vanforgeLoadExample = () => useStore.getState().replaceProject(buildExampleProject(), null);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
