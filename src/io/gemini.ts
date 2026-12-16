import { tr } from "../core/i18n";
/**
 * Gemini-API (Google AI Studio) direkt aus der App: Der API-Schlüssel des Nutzers bleibt lokal (localStorage)
 * und wird nur an generativelanguage.googleapis.com geschickt.
 */
const BASE = "https://generativelanguage.googleapis.com/v1beta";
export const DEFAULT_MODEL = "gemini-flash-latest";
export const FALLBACK_MODELS = ["gemini-flash-latest", "gemini-flash-lite-latest", "gemini-pro-latest"];
export const KEY_URL = "https://aistudio.google.com/apikey";

export interface ChatTurn {
  role: "user" | "model";
  text: string;
}

export class GeminiError extends Error {
  constructor(
    message: string,
    readonly kind: "key" | "quota" | "network" | "model" | "blocked" | "other",
  ) {
    super(message);
  }
}

async function errorFrom(res: Response): Promise<GeminiError> {
  let msg = `${res.status} ${res.statusText}`;
  try {
    const j = (await res.json()) as { error?: { message?: string; status?: string } };
    if (j.error?.message) msg = j.error.message;
  } catch {
    /* kein JSON */
  }
  if (res.status === 400 && /api key/i.test(msg)) return new GeminiError(tr("Der API-Schlüssel ist ungültig. Bitte prüfen oder neu erstellen."), "key");
  if (res.status === 401 || res.status === 403) return new GeminiError(tr("Zugriff verweigert ({0}). Ist der Schlüssel richtig und die Gemini-API für das Projekt freigeschaltet?", msg), "key");
  if (res.status === 404) return new GeminiError(tr("Modell nicht gefunden: {0}. Bitte ein anderes Modell wählen.", msg), "model");
  if (res.status === 429) return new GeminiError(tr("Kontingent erschöpft oder zu viele Anfragen – kurz warten und erneut senden (kostenloses Kontingent ist pro Minute/Tag begrenzt)."), "quota");
  return new GeminiError(tr("Gemini-Fehler: {0}", msg), "other");
}

function networkError(e: unknown): GeminiError {
  if ((e as Error).name === "AbortError") return new GeminiError(tr("Abgebrochen."), "other");
  return new GeminiError(
    tr("Keine Verbindung zu Gemini. Entweder fehlt das Internet oder diese Umgebung blockiert externe Verbindungen (z. B. die Online-Version auf claude.ai). Die heruntergeladene Browser-Datei VanForge3D.html funktioniert."),
    "network",
  );
}

/** Verfügbare Modelle mit generateContent, neueste zuerst. */
export async function listModels(apiKey: string): Promise<string[]> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/models?pageSize=200`, { headers: { "x-goog-api-key": apiKey } });
  } catch (e) {
    throw networkError(e);
  }
  if (!res.ok) throw await errorFrom(res);
  const j = (await res.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
  const names = (j.models ?? [])
    .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m) => m.name.replace(/^models\//, ""))
    .filter((n) => /^gemini-/.test(n) && !/(embedding|image|tts|audio|live|vision|robotics|computer-use)/.test(n));
  const aliases = names.filter((n) => n.endsWith("-latest"));
  const rest = names.filter((n) => !n.endsWith("-latest")).sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
  return [...new Set([...aliases, ...rest])];
}

/**
 * Antwort als Stream (Server-Sent Events). onText bekommt jeweils den bisher empfangenen Gesamttext.
 * Liefert den vollständigen Text.
 */
export async function streamChat(opts: {
  apiKey: string;
  model: string;
  system: string;
  history: ChatTurn[];
  onText: (full: string) => void;
  signal?: AbortSignal;
}): Promise<string> {
  const body = {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents: opts.history.map((t) => ({ role: t.role, parts: [{ text: t.text }] })),
  };
  let res: Response;
  try {
    res = await fetch(`${BASE}/models/${encodeURIComponent(opts.model)}:streamGenerateContent?alt=sse`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": opts.apiKey },
      body: JSON.stringify(body),
      signal: opts.signal,
    });
  } catch (e) {
    throw networkError(e);
  }
  if (!res.ok || !res.body) throw await errorFrom(res);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let full = "";
  let blocked: string | null = null;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        try {
          const j = JSON.parse(data) as {
            candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
            promptFeedback?: { blockReason?: string };
          };
          if (j.promptFeedback?.blockReason) blocked = j.promptFeedback.blockReason;
          const c = j.candidates?.[0];
          const t = (c?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("");
          if (t) {
            full += t;
            opts.onText(full);
          }
          if (c?.finishReason === "SAFETY") blocked = "SAFETY";
        } catch {
          /* unvollständige Zeile – ignorieren */
        }
      }
    }
  } catch (e) {
    if (full) return full;
    throw networkError(e);
  }
  if (!full && blocked) throw new GeminiError(tr("Gemini hat die Antwort blockiert ({0}).", blocked), "blocked");
  return full;
}
