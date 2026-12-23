import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AI_SYSTEM_PROMPT, buildAiContext } from "../core/aiContext";
import { DEFAULT_MODEL, FALLBACK_MODELS, GeminiError, KEY_URL, listModels, streamChat, type ChatTurn } from "../io/gemini";
import { useAnalysis, useVehicle } from "../state/derived";
import { useStore } from "../state/store";
import { isEmbedded } from "./confirm";
import { ADVISOR_PROMPTS, advisorInstructions, planningReview, stripProposal } from "../core/advisor";
import { profileFrom } from "../core/everydayTest";
import { readRequirements, useEveryday } from "../state/everyday";
import { ProposalCard } from "./AdvisorPreview";
import { numberLocale, tr } from "../core/i18n";

const LS_KEY = "vanforge.gemini.key";
const LS_MODEL = "vanforge.gemini.model";
const LS_CTX = "vanforge.gemini.context";
const LS_CHAT = "vanforge.gemini.chat";
const LS_MODELS = "vanforge.gemini.models";
const LS_ADVISOR = "vanforge.gemini.advisor";

function lsGet(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function lsSet(k: string, v: string | null) {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* Speicher nicht verfügbar */
  }
}

interface Msg extends ChatTurn {
  error?: boolean;
}

function loadChat(): Msg[] {
  try {
    const v = JSON.parse(lsGet(LS_CHAT) ?? "[]") as Msg[];
    return Array.isArray(v) ? v.filter((m) => (m.role === "user" || m.role === "model") && typeof m.text === "string") : [];
  } catch {
    return [];
  }
}

/* ---------- Mini-Markdown (ohne innerHTML): **fett**, *kursiv*, `code`, Listen, Überschriften, Codeblöcke ---------- */

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    const k = `${key}-${i++}`;
    if (t.startsWith("**")) out.push(<b key={k}>{t.slice(2, -2)}</b>);
    else if (t.startsWith("`")) out.push(<code key={k}>{t.slice(1, -1)}</code>);
    else if (t.startsWith("[")) {
      const mm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t)!;
      out.push(
        <a key={k} href={mm[2]} target="_blank" rel="noreferrer noopener">
          {mm[1]}
        </a>,
      );
    } else out.push(<i key={k}>{t.slice(1, -1)}</i>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.replace(/\r/g, "").split("\n");
  let list: { ordered: boolean; items: string[] } | null = null;
  let para: string[] = [];
  let code: string[] | null = null;
  let n = 0;
  const flushPara = () => {
    if (para.length) {
      const k = `p${n++}`;
      blocks.push(
        <p key={k}>
          {para.map((l, i) => (
            <Fragment key={i}>
              {i > 0 && <br />}
              {inline(l, `${k}-${i}`)}
            </Fragment>
          ))}
        </p>,
      );
      para = [];
    }
  };
  const flushList = () => {
    if (list) {
      const k = `l${n++}`;
      const items = list.items.map((it, i) => <li key={i}>{inline(it, `${k}-${i}`)}</li>);
      blocks.push(list.ordered ? <ol key={k}>{items}</ol> : <ul key={k}>{items}</ul>);
      list = null;
    }
  };
  for (const raw of lines) {
    if (code) {
      if (raw.trim().startsWith("```")) {
        blocks.push(<pre key={`c${n++}`}>{code.join("\n")}</pre>);
        code = null;
      } else code.push(raw);
      continue;
    }
    const line = raw.trimEnd();
    if (line.trim().startsWith("```")) {
      flushPara();
      flushList();
      code = [];
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    const ul = /^\s*[-*•]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (h) {
      flushPara();
      flushList();
      const k = `h${n++}`;
      blocks.push(<h5 key={k}>{inline(h[2]!, k)}</h5>);
    } else if (ul || ol) {
      flushPara();
      const ordered = !!ol;
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { ordered, items: [] };
      }
      list.items.push((ul ?? ol)![1]!);
    } else if (!line.trim()) {
      flushPara();
      flushList();
    } else {
      flushList();
      para.push(line);
    }
  }
  if (code) blocks.push(<pre key={`c${n++}`}>{code.join("\n")}</pre>);
  flushPara();
  flushList();
  return <div className="md">{blocks}</div>;
}

const QUICK = [
  tr("Prüfe meinen Ausbau: Was fällt dir auf, was würdest du ändern?"),
  tr("Reicht meine Zuladung und passt die Achslast?"),
  tr("Reicht mein Strom-Setup für 3 Tage autark?"),
  tr("Was fehlt noch für die Wohnmobil-Zulassung?"),
];

export function GeminiChat() {
  const setUi = useStore((s) => s.setUi);
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);
  const { measurements, geometry } = useVehicle();
  const { issues } = useAnalysis();

  const [apiKey, setApiKey] = useState(() => lsGet(LS_KEY) ?? "");
  const [keyDraft, setKeyDraft] = useState(apiKey);
  const [showKey, setShowKey] = useState(false);
  const [model, setModel] = useState(() => lsGet(LS_MODEL) ?? DEFAULT_MODEL);
  const [models, setModels] = useState<string[]>(() => {
    try {
      const v = JSON.parse(lsGet(LS_MODELS) ?? "null") as string[] | null;
      return Array.isArray(v) && v.length ? v : FALLBACK_MODELS;
    } catch {
      return FALLBACK_MODELS;
    }
  });
  const [withContext, setWithContext] = useState(() => lsGet(LS_CTX) !== "0");
  // Advisor: the model may propose changes that VanForge previews (needs the build context)
  const [advisor, setAdvisor] = useState(() => lsGet(LS_ADVISOR) !== "0");
  const everydaySettings = useEveryday((s) => s.settings);
  const [settingsOpen, setSettingsOpen] = useState(() => !lsGet(LS_KEY));
  const [msgs, setMsgs] = useState<Msg[]>(loadChat);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [partial, setPartial] = useState("");
  const [modelsMsg, setModelsMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const context = useMemo(
    () => (withContext ? buildAiContext({ project, measurements, geometry, issues, selection }) : ""),
    [withContext, project, measurements, geometry, issues, selection],
  );

  useEffect(() => {
    lsSet(LS_CHAT, JSON.stringify(msgs.slice(-60)));
  }, [msgs]);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [msgs, partial]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const saveKey = async () => {
    const k = keyDraft.trim();
    setApiKey(k);
    lsSet(LS_KEY, k || null);
    if (!k) return;
    setModelsMsg(tr("Prüfe Schlüssel …"));
    try {
      const list = await listModels(k);
      if (list.length) {
        setModels(list);
        lsSet(LS_MODELS, JSON.stringify(list));
        if (!list.includes(model)) {
          const m = list.includes(DEFAULT_MODEL) ? DEFAULT_MODEL : list[0]!;
          setModel(m);
          lsSet(LS_MODEL, m);
        }
      }
      setModelsMsg(tr("Schlüssel funktioniert – {0} Modelle verfügbar.", list.length));
      setSettingsOpen(false);
      setTimeout(() => inputRef.current?.focus(), 0);
    } catch (e) {
      setModelsMsg((e as Error).message);
    }
  };

  const send = async (textArg?: string) => {
    const text = (textArg ?? input).trim();
    if (!text || busy) return;
    if (!apiKey) {
      setSettingsOpen(true);
      return;
    }
    const history: Msg[] = [...msgs.filter((m) => !m.error), { role: "user", text }];
    setMsgs((m) => [...m, { role: "user", text }]);
    setInput("");
    setBusy(true);
    setPartial("");
    const ac = new AbortController();
    abortRef.current = ac;
    const base = withContext ? tr("{0}\n\nAKTUELLER AUSBAU (live aus VanForge 3D, Stand jetzt):\n{1}", AI_SYSTEM_PROMPT, context) : AI_SYSTEM_PROMPT;
    const system = withContext && advisor ? `${base}\n\n${advisorInstructions(project)}` : base;
    let got = "";
    try {
      got = await streamChat({
        apiKey,
        model,
        system,
        history: history.slice(-30),
        signal: ac.signal,
        onText: (t) => {
          got = t;
          setPartial(t);
        },
      });
      setMsgs((m) => [...m, { role: "model", text: got || tr("(leere Antwort)") }]);
    } catch (e) {
      if (got) setMsgs((m) => [...m, { role: "model", text: `${got}\n\n*(abgebrochen)*` }]);
      else setMsgs((m) => [...m, { role: "model", text: (e as Error).message, error: true }]);
      if (e instanceof GeminiError && e.kind === "key") setSettingsOpen(true);
    } finally {
      setBusy(false);
      setPartial("");
      abortRef.current = null;
    }
  };

  /** Planning review by the engine alone: works without a key and offline (also in the claude.ai copy). */
  const review = () => {
    if (!geometry || busy) return;
    const text = planningReview(project, geometry, profileFrom(readRequirements(), everydaySettings));
    setMsgs((m) => [...m, { role: "user", text: tr("Überprüfe meinen gesamten Ausbau auf Planungsfehler.") }, { role: "model", text }]);
  };

  return (
    <aside className="side chat-panel" data-testid="chat-panel">
      <div className="chat-head">
        <span className="chat-title">{tr("✦ Gemini-Chat")}</span>
        <span className="grow" />
        <button className="chat-icon" title={tr("Einstellungen (API-Schlüssel, Modell)")} onClick={() => setSettingsOpen((v) => !v)} data-testid="chat-settings">
          ⚙
        </button>
        <button className="chat-icon" title={tr("Ausbau auf Planungsfehler prüfen – rechnet VanForge selbst, ohne KI und ohne Internet")} onClick={review} disabled={busy || !geometry} data-testid="chat-review">
          ✓
        </button>
        <button className="chat-icon" title={tr("Neuer Chat (Verlauf löschen)")} onClick={() => setMsgs([])} disabled={busy || !msgs.length} data-testid="chat-clear">
          ⟲
        </button>
        <button className="chat-icon" title={tr("Chat schließen (J)")} onClick={() => setUi({ chatOpen: false })}>
          ×
        </button>
      </div>

      {isEmbedded() && (
        <div className="chat-embedded" data-testid="chat-embedded-note">
          {tr("Hinweis: In der Online-Version auf claude.ai blockiert die Seite Verbindungen zu anderen Diensten – der Chat kann Gemini hier nicht erreichen. In der heruntergeladenen Datei VanForge3D.html (und in der Desktop-App) funktioniert er.")}
        </div>
      )}
      {settingsOpen && (
        <div className="chat-settings" data-testid="chat-settings-box">
          <label>
            {tr("Gemini-API-Schlüssel")}
            <div className="row">
              <input
                type={showKey ? "text" : "password"}
                value={keyDraft}
                placeholder="AIza…"
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setKeyDraft(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void saveKey()}
                data-testid="chat-key"
              />
              <button onClick={() => setShowKey((v) => !v)} title={tr("Schlüssel anzeigen/verbergen")}>
                {showKey ? "🙈" : "👁"}
              </button>
            </div>
          </label>
          <div className="row">
            <button className="primary" onClick={() => void saveKey()} data-testid="chat-key-save">
              {tr("Speichern & prüfen")}
            </button>
            {apiKey && (
              <button
                onClick={() => {
                  setApiKey("");
                  setKeyDraft("");
                  lsSet(LS_KEY, null);
                  setModelsMsg(tr("Schlüssel gelöscht."));
                }}
              >
                {tr("Löschen")}
              </button>
            )}
          </div>
          {modelsMsg && <div className="chat-note">{modelsMsg}</div>}
          <div className="chat-note">
            {tr("Kostenlosen Schlüssel erstellen:")} <a href={KEY_URL} target="_blank" rel="noreferrer noopener">{tr("Google AI Studio → „Create API key“")}</a>{tr(". Der Schlüssel bleibt nur auf diesem Gerät (Browser-Speicher) und wird ausschließlich an Google gesendet.")}{" "}
            {tr("Deine Nachrichten und (falls aktiviert) eine Projektzusammenfassung gehen direkt an Google; es gelten die Bedingungen von Google.")}{" "}
            <button className="linkish" onClick={() => setUi({ dialog: "legal", legalTab: "datenschutz" })} data-testid="chat-privacy">
              {tr("Mehr in der Datenschutzerklärung")}
            </button>
          </div>
          <label>
            {tr("Modell")}
            <select
              value={model}
              onChange={(e) => {
                setModel(e.target.value);
                lsSet(LS_MODEL, e.target.value);
              }}
              data-testid="chat-model"
            >
              {(models.includes(model) ? models : [model, ...models]).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={withContext}
              onChange={(e) => {
                setWithContext(e.target.checked);
                lsSet(LS_CTX, e.target.checked ? "1" : "0");
              }}
              data-testid="chat-context"
            />
            {tr("Aktuellen Ausbau mitschicken (Möbel, Maße, Gewicht, Strom, Zulassung)")}
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={advisor}
              disabled={!withContext}
              onChange={(e) => {
                setAdvisor(e.target.checked);
                lsSet(LS_ADVISOR, e.target.checked ? "1" : "0");
              }}
              data-testid="chat-advisor"
            />
            {tr("Ausbauberater: Gemini darf Änderungen vorschlagen (Vorschau, du entscheidest)")}
          </label>
          {withContext && (
            <details className="chat-ctx">
              <summary>{tr("Was Gemini über den Ausbau erfährt ({0} Zeichen)", context.length.toLocaleString(numberLocale()))}</summary>
              <pre data-testid="chat-context-text">{context}</pre>
            </details>
          )}
        </div>
      )}

      <div className="chat-list" ref={listRef} data-testid="chat-list">
        {!msgs.length && !busy && (
          <div className="chat-empty">
            <p>
              {tr("Frag Gemini zu deinem Ausbau. {0}", withContext ? tr("Der aktuelle Stand (Möbel, Maße, Gewicht, Strom) wird automatisch mitgeschickt – auch was gerade ausgewählt ist.") : tr("Ausbau-Kontext ist ausgeschaltet."))}
            </p>
            <button className="chat-quick" onClick={review} disabled={!geometry} data-testid="chat-quick-review">
              {tr("✓ Überprüfe meinen gesamten Ausbau auf Planungsfehler (ohne KI)")}
            </button>
            {(advisor && withContext ? [...ADVISOR_PROMPTS.map((q) => tr(q)), ...QUICK] : QUICK).map((q) => (
              <button key={q} className="chat-quick" onClick={() => void send(q)} disabled={!apiKey}>
                {q}
              </button>
            ))}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`chat-msg ${m.role} ${m.error ? "error" : ""}`} data-testid={`chat-msg-${m.role}`}>
            {m.role === "user" ? (
              <div className="md">{m.text}</div>
            ) : (
              <>
                <Markdown text={stripProposal(m.text)} />
                {!m.error && <ProposalCard text={m.text} />}
              </>
            )}
          </div>
        ))}
        {busy && (
          <div className="chat-msg model" data-testid="chat-msg-pending">
            {partial ? <Markdown text={stripProposal(partial)} /> : <span className="chat-typing">{tr("Gemini denkt nach …")}</span>}
          </div>
        )}
      </div>

      <div className="chat-input">
        <textarea
          ref={inputRef}
          value={input}
          rows={3}
          placeholder={apiKey ? tr("Nachricht an Gemini … (Enter sendet, Umschalt+Enter = neue Zeile)") : tr("Zuerst oben den API-Schlüssel eintragen")}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          data-testid="chat-input"
        />
        {busy ? (
          <button onClick={() => abortRef.current?.abort()} data-testid="chat-stop">
            {tr("Stopp")}
          </button>
        ) : (
          <button className="primary" onClick={() => void send()} disabled={!input.trim()} data-testid="chat-send">
            {tr("Senden")}
          </button>
        )}
      </div>
      <div className="chat-foot">
        {model}
        {withContext ? tr(" · mit Ausbau-Kontext") : ""}
      </div>
    </aside>
  );
}
