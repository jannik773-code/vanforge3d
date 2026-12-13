/**
 * Quelltext der laufenden Seite für die „Ansichtsdatei“ (eine HTML-Datei mit App + eingebettetem Ausbau).
 * Wird beim Start erfasst, bevor React etwas in die Seite schreibt. Nur die Browser-Version (eine Datei mit
 * eingebettetem Skript) ist eigenständig – die Desktop-App lädt ihre Skripte aus Einzeldateien.
 */
let captured: string | null = null;

const SHARED_ID = ["vf", "shared"].join("-");
// Schließendes Skript-Tag zur Laufzeit zusammensetzen, damit es nie wörtlich im eingebetteten Skript steht
const SCRIPT = ["scr", "ipt"].join("");

export function captureSelfHtml(): void {
  try {
    const inline = [...document.querySelectorAll("script")].some((s) => !s.src && (s.textContent?.length ?? 0) > 100_000);
    if (!inline) return;
    const clone = document.documentElement.cloneNode(true) as HTMLElement;
    clone.querySelector(`#${SHARED_ID}`)?.remove();
    clone.querySelector("#root")?.replaceChildren();
    captured = "<!DOCTYPE html>\n" + clone.outerHTML;
  } catch {
    captured = null;
  }
}

export function canMakeViewerFile(): boolean {
  return captured !== null;
}

/** Ansichtsdatei: dieselbe App, die beim Öffnen den eingebetteten Ausbau lädt. */
export function viewerHtml(code: string, title: string): string | null {
  if (!captured) return null;
  const safeTitle = title.replace(/[<>&"]/g, "");
  const inject = `<${SCRIPT} id="${SHARED_ID}">window.__VF_SHARED__=${JSON.stringify(code)};</${SCRIPT}>`;
  const i = captured.search(/<head[^>]*>/i);
  if (i < 0) return null;
  const end = captured.indexOf(">", i) + 1;
  let html = captured.slice(0, end) + inject + captured.slice(end);
  const t0 = html.indexOf("<title>");
  const t1 = html.indexOf("</title>");
  if (t0 >= 0 && t1 > t0) html = html.slice(0, t0) + `<title>${safeTitle} – VanForge 3D (Ansicht)` + html.slice(t1);
  return html;
}

export function sharedCodeFromWindow(): string | null {
  const v = (window as unknown as { __VF_SHARED__?: unknown }).__VF_SHARED__;
  return typeof v === "string" && v.length > 20 ? v : null;
}
