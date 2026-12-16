import { tr } from "../core/i18n";
/**
 * Rückfrage „Fortfahren?“. In der Desktop-App und einem normalen Browser-Tab das native Dialogfenster;
 * eingebettet (z. B. als Claude-Artifact in einem gesperrten iframe, wo window.confirm nicht geht)
 * ein eigener kleiner Dialog im Fenster.
 */
export function askConfirm(message: string): Promise<boolean> {
  if (!isEmbedded()) return Promise.resolve(window.confirm(message));
  return new Promise((resolve) => {
    const back = document.createElement("div");
    back.className = "modal-back confirm-back";
    back.setAttribute("data-testid", "confirm-dialog");
    const box = document.createElement("div");
    box.className = "modal confirm-box";
    const p = document.createElement("p");
    p.textContent = message;
    const row = document.createElement("div");
    row.className = "modal-foot";
    const no = document.createElement("button");
    no.textContent = tr("Abbrechen");
    const yes = document.createElement("button");
    yes.textContent = tr("Fortfahren");
    yes.className = "primary";
    yes.setAttribute("data-testid", "confirm-ok");
    const done = (v: boolean) => {
      back.remove();
      window.removeEventListener("keydown", onKey, true);
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); done(false); }
      else if (e.key === "Enter") { e.stopPropagation(); done(true); }
    };
    no.onclick = () => done(false);
    yes.onclick = () => done(true);
    row.append(no, yes);
    box.append(p, row);
    back.append(box);
    document.body.append(back);
    window.addEventListener("keydown", onKey, true);
    yes.focus();
  });
}

/** Läuft die Seite eingebettet in einem fremden Rahmen (iframe)? */
export function isEmbedded(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}
