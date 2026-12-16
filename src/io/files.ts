import { parseProjectFile, serializeProject } from "../core/serialization";
import type { Project } from "../core/model";
import { isEmbedded } from "../ui/confirm";
import { tr } from "../core/i18n";

/** Läuft die Oberfläche in der Tauri-Desktop-Shell? */
export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function tauriInvoke<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

const PROJECT_FILTER = { name: tr("VanForge-Projekt"), extensions: ["vanforge", "json"] };

/** Speichert ein Projekt. Ohne Pfad (oder "Speichern unter") wird ein Dialog geöffnet. Liefert den Pfad bzw. Dateinamen oder null bei Abbruch. */
export async function saveProjectFile(project: Project, path: string | null, saveAs: boolean): Promise<string | null> {
  const text = serializeProject(project);
  if (isTauri()) {
    let target = path;
    if (!target || saveAs) {
      const { save } = await import("@tauri-apps/plugin-dialog");
      target = await save({ title: tr("Projekt speichern"), filters: [PROJECT_FILTER], defaultPath: `${sanitize(project.meta.name)}.vanforge` });
      if (!target) return null;
      if (!/\.(vanforge|json)$/i.test(target)) target += ".vanforge";
    }
    await tauriInvoke("save_project", { path: target, contents: text });
    return target;
  }
  const name = `${sanitize(project.meta.name)}.vanforge`;
  // Chromium-Browser (Chrome, Edge, Opera GX): echter Speichern-Dialog, danach speichert Strg+S in dieselbe Datei
  const fs = fsApi();
  if (fs) {
    let handle = path && !saveAs && fileHandle?.name === path ? fileHandle : null;
    if (!handle) {
      try {
        handle = await fs.showSaveFilePicker({ suggestedName: name, types: [FS_TYPE] });
      } catch (e) {
        if ((e as Error).name === "AbortError") return null;
        handle = null; // Dialog nicht verfügbar -> Download
      }
    }
    if (handle) {
      const w = await handle.createWritable();
      await w.write(text);
      await w.close();
      fileHandle = handle;
      return handle.name;
    }
  }
  await downloadText(name, text, "application/json");
  return name;
}

export async function openProjectFile(): Promise<{ project: Project; path: string } | null> {
  if (isTauri()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const sel = await open({ title: tr("Projekt öffnen"), multiple: false, directory: false, filters: [PROJECT_FILTER] });
    if (!sel || Array.isArray(sel)) return null;
    const text = await tauriInvoke<string>("load_project", { path: sel });
    return { project: parseProjectFile(text), path: sel };
  }
  const fs = fsApi();
  if (fs) {
    try {
      const [handle] = await fs.showOpenFilePicker({ multiple: false, types: [FS_TYPE] });
      if (!handle) return null;
      const text = await (await handle.getFile()).text();
      const project = parseProjectFile(text);
      fileHandle = handle;
      return { project, path: handle.name };
    } catch (e) {
      if ((e as Error).name === "AbortError") return null;
      /* sonst klassische Dateiauswahl */
    }
  }
  const file = await pickFile(".vanforge,.json,application/json");
  if (!file) return null;
  const text = await file.text();
  return { project: parseProjectFile(text), path: file.name };
}

export async function exportFile(defaultName: string, content: string | Blob, filterName: string, ext: string): Promise<string | null> {
  if (isTauri()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const target = await save({ title: tr("Exportieren"), defaultPath: defaultName, filters: [{ name: filterName, extensions: [ext] }] });
    if (!target) return null;
    if (typeof content === "string") {
      await tauriInvoke("write_text_file", { path: target, contents: content });
    } else {
      const bytes = Array.from(new Uint8Array(await content.arrayBuffer()));
      await tauriInvoke("write_binary_file", { path: target, contents: bytes });
    }
    return target;
  }
  if (typeof content === "string") await downloadText(defaultName, content, "text/plain");
  else await downloadBlob(defaultName, content);
  return defaultName;
}

/* ---- File System Access API (Chromium) ---- */
interface FsWritable { write(data: string): Promise<void>; close(): Promise<void> }
interface FsHandle { name: string; createWritable(): Promise<FsWritable>; getFile(): Promise<File> }
interface FsApi {
  showSaveFilePicker(o: unknown): Promise<FsHandle>;
  showOpenFilePicker(o: unknown): Promise<FsHandle[]>;
}
const FS_TYPE = { description: tr("VanForge-Projekt"), accept: { "application/json": [".vanforge", ".json"] } };
let fileHandle: FsHandle | null = null;

/** Datei-Dialoge des Browsers, falls vorhanden (nicht in eingebetteten Rahmen, dort sind sie gesperrt). */
function fsApi(): FsApi | null {
  const w = window as unknown as Partial<FsApi>;
  if (isEmbedded() || typeof w.showSaveFilePicker !== "function" || typeof w.showOpenFilePicker !== "function") return null;
  return w as FsApi;
}

const AUTOSAVE_KEY = "vanforge3d.autosave.v1";

/** Automatische Sicherung: lokal im WebView-Speicher und (Desktop) als rotierende Datei im App-Datenordner. */
export async function writeAutosave(project: Project): Promise<void> {
  const text = serializeProject(project);
  try {
    localStorage.setItem(AUTOSAVE_KEY, text);
  } catch {
    /* Speicher voll – Desktop-Sicherung folgt */
  }
  if (isTauri()) await tauriInvoke("write_autosave", { contents: text });
}

export function readAutosave(): { project: Project; savedAt: string } | null {
  try {
    const text = localStorage.getItem(AUTOSAVE_KEY);
    if (!text) return null;
    const project = parseProjectFile(text);
    return { project, savedAt: project.meta.modifiedAt };
  } catch {
    return null;
  }
}

export function clearAutosave(): void {
  try {
    localStorage.removeItem(AUTOSAVE_KEY);
  } catch {
    /* ignorieren */
  }
}

function sanitize(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, "_").trim() || tr("Projekt");
}

function downloadText(name: string, text: string, mime: string): Promise<void> {
  return downloadBlob(name, new Blob([text], { type: `${mime};charset=utf-8` }));
}

async function downloadBlob(name: string, blob: Blob): Promise<void> {
  // Als Claude-Artifact sind normale Downloads gesperrt – dort über die Download-Funktion der Seite.
  const claude = (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude;
  if (isEmbedded() && typeof claude?.use === "function") {
    const dl = (await claude.use("downloads").catch(() => null)) as { save: (a: { filename: string; data: Blob }) => Promise<unknown> } | null;
    if (dl) {
      await dl.save({ filename: name, data: blob });
      return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.style.display = "none";
    let done = false;
    input.addEventListener("change", () => {
      done = true;
      resolve(input.files?.[0] ?? null);
      input.remove();
    });
    // "cancel" kann in manchen WebViews vor "change" eintreffen – kurz abwarten.
    input.addEventListener("cancel", () => {
      setTimeout(() => {
        if (done) return;
        resolve(null);
        input.remove();
      }, 1500);
    });
    document.body.appendChild(input);
    input.click();
  });
}
