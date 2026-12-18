import { useState } from "react";
import { numberLocale, tr } from "../core/i18n";
import { defaultInventory, FREQUENCY_LABEL, type Placement } from "../core/inventory";
import type { InventoryItem, ItemFrequency } from "../core/model";
import { ACCESS_LABEL, type Box3mm, type HintKind } from "../core/storage";
import { useStorage } from "../state/storage";
import { useStore } from "../state/store";

const fmt = (v: number, d = 0) => v.toLocaleString(numberLocale(), { maximumFractionDigits: d, minimumFractionDigits: d });

const HINT_ICON: Record<HintKind, string> = { wasted: "■", closed: "▲", deep: "▲", night: "☾", blocked: "✗" };

function Stat({ label, value, cls, hint }: { label: string; value: string; cls?: string; hint?: string }) {
  return (
    <div className={`st-stat ${cls ?? ""}`} title={hint}>
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}

function useFocus() {
  const focus = useStore((s) => s.ui.storageFocus);
  const setUi = useStore((s) => s.setUi);
  const same = (b: Box3mm) => !!focus && focus.min.x === b.min.x && focus.min.y === b.min.y && focus.min.z === b.min.z && focus.max.z === b.max.z;
  return { same, toggle: (b: Box3mm) => setUi({ storageFocus: same(b) ? null : { min: { ...b.min }, max: { ...b.max } } }) };
}

function AnalysisTab() {
  const { analysis } = useStorage();
  const heat = useStore((s) => s.ui.storageHeatmap);
  const mode = useStore((s) => s.project.mode ?? "day");
  const setUi = useStore((s) => s.setUi);
  const { same, toggle } = useFocus();
  if (!analysis) return <p className="st-empty">{tr("Fahrzeuggeometrie fehlt – Analyse nicht möglich.")}</p>;
  const t = analysis.totals;
  const scan = mode === "night" ? analysis.night : analysis.day;
  return (
    <div className="st-body" data-testid="storage-analysis">
      <div className="st-stats">
        <Stat label={tr("Stauraum")} value={`${fmt(t.storageL)} l`} hint={tr("Überdachter Leerraum in Schubladen, Schränken, Kisten und unter Bett/Bänken (Tagmodus)")} />
        <Stat label={tr("gut erreichbar")} value={`${fmt(t.goodL)} l`} cls="good" hint={tr("Höchstens 60 cm hinter einer Schublade, Klappe, offenen Seite oder einem Deckel")} />
        <Stat label={tr("optimierbar")} value={`${fmt(t.optimizableL)} l`} cls="opt" hint={tr("Zu tief hinter der Öffnung oder ganz ohne Zugang")} />
        <Stat label={tr("verschenkt")} value={`${fmt(t.wastedL)} l`} cls="waste" hint={tr("Ungenutzte Hohlräume ab 4 l, die nicht Gang, Sitz- oder Kopfraum sind")} />
        <Stat label={tr("nachts erreichbar")} value={`${fmt(t.nightReachableL)} l`} hint={tr("Teil des Stauraums, der bei gebautem Bett noch erreichbar ist")} />
      </div>
      <label className="gen-check">
        <input type="checkbox" checked={heat} onChange={(e) => setUi({ storageHeatmap: e.target.checked })} data-testid="storage-heatmap" />
        {tr("Heatmap im 3D-Modell ({0})", mode === "night" ? tr("Nachtmodus") : tr("Tagmodus"))}
      </label>
      {heat && (
        <div className="st-legend">
          <span>
            <i className="good" />
            {tr("gut genutzt")} {fmt(scan.goodL)} l
          </span>
          <span>
            <i className="opt" />
            {tr("optimierbar")} {fmt(scan.optimizableL)} l
          </span>
          <span>
            <i className="waste" />
            {tr("Platz verschenkt")} {fmt(scan.wastedL)} l
          </span>
        </div>
      )}

      <h4>{tr("Vorschläge")}</h4>
      {analysis.hints.length === 0 ? (
        <p className="st-empty">{tr("Keine ungenutzten Hohlräume und kein schwer erreichbarer Stauraum gefunden.")}</p>
      ) : (
        <ul className="st-list" data-testid="storage-hints">
          {analysis.hints.map((h) => (
            <li key={h.id} className={`st-hint ${h.kind} ${same(h) ? "focus" : ""}`} onClick={() => h.kind !== "blocked" && toggle(h)} title={tr("Im 3D-Modell markieren")}>
              <span className="st-ico">{HINT_ICON[h.kind]}</span>
              <span>
                <b>{h.title}</b>
                <small>{h.text}</small>
              </span>
            </li>
          ))}
        </ul>
      )}

      <h4>{tr("Fächer ({0})", analysis.compartments.length)}</h4>
      <ul className="st-list" data-testid="storage-compartments">
        {analysis.compartments.map((c) => (
          <li key={c.id} className={`st-comp ${same(c) ? "focus" : ""}`} onClick={() => toggle(c)} title={tr("Im 3D-Modell markieren")}>
            <span className="st-l">{fmt(c.litres)} l</span>
            <span>
              <b>{tr(c.owner)}</b>
              <small>
                {c.location} · {ACCESS_LABEL[c.access]}
                {c.deepL > 0 ? tr(" · {0} l tief", fmt(c.deepL)) : ""}
                {c.closedL > 0 ? tr(" · {0} l ohne Zugang", fmt(c.closedL)) : ""}
              </small>
            </span>
            <span className={`st-night ${c.nightL >= c.reachableL * 0.5 ? "ok" : "no"}`} title={tr("Nachts erreichbar: {0} l", fmt(c.nightL))}>
              ☾
            </span>
          </li>
        ))}
      </ul>
      <p className="st-note">{tr("Gemessen am 3D-Modell in 4-cm-Würfeln (Tag- und Nachtmodus). Schubladen und Auszüge zählen nur, wenn sie sich frei öffnen lassen.")}</p>
    </div>
  );
}

function ItemEditor({ item, onChange, onDelete }: { item: InventoryItem; onChange: (patch: Partial<InventoryItem>) => void; onDelete: () => void }) {
  const num = (label: string, key: "w" | "d" | "h" | "kg" | "count", scale: number, step = 1) => (
    <label className="st-num">
      <span>{label}</span>
      <input
        type="number"
        min={key === "count" ? 1 : 0}
        step={step}
        value={key === "count" ? (item.count ?? 1) : Math.round((item[key] / scale) * 10) / 10}
        onChange={(e) => Number.isFinite(e.target.valueAsNumber) && e.target.valueAsNumber > 0 && onChange({ [key]: key === "count" ? Math.round(e.target.valueAsNumber) : e.target.valueAsNumber * scale })}
        data-testid={`inv-${key}`}
      />
    </label>
  );
  return (
    <div className="st-edit">
      <input className="st-name" value={item.name} onChange={(e) => onChange({ name: e.target.value })} data-testid="inv-name" />
      <div className="st-nums">
        {num(tr("B cm"), "w", 10)}
        {num(tr("T cm"), "d", 10)}
        {num(tr("H cm"), "h", 10)}
        {num(tr("kg"), "kg", 1, 0.5)}
        {num(tr("Stück"), "count", 1)}
      </div>
      <div className="st-flags">
        <select value={item.frequency} onChange={(e) => onChange({ frequency: e.target.value as ItemFrequency })} data-testid="inv-frequency">
          {(["daily", "often", "rare"] as const).map((f) => (
            <option key={f} value={f}>
              {FREQUENCY_LABEL[f]}
            </option>
          ))}
        </select>
        <label title={tr("Muss erreichbar sein, wenn das Bett gebaut ist")}>
          <input type="checkbox" checked={!!item.night} onChange={(e) => onChange({ night: e.target.checked })} />
          {tr("nachts")}
        </label>
        <label title={tr("Darf nur stehend transportiert werden")}>
          <input type="checkbox" checked={!!item.upright} onChange={(e) => onChange({ upright: e.target.checked })} />
          {tr("stehend")}
        </label>
        <label title={tr("Weich (Kleidung, Bettzeug): passt sich dem Fach an")}>
          <input type="checkbox" checked={!!item.soft} onChange={(e) => onChange({ soft: e.target.checked })} />
          {tr("weich")}
        </label>
        <button className="st-del" onClick={onDelete} title={tr("Gegenstand entfernen")}>
          {tr("Entfernen")}
        </button>
      </div>
    </div>
  );
}

function placementText(ps: Placement[]): { cls: string; text: string; note?: string } {
  const un = ps.filter((p) => p.status === "unplaced");
  if (un.length === ps.length) return { cls: "no", text: tr("passt nicht"), ...(un[0]?.note ? { note: un[0].note } : {}) };
  const first = ps.find((p) => p.status !== "unplaced")!;
  const extra = ps.length > 1 ? tr(" (+{0} weitere)", ps.length - 1) : "";
  const note = un[0]?.note ? tr("{0} von {1} Stück: {2}", un.length, ps.length, un[0].note) : ps.find((p) => p.note)?.note;
  const text = (first.status === "builtin" ? first.where! : `${first.where}${first.access ? ` · ${ACCESS_LABEL[first.access]}` : ""}`) + extra;
  return { cls: un.length ? "part" : note ? "warn" : "ok", text, ...(note ? { note } : {}) };
}

function InventoryTab() {
  const { plan, items } = useStorage();
  const commit = useStore((s) => s.commit);
  const showItems = useStore((s) => s.ui.storageItems);
  const setUi = useStore((s) => s.setUi);
  const [editing, setEditing] = useState<string | null>(null);
  const { toggle } = useFocus();
  const save = (label: string, fn: (list: InventoryItem[]) => void) =>
    commit(label, (d) => {
      const list = structuredClone(d.planning?.inventory ?? items);
      fn(list);
      d.planning = { ...(d.planning ?? {}), inventory: list };
    });
  const byItem = new Map<string, Placement[]>();
  for (const p of plan?.placements ?? []) byItem.set(p.itemId, [...(byItem.get(p.itemId) ?? []), p]);
  return (
    <div className="st-body" data-testid="storage-inventory">
      {plan && (
        <div className="st-stats">
          <Stat label={tr("verstaut")} value={`${plan.placed}/${plan.pieces}`} cls={plan.unplaced ? "opt" : "good"} hint={tr("Stück, die in den erreichbaren Stauraum passen oder schon eingebaut sind")} />
          <Stat label={tr("Volumen")} value={`${fmt(plan.volumeL)} l`} />
          <Stat label={tr("Gewicht")} value={`${fmt(plan.kg, 1)} kg`} />
          <Stat label={tr("Restvolumen")} value={`${fmt(plan.freeL)} l`} hint={tr("Von {0} l erreichbarem Stauraum nach dem Packen übrig – oft in Resten, in die kein ganzer Gegenstand mehr passt", fmt(plan.storageL))} />
        </div>
      )}
      <label className="gen-check">
        <input type="checkbox" checked={showItems} onChange={(e) => setUi({ storageItems: e.target.checked })} data-testid="storage-items" />
        {tr("Gegenstände im 3D-Modell zeigen")}
      </label>
      <ul className="st-list st-items" data-testid="inventory-list">
        {items.map((it) => {
          const ps = byItem.get(it.id) ?? [];
          const st = it.enabled === false ? { cls: "off", text: tr("nicht dabei") } : ps.length ? placementText(ps) : { cls: "no", text: "" };
          const box = ps.find((p) => p.box)?.box;
          return (
            <li key={it.id} className={`st-item ${st.cls}`} data-testid={`inv-${it.id}`}>
              <div className="st-item-head">
                <input type="checkbox" checked={it.enabled !== false} title={tr("Kommt mit")} onChange={(e) => save(tr("Inventar ändern"), (l) => void (l.find((x) => x.id === it.id)!.enabled = e.target.checked))} />
                <span className="st-item-name" onClick={() => box && toggle(box)}>
                  <b>
                    {(it.count ?? 1) > 1 ? `${it.count} × ` : ""}
                    {tr(it.name)}
                  </b>
                  <small>
                    {tr("{0} × {1} × {2} cm", fmt(it.w / 10), fmt(it.d / 10), fmt(it.h / 10))} · {fmt(it.kg, 1)} kg · {FREQUENCY_LABEL[it.frequency]}
                    {it.night ? tr(" · nachts") : ""}
                  </small>
                  <small className="st-where" data-testid="inv-where">
                    {st.text}
                  </small>
                  {"note" in st && st.note && <small className="st-why">{st.note}</small>}
                </span>
                <button className="chat-icon" title={tr("Bearbeiten")} onClick={() => setEditing(editing === it.id ? null : it.id)} data-testid={`inv-edit-${it.id}`}>
                  ✎
                </button>
              </div>
              {editing === it.id && (
                <ItemEditor
                  item={it}
                  onChange={(patch) => save(tr("Inventar ändern"), (l) => Object.assign(l.find((x) => x.id === it.id)!, patch))}
                  onDelete={() => {
                    setEditing(null);
                    save(tr("Gegenstand entfernen"), (l) => l.splice(l.findIndex((x) => x.id === it.id), 1));
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
      <div className="st-actions">
        <button
          onClick={() => {
            const id = `item-${Date.now().toString(36)}`;
            save(tr("Gegenstand hinzufügen"), (l) => l.push({ id, name: tr("Neuer Gegenstand"), w: 300, d: 200, h: 200, kg: 2, frequency: "often" }));
            setEditing(id);
          }}
          data-testid="inv-add"
        >
          {tr("+ Gegenstand")}
        </button>
        <button onClick={() => save(tr("Inventar zurücksetzen"), (l) => l.splice(0, l.length, ...defaultInventory()))} title={tr("Standardliste für 2 Personen, Mika, Sommerreisen")}>
          {tr("Standardliste")}
        </button>
      </div>
      <p className="st-note">{tr("Vorschlag: täglich Gebrauchtes in Schubladen und offene Fächer nahe der Öffnung, Schweres nach unten, Seltenes in die Ecken. Kühlbox, Powerstation und Kanister zählen als eingebaut, wenn sie im Modell stehen.")}</p>
    </div>
  );
}

export function StoragePanel() {
  const tab = useStore((s) => s.ui.storageTab);
  const setUi = useStore((s) => s.setUi);
  return (
    <aside className="side chat-panel storage-panel" data-testid="storage-panel">
      <div className="chat-head">
        <span className="chat-title">{tr("Stauraum & Inventar")}</span>
        <span className="grow" />
        <button className="chat-icon" title={tr("Schließen")} onClick={() => setUi({ storageOpen: false, storageFocus: null })} data-testid="storage-close">
          ×
        </button>
      </div>
      <div className="seg st-tabs" role="group">
        <button className={tab === "analysis" ? "active" : ""} onClick={() => setUi({ storageTab: "analysis" })} data-testid="storage-tab-analysis">
          {tr("Analyse")}
        </button>
        <button className={tab === "inventory" ? "active" : ""} onClick={() => setUi({ storageTab: "inventory" })} data-testid="storage-tab-inventory">
          {tr("Inventar")}
        </button>
      </div>
      {tab === "analysis" ? <AnalysisTab /> : <InventoryTab />}
    </aside>
  );
}
