import { Fragment, useState } from "react";
import { defaultCabinetParams } from "../core/generators";
import { ARMAFLEX_THICKNESSES, PANEL_THICKNESS_PRESETS, ZONE_CATEGORIES } from "../core/materials";
import { MaterialGallery, MaterialSwatch } from "./MaterialPicker";
import type { BuildLayer, CabinetParams, Project, SceneNode, VerificationStatus } from "../core/model";
import { useStore } from "../state/store";
import { PRODUCTS, PRODUCT_KIND_LABEL } from "../core/products";
import { FASTENERS, FASTENER_KIND_LABEL, fastenerHint } from "../core/fasteners";
import { surfacePick } from "../viewport/FastenerPlacer";
import { PRESETS, presetCosts } from "../examples/presets";
import { useVehicle } from "../state/derived";
import { STATUS_LABEL } from "../vehicle/types";
import { dropRef } from "../viewport/Viewport";
import { actions } from "./actions";
import { askConfirm } from "./confirm";
import { polylineLength, rectInfo } from "../core/sketch";
import { NumberField, fmtNum } from "./NumberField";
import { ensureFloorSupport } from "../core/floorBuild";
import { DEFAULT_BATTENS } from "../vehicle/geometry";
import { findTemplate, useDrawerTemplates, type DrawerTemplate } from "../core/drawerTemplates";

export const CABINET_PRESETS: Record<string, { label: string; name: string; params: CabinetParams }> = {
  drawer1: { label: "Schrank mit Schublade", name: "Schubladenschrank", params: defaultCabinetParams() },
  kitchen: { label: "Küchenmodul (3 Schubladen)", name: "Küchenmodul", params: { ...defaultCabinetParams(), width: 800, depth: 450, height: 750, drawerCount: 3, extension: 380, drawerDepth: 400 } },
  bench: { label: "Sitzbank-Korpus", name: "Sitzbank", params: { ...defaultCabinetParams(), width: 900, depth: 450, height: 400, drawerCount: 0 } },
  bedbase: { label: "Bettunterbau mit Heckauszug", name: "Bettunterbau", params: { ...defaultCabinetParams(), width: 1150, depth: 1000, height: 300, drawerCount: 1, extension: 600, drawerDepth: 900 } },
  box: { label: "Staubox / Korpus", name: "Staubox", params: { ...defaultCabinetParams(), width: 500, depth: 400, height: 400, drawerCount: 0 } },
};

type LibItem = { key: string; label: string; hint: string; /** Zwischenüberschrift innerhalb der Kategorie */ sub?: string; run: (at?: { x: number; y: number; z: number }) => void };

function libraryItems(openWizard: (preset: string) => void): { id: string; title: string; items: LibItem[] }[] {
  return [
    {
      id: "panels",
      title: "Holzplatten",
      items: [
        ...PANEL_THICKNESS_PRESETS.map((t) => ({ key: `panel-${t}`, label: `Platte ${t} mm (liegend)`, hint: "600 × 400 mm, Birke Multiplex", run: (at?: { x: number; y: number; z: number }) => actions.addPanel(t, "horizontal", at) })),
        { key: "panel-v", label: "Platte 15 mm (stehend)", hint: "Seitenwand 400 × 500 mm", run: (at) => actions.addPanel(15, "vertical", at) },
      ],
    },
    {
      id: "cladding",
      title: "Verkleidung & Dämmung (Zuschnitt)",
      items: [
        { key: "clad-fields", sub: "Wandverkleidung", label: "Blechfelder verkleiden (beide Seiten)", hint: "je Prägefeld eine Platte mit runden Ecken – passt genau ins Feld", run: () => actions.addWallCladding("fields") },
        { key: "clad-full", sub: "Wandverkleidung", label: "Seitenwände ganz verkleiden", hint: "an den Säulen gestoßen, Ausklinkung über dem Radkasten, Schiebetür frei", run: () => actions.addWallCladding("full") },
        { key: "clad-panel", sub: "Wandverkleidung", label: "Verkleidungsplatte (an Wand)", hint: "500 × 400 mm, an die nächste Wand geklebt – frei zuschneidbar", run: (at) => actions.addCladdingPanel(at) },
        ...ARMAFLEX_THICKNESSES.map((t) => ({ key: `arma-${t}`, sub: "Armaflex aufkleben", label: `Armaflex ${t} mm Stück`, hint: "500 × 300 mm, selbstklebend aufs Blech (Wand, Dach oder Boden) – Maße frei", run: (at?: { x: number; y: number; z: number }) => actions.addArmaflex(t, 500, 300, at) })),
      ],
    },
    {
      id: "cabinets",
      title: "Möbel & Schubladen",
      items: Object.entries(CABINET_PRESETS).map(([k, v]) => ({ key: k, label: v.label, hint: `${v.params.width} × ${v.params.depth} × ${v.params.height} mm – Assistent`, run: () => openWizard(k) })),
    },
    {
      id: "products",
      title: "Kaufteile (Kühlbox, Strom, Küche, Fenster)",
      items: PRODUCTS.map((pr) => ({
        key: `product-${pr.id}`,
        label: `${pr.manufacturer} ${pr.model}`,
        sub: PRODUCT_KIND_LABEL[pr.kind],
        hint: `${pr.size.x} × ${pr.size.y} × ${pr.size.z} mm · ${String(pr.weightKg).replace(".", ",")} kg${pr.priceEur ? ` · ca. ${pr.priceEur} €` : ""} · ${pr.spec}`,
        run: (at?: { x: number; y: number; z: number }) => actions.addProduct(pr.id, at),
      })),
    },
    {
      id: "fasteners",
      title: "Schrauben, Nieten & Befestiger",
      items: FASTENERS.map((f) => ({
        key: `fastener-${f.id}`,
        label: `${f.label}${f.finish === "stainless" ? " A2" : ""}`,
        sub: FASTENER_KIND_LABEL[f.kind],
        hint: `${fastenerHint(f)} · ${f.use}`,
        run: () => actions.startFastenerTool(f.id),
      })),
    },
    {
      id: "objects",
      title: "Individuelle Objekte",
      items: [{ key: "solid", label: "Quader (Kühlbox, Wassertank …)", hint: "300 × 300 × 300 mm", run: (at) => actions.addSolid(at) }],
    },
  ];
}

/** Bibliothek-Kategorien: aufklappbar, standardmäßig zu; offene Kategorien werden lokal gemerkt */
const LIB_OPEN_KEY = "vanforge.libraryOpen";
function readLibOpen(): string[] {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(LIB_OPEN_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function useLibOpen() {
  const [open, setOpen] = useState<string[]>(readLibOpen);
  const save = (next: string[]) => {
    setOpen(next);
    try {
      globalThis.localStorage?.setItem(LIB_OPEN_KEY, JSON.stringify(next));
    } catch {
      /* Speicher nicht verfügbar – gilt nur für diese Sitzung */
    }
  };
  return {
    isOpen: (id: string) => open.includes(id),
    toggle: (id: string) => save(open.includes(id) ? open.filter((x) => x !== id) : [...open, id]),
    closeAll: () => save([]),
    anyOpen: open.length > 0,
  };
}

const norm = (t: string) => t.toLocaleLowerCase("de-DE");
const matches = (q: string, ...texts: string[]) => {
  const words = norm(q).split(/\s+/).filter(Boolean);
  const hay = norm(texts.join(" "));
  return words.every((w) => hay.includes(w));
};

function LibSection({ id, title, count, open, onToggle, children }: { id: string; title: string; count: number; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div className={`lib-group lib-section${open ? " open" : ""}`} data-testid={`lib-section-${id}`}>
      <button className="lib-head" onClick={onToggle} aria-expanded={open} data-testid={`lib-head-${id}`}>
        <span className="lib-chev" aria-hidden>
          ▸
        </span>
        <span className="lib-title">{title}</span>
        <span className="lib-count">{count}</span>
      </button>
      {open && <div className="lib-items">{children}</div>}
    </div>
  );
}

function LibButton({ it }: { it: LibItem }) {
  return (
    <button
      className="lib-item"
      draggable
      data-testid={`lib-${it.key}`}
      onDragStart={(e) => e.dataTransfer.setData("application/x-vanforge", it.key)}
      onClick={() => it.run()}
      title={it.hint}
    >
      <span>{it.label}</span>
      <small>{it.hint}</small>
    </button>
  );
}

function Library() {
  const setUi = useStore((s) => s.setUi);
  const groups = libraryItems((preset) => setUi({ dialog: "cabinet", cabinetPreset: preset }));
  const templates = useDrawerTemplates((s) => s.templates);
  const lib = useLibOpen();
  const [query, setQuery] = useState("");
  const q = query.trim();
  const searching = q.length > 0;

  const presetItems = PRESETS.filter((pr) => !searching || matches(q, pr.label, pr.short));
  const tplHits = templates.filter((t) => !searching || matches(q, t.name, "Auszug Schublade"));
  const myDrawersVisible = !searching || tplHits.length > 0 || matches(q, "Eigenen Auszug erstellen Meine Auszüge");
  const filtered = groups.map((g) => ({ ...g, items: searching ? g.items.filter((it) => matches(q, it.label, it.hint, it.sub ?? "")) : g.items }));
  const nothing = searching && !myDrawersVisible && presetItems.length === 0 && filtered.every((g) => g.items.length === 0);

  // Bei aktiver Suche sind alle Kategorien mit Treffern aufgeklappt (ohne den gemerkten Zustand zu ändern)
  const sec = (id: string) => ({ open: searching || lib.isOpen(id), onToggle: () => (searching ? undefined : lib.toggle(id)) });

  return (
    <div className="panel-body">
        <button className="primary new-part-btn" onClick={() => useStore.getState().setUi({ dialog: "newPart" })} data-testid="lib-new-part">
          ＋ Neues Bauteil
        </button>
      <p className="hint">Klicken zum Einfügen oder in die 3D-Ansicht ziehen. Möbel werden über einen Assistenten mit exakten Maßen erstellt.</p>
      <div className="lib-search">
        <input
          type="search"
          placeholder="Bibliothek durchsuchen …"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          data-testid="lib-search"
        />
        {!searching && lib.anyOpen && (
          <button className="link-btn" onClick={lib.closeAll} data-testid="lib-collapse-all" title="Alle Kategorien zuklappen">
            alle zu
          </button>
        )}
      </div>
      {nothing && <p className="hint">Keine Treffer für „{q}“.</p>}
      {myDrawersVisible && (
        <LibSection id="mydrawers" title="Meine Auszüge" count={templates.length} {...sec("mydrawers")}>
          <MyDrawers templates={tplHits} />
        </LibSection>
      )}
      {filtered.map(
        (g) =>
          g.items.length > 0 && (
            <LibSection key={g.id} id={g.id} title={g.title} count={g.items.length} {...sec(g.id)}>
              {g.items.map((it, i) => (
                <Fragment key={it.key}>
                  {it.sub && it.sub !== g.items[i - 1]?.sub && <div className="lib-sub">{it.sub}</div>}
                  <LibButton it={it} />
                </Fragment>
              ))}
            </LibSection>
          ),
      )}
      {presetItems.length > 0 && (
        <LibSection id="presets" title="Ausbau-Presets (komplett, Tag/Nacht)" count={presetItems.length} {...sec("presets")}>
          {presetItems.map((pr) => (
            <button key={pr.id} className="lib-item" onClick={() => actions.loadPreset(pr.id)} data-testid={`lib-preset-${pr.id}`}>
              <span>{pr.label}</span>
              <small>{pr.short} · ca. {presetCosts(pr.id).total.toLocaleString("de-DE")} €</small>
            </button>
          ))}
        </LibSection>
      )}
    </div>
  );
}

/** „Meine Auszüge“: eigene Auszug-Vorlagen aus dem Auszug-Editor (klicken/ziehen = einfügen) */
function MyDrawers({ templates }: { templates: DrawerTemplate[] }) {
  const remove = useDrawerTemplates((s) => s.remove);
  const setUi = useStore((s) => s.setUi);
  const openEditor = (templateId: string | null) => setUi({ dialog: "drawer", drawerEditorTarget: null, drawerEditorTemplate: templateId });
  return (
    <div data-testid="lib-my-drawers">
      <button className="lib-item lib-create" onClick={() => openEditor(null)} data-testid="lib-drawer-editor">
        <span>＋ Eigenen Auszug erstellen</span>
        <small>Einzeln, nebeneinander, übereinander · Führung, Front, Griff</small>
      </button>
      {templates.map((t) => (
        <div key={t.id} className="lib-row">
          <button
            className="lib-item"
            draggable
            data-testid={`lib-tpl-${t.name}`}
            onDragStart={(e) => e.dataTransfer.setData("application/x-vanforge", `drawertpl-${t.id}`)}
            onClick={() => actions.addCabinet(t.params, t.name)}
            title="Klicken zum Einfügen oder in die 3D-Ansicht ziehen"
          >
            <span>{t.name}</span>
            <small>
              {t.params.width} × {t.params.depth} × {t.params.height} mm · {t.params.drawerCount * (t.params.drawerColumns ?? 1)} Schubl. · Auszug {t.params.extension} mm
            </small>
          </button>
          <button className="icon-btn" title="Im Auszug-Editor öffnen" onClick={() => openEditor(t.id)}>
            ✎
          </button>
          <button
            className="icon-btn"
            title="Vorlage löschen"
            onClick={async () => {
              if (await askConfirm(`Vorlage „${t.name}“ löschen? Bereits eingefügte Auszüge bleiben erhalten.`)) remove(t.id);
            }}
          >
            🗑
          </button>
        </div>
      ))}
    </div>
  );
}

/** Drop-Handler für die 3D-Ansicht */
export function handleLibraryDrop(e: React.DragEvent) {
  const key = e.dataTransfer.getData("application/x-vanforge");
  if (!key) return;
  e.preventDefault();
  const p = dropRef.toCad?.(e.clientX, e.clientY);
  const st = useStore.getState();
  const grid = st.project.settings.snapEnabled ? st.project.settings.gridMm : 1;
  const r = (v: number) => Math.round(v / grid) * grid;
  const at = p ? { x: r(p.x), y: r(p.y), z: Math.round(p.z * 1000) / 1000 } : undefined;
  if (key.startsWith("fastener-")) {
    // Befestiger: direkt auf die getroffene Fläche (Bauteil oder Karosserie)
    const hit = surfacePick.at?.(e.clientX, e.clientY);
    if (hit) actions.placeFastener(key.slice(9), hit);
    else st.toast("info", "Bitte auf eine Fläche (Bauteil oder Karosserie) ziehen.");
    return;
  }
  if (key.startsWith("panel-")) {
    const t = key === "panel-v" ? 15 : Number(key.slice(6));
    actions.addPanel(t, key === "panel-v" ? "vertical" : "horizontal", at);
  } else if (key === "solid") actions.addSolid(at);
  else if (key.startsWith("arma-")) actions.addArmaflex(Number(key.slice(5)), 500, 300, at);
  else if (key === "clad-panel") actions.addCladdingPanel(at);
  else if (key === "clad-fields") actions.addWallCladding("fields");
  else if (key === "clad-full") actions.addWallCladding("full");
  else if (key.startsWith("product-")) actions.addProduct(key.slice(8), at);
  else if (key.startsWith("drawertpl-")) {
    const tpl = findTemplate(key.slice(10));
    if (tpl) actions.addCabinet(tpl.params, tpl.name, at ? { x: at.x - tpl.params.width / 2, y: at.y, z: at.z } : undefined);
  }
  else if (CABINET_PRESETS[key]) {
    const preset = CABINET_PRESETS[key]!;
    actions.addCabinet(preset.params, preset.name, at ? { x: at.x - preset.params.width / 2, y: at.y, z: at.z } : undefined);
  }
}

function TreeNode({ node, depth, byParent }: { node: SceneNode; depth: number; byParent: Map<string | null, SceneNode[]> }) {
  const selection = useStore((s) => s.selection);
  const select = useStore((s) => s.select);
  const [open, setOpen] = useState(depth === 0);
  const kids = byParent.get(node.id) ?? [];
  const sel = selection.includes(node.id);
  return (
    <div>
      <div className={`tree-row ${sel ? "sel" : ""}`} style={{ paddingLeft: 6 + depth * 14 }} onClick={(e) => select([node.id], e.ctrlKey || e.metaKey || e.shiftKey)} data-testid={`tree-${node.name}`}>
        {kids.length > 0 ? (
          <span
            className="tw"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(!open);
            }}
          >
            {open ? "▾" : "▸"}
          </span>
        ) : (
          <span className="tw" />
        )}
        <span className="tree-name">
          {node.type === "group" ? (node.joint ? "⇄ " : "▣ ") : ""}
          {node.name}
          {node.type === "part" && <small> {node.partNo}</small>}
        </span>
        <span className="tree-actions">
          <button title={node.visible ? "Ausblenden (Kollisionsprüfung bleibt aktiv)" : "Einblenden"} onClick={(e) => { e.stopPropagation(); actions.toggleVisibility(node.id); }}>
            {node.visible ? "👁" : "◌"}
          </button>
          <button title={node.locked ? "Entsperren" : "Sperren"} onClick={(e) => { e.stopPropagation(); actions.toggleLock(node.id); }}>
            {node.locked ? "🔒" : "🔓"}
          </button>
        </span>
      </div>
      {open && kids.map((k) => <TreeNode key={k.id} node={k} depth={depth + 1} byParent={byParent} />)}
    </div>
  );
}

function Tree() {
  const nodes = useStore((s) => s.project.nodes);
  const name = useStore((s) => s.project.meta.name);
  const notes = useStore((s) => s.project.meta.notes);
  const commit = useStore((s) => s.commit);
  const byParent = new Map<string | null, SceneNode[]>();
  for (const n of nodes) byParent.set(n.parentId, [...(byParent.get(n.parentId) ?? []), n]);
  return (
    <div className="panel-body">
      <label className="field">
        <span className="field-label">Projektname</span>
        <input className="text" value={name} onChange={(e) => commit("Projektname", (d) => void (d.meta.name = e.target.value))} />
      </label>
      {notes && (
        <details className="preset-notes" open data-testid="project-notes">
          <summary>Beschreibung, Kosten &amp; Hinweise</summary>
          <pre>{notes}</pre>
        </details>
      )}
      <p className="hint">Klick: Auswahl · Strg+Klick: Mehrfachauswahl · Augensymbol blendet nur aus, die Kollisionsprüfung bleibt aktiv.</p>
      {(byParent.get(null) ?? []).length === 0 && <p className="hint">Noch keine Bauteile. Fügen Sie Elemente aus der Bibliothek hinzu.</p>}
      {(byParent.get(null) ?? []).map((n) => (
        <TreeNode key={n.id} node={n} depth={0} byParent={byParent} />
      ))}
      <SketchList />
    </div>
  );
}

const PLANE_LABEL: Record<string, string> = { floor: "Boden", height: "Höhe", wallLeft: "Wand links", wallRight: "Wand rechts" };

function SketchList() {
  const sketches = useStore((s) => s.project.sketches ?? []);
  const setUi = useStore((s) => s.setUi);
  return (
    <div className="sketch-list" data-testid="sketch-list">
      <h4>
        Skizzen{" "}
        <button className="mini" title="Zeichnen (B)" onClick={() => setUi({ sketchTool: "line" })}>
          ✎ Zeichnen
        </button>
      </h4>
      {sketches.length === 0 && <p className="hint">Noch keine Skizzen. Mit „✎ Zeichnen“ (Taste B) auf Boden oder Wand skizzieren – Längen lassen sich direkt eintippen.</p>}
      {sketches.map((s) => {
        const len = polylineLength(s.points, s.closed);
        const r = rectInfo(s);
        return (
          <div key={s.id} className={`sketch-row ${s.visible ? "" : "off"}`} data-testid={`sketch-row-${s.id}`}>
            <span className="sk-dot" style={{ background: s.color }} />
            <span className="sk-name" title={PLANE_LABEL[s.plane.kind] + (s.plane.kind === "height" ? ` ${s.plane.offset} mm` : "")}>
              {s.name}
            </span>
            <span className="sk-len">{r ? `${fmtNum(r.w)} × ${fmtNum(r.h)}` : `${fmtNum(Math.round(len))} mm`}</span>
            {(r || (s.closed && s.points.length >= 3)) && (
              <button className="mini" title={r ? "Als 15-mm-Platte übernehmen" : "Als 15-mm-Formplatte übernehmen (Kontur = Skizze, danach frei zuschneidbar)"} onClick={() => actions.sketchToPanel(s.id)} data-testid={`sketch-panel-${s.id}`}>
                Als Platte
              </button>
            )}
            <button className="mini" title={s.visible ? "Ausblenden" : "Einblenden"} onClick={() => actions.toggleSketch(s.id)}>
              {s.visible ? "👁" : "–"}
            </button>
            <button className="mini" title="Löschen" onClick={() => actions.deleteSketch(s.id)}>
              ✕
            </button>
          </div>
        );
      })}
    </div>
  );
}

function StatusBadge({ s }: { s: VerificationStatus }) {
  return <span className={`badge st-${s}`}>{STATUS_LABEL[s]}</span>;
}

function VehicleTab() {
  const { def, measurements } = useVehicle();
  const variant = useStore((s) => s.project.vehicle.variant);
  const commit = useStore((s) => s.commit);
  const [filter, setFilter] = useState<"all" | "geo" | "open">("geo");
  const list = [...measurements.values()].filter((m) => (filter === "all" ? true : filter === "geo" ? m.usedInGeometry || m.unit === "kg" : m.status === "GESCHAETZT" || m.status === "UNBEKANNT"));
  const groups = [...new Set(list.map((m) => m.group))];
  const src = new Map(def.sources.map((s) => [s.id, s]));
  return (
    <div className="panel-body">
      <div className="veh-head">
        <strong>
          {def.manufacturer} {def.model}
        </strong>
        <div>
          HSN {def.identification.hsn} / TSN {def.identification.tsn} <StatusBadge s={def.identification.status} />
        </div>
        <p className="hint">{def.identification.note}</p>
        <label className="field">
          <span className="field-label">Karosserielänge</span>
          <select value={variant} onChange={(e) => commit("Variante", (d) => void (d.vehicle.variant = e.target.value as "L1" | "L2"))} data-testid="variant">
            <option value="L1">L1 (4.403 mm)</option>
            <option value="L2">L2 (4.753 mm)</option>
          </select>
        </label>
        <p className="hint">Schiebetür rechts · Trennwand entfernt · Koordinaten: {def.coordinateSystem}</p>
      </div>
      <div className="seg">
        <button className={filter === "geo" ? "active" : ""} onClick={() => setFilter("geo")}>Geometrie</button>
        <button className={filter === "open" ? "active" : ""} onClick={() => setFilter("open")}>Zu messen</button>
        <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>Alle</button>
      </div>
      <p className="hint">
        <b>Messassistent:</b> Wert am Fahrzeug messen und eintragen. Der Status wird auf GEMESSEN gesetzt, Geometrie und Kollisionsprüfung werden sofort neu berechnet.
      </p>
      {groups.map((g) => (
        <div key={g} className="meas-group">
          <h4>{g}</h4>
          {list
            .filter((m) => m.group === g)
            .map((m) => (
              <div key={m.key} className={`meas ${m.overridden ? "overridden" : ""}`} data-testid={`meas-${m.key}`}>
                <div className="meas-top">
                  <span className="meas-label">{m.label}</span>
                  <StatusBadge s={m.status} />
                </div>
                <div className="meas-row">
                  <NumberField
                    label=""
                    unit={m.unit}
                    value={m.value ?? 0}
                    min={0}
                    testId={`meas-input-${m.key}`}
                    onCommit={(v) =>
                      commit(`Kalibrierung ${m.key}`, (d) => {
                        d.vehicle.overrides[m.key] = { value: v, status: "GEMESSEN", verifiedAt: new Date().toISOString(), tolerance: 2, note: "Am Fahrzeug gemessen" };
                      })
                    }
                  />
                  {m.value === null && <span className="hint">kein Wert</span>}
                  {m.overridden && (
                    <button
                      className="small"
                      title="Kalibrierung verwerfen und Ausgangswert verwenden"
                      onClick={() =>
                        commit(`Kalibrierung zurücksetzen ${m.key}`, (d) => {
                          delete d.vehicle.overrides[m.key];
                        })
                      }
                    >
                      ↺
                    </button>
                  )}
                </div>
                <div className="meas-meta">
                  {m.range && <span>Herstellerspanne {fmtNum(m.range[0])}–{fmtNum(m.range[1])} {m.unit}. </span>}
                  {m.tolerance > 0 && <span>Unsicherheit ±{fmtNum(m.tolerance)} {m.unit}. </span>}
                  {m.verifiedAt && <span>Gemessen {new Date(m.verifiedAt).toLocaleString("de-DE")}. </span>}
                  {m.note && <span>{m.note} </span>}
                  {m.sourceIds.map((id) => {
                    const s = src.get(id);
                    return s ? (
                      <span key={id} className="src" title={`${s.publisher}, ${s.version}, ${s.documentDate}; gilt für: ${s.variantScope}; geprüft ${s.checkedAt}`}>
                        Quelle: {s.title} ({s.documentDate})
                      </span>
                    ) : null;
                  })}
                </div>
              </div>
            ))}
        </div>
      ))}
      <div className="meas-group">
        <h4>Quellen</h4>
        {def.sources.map((s) => (
          <div key={s.id} className="source">
            <b>{s.title}</b> – {s.publisher}, {s.version}, {s.documentDate}. Gilt für: {s.variantScope}. Geprüft: {s.checkedAt}.
            {s.note && <> {s.note}</>}
            <div className="url">{s.url}</div>
          </div>
        ))}
        <h4>Offene Punkte</h4>
        <ul className="open-q">
          {def.openQuestions.map((q) => (
            <li key={q}>{q}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function LayersTab() {
  const layers = useStore((s) => s.project.layers);
  const materials = useStore((s) => s.project.materials);
  const settings = useStore((s) => s.project.settings);
  const commit = useStore((s) => s.commit);
  const { geometry } = useVehicle();
  const u = geometry?.usable;
  const zoneLabel = { floor: "Boden", wall: "Wand", ceiling: "Decke", wheelarch: "Radkasten" } as const;
  return (
    <div className="panel-body">
      <h4>Ausbauschichten</h4>
      <p className="hint">Vereinfachte Aufbauannahme: konstante Schichtstärke an ebenen Ersatzflächen (keine echte Folgefläche gekrümmter Wände). Aktive Schichten nehmen an der Kollisionsprüfung teil.</p>
      {layers.map((l, i) => (
        <div key={l.id} className="layer-block">
          <div className="layer-row" data-testid={`layer-${l.id}`}>
            <label className="chk">
              <input
                type="checkbox"
                checked={l.enabled}
                onChange={() => {
                  let note: string | null = null;
                  commit("Schicht", (d) => {
                    d.layers[i]!.enabled = !d.layers[i]!.enabled;
                    if (d.layers[i]!.enabled && d.layers[i]!.zone === "floor") note = ensureFloorSupport(d);
                  });
                  if (note) useStore.getState().toast("info", note);
                }}
              />
              <span>
                {l.label} <small>({zoneLabel[l.zone]})</small>
              </span>
            </label>
            <NumberField label="" value={l.thickness} min={0} max={200} onCommit={(v) => commit("Schichtstärke", (d) => void (d.layers[i]!.thickness = v))} />
            <button className="small" title={l.visible ? "Ausblenden" : "Einblenden"} onClick={() => commit("Schicht Sichtbarkeit", (d) => void (d.layers[i]!.visible = !d.layers[i]!.visible))}>
              {l.visible ? "👁" : "◌"}
            </button>
          </div>
          {l.zone === "floor" && (l.battens || materials.find((m) => m.id === l.materialId)?.kind === "foam") && l.materialId !== "alubutyl" && (
            <div className="layer-battens" data-testid={`battens-${l.id}`}>
              <label className="chk">
                <input
                  type="checkbox"
                  checked={!!l.battens}
                  onChange={() =>
                    commit("Lattung", (d) => {
                      const L = d.layers[i]!;
                      L.battens = L.battens ? null : { ...DEFAULT_BATTENS };
                    })
                  }
                  data-testid={`battens-toggle-${l.id}`}
                />
                <span>einzelne Latten, Dämmung dazwischen</span>
              </label>
              {l.battens && (
                <>
                  <NumberField label="Lattenbreite" value={l.battens.width} min={10} max={200} onCommit={(v) => commit("Lattenbreite", (d) => void (d.layers[i]!.battens = { ...d.layers[i]!.battens!, width: v }))} testId={`battens-width-${l.id}`} />
                  <NumberField label="Achsabstand max." value={l.battens.spacing} min={100} max={1200} onCommit={(v) => commit("Lattenabstand", (d) => void (d.layers[i]!.battens = { ...d.layers[i]!.battens!, spacing: v }))} testId={`battens-spacing-${l.id}`} />
                  <div className="mat-current-row mat-dir" role="group" aria-label="Lattenrichtung">
                    <span className="field-label">Latten</span>
                    {(
                      [
                        ["cross", "↔ quer"],
                        ["length", "↕ längs"],
                      ] as const
                    ).map(([k, t]) => (
                      <button key={k} className={`small ${(l.direction ?? "cross") === k ? "active" : ""}`} onClick={() => commit("Lattenrichtung", (d) => void (d.layers[i]!.direction = k))}>
                        {t}
                      </button>
                    ))}
                  </div>
                  <small className="hint">Höhe = Schichtstärke ({fmtNum(l.thickness)} mm). Holz: {materials.find((m) => m.id === l.battens!.materialId)?.name ?? l.battens.materialId}</small>
                </>
              )}
            </div>
          )}
        </div>
      ))}
      <button
        className="small"
        title="Bodenplatte einschalten; darunter Lattung mit Armaflex dazwischen ergänzen"
        onClick={() => {
          let note: string | null = null;
          commit("Bodenaufbau", (d) => {
            let plate = d.layers.find((x) => x.zone === "floor" && !x.battens && d.materials.find((m) => m.id === x.materialId)?.kind === "wood");
            if (!plate) {
              plate = { id: "floorboard", label: "Bodenplatte Pappel 12 mm", zone: "floor", thickness: 12, materialId: "poplar", enabled: true, visible: true };
              d.layers.push(plate);
            }
            plate.enabled = true;
            plate.visible = true;
            note = ensureFloorSupport(d);
          });
          useStore.getState().toast("info", note ?? "Bodenplatte liegt bereits auf der Lattung.");
        }}
        data-testid="floor-buildup"
      >
        Bodenaufbau: Platte auf Lattung + Armaflex
      </button>
      {u && (
        <div className="usable" data-testid="usable">
          <h4>Nutzbarer Innenraum</h4>
          <table>
            <tbody>
              <tr><td>Fertiger Boden (Z)</td><td>{fmtNum(u.finishedFloorZ)} mm</td></tr>
              <tr><td>Lichte Höhe</td><td>{fmtNum(u.clearHeight)} mm</td></tr>
              <tr><td>Breite max.</td><td>{fmtNum(u.clearWidthMax)} mm</td></tr>
              <tr><td>Breite zw. Radkästen</td><td>{fmtNum(u.clearWidthBetweenArches)} mm</td></tr>
              <tr><td>Länge bis Trennwandebene</td><td>{fmtNum(u.cargoLength)} mm</td></tr>
            </tbody>
          </table>
          <p className="hint">Breite/Höhe beziehen sich auf die bestätigten Maximalmaße. Lage der Radkästen und Dacheinzug sind GESCHÄTZT (bis ±{fmtNum(u.uncertainty)} mm).</p>
        </div>
      )}
      <h4>Abstände & Prüfung</h4>
      <NumberField label="Mindestabstand Karosserie" value={settings.minClearanceBody} min={0} max={200} onCommit={(v) => commit("Abstand", (d) => void (d.settings.minClearanceBody = v))} />
      <NumberField label="Abstand bewegliche Teile" value={settings.minClearanceMoving} min={0} max={100} onCommit={(v) => commit("Abstand", (d) => void (d.settings.minClearanceMoving = v))} />
      <NumberField label="Schrittweite Bewegungsprüfung" value={settings.motionStep} min={0.5} max={50} onCommit={(v) => commit("Schrittweite", (d) => void (d.settings.motionStep = v))} />
      <NumberField label="Drehraster" unit="°" value={settings.rotationSnapDeg} min={1} max={90} onCommit={(v) => commit("Drehraster", (d) => void (d.settings.rotationSnapDeg = v))} />
      <NumberField label="Fertigungstoleranz (Info)" value={settings.manufacturingTolerance} min={0} max={10} step={0.1} onCommit={(v) => commit("Toleranz", (d) => void (d.settings.manufacturingTolerance = v))} />
    </div>
  );
}

type Zone = BuildLayer["zone"];
const ZONES: { zone: Zone; label: string; newLabel: string; hint: string }[] = [
  { zone: "wall", label: "Wände", newLabel: "Wandverkleidung", hint: "Sichtbare Wandfläche (Filz, Profilholz, Akustik …)" },
  { zone: "ceiling", label: "Decke", newLabel: "Deckenverkleidung", hint: "Sichtbare Deckenfläche (Akustik-Lamellen, Filz, Holz …)" },
  { zone: "floor", label: "Boden", newLabel: "Bodenbelag", hint: "Oberster Bodenbelag (Vinyl, Kork, Teppich …)" },
  { zone: "wheelarch", label: "Radkästen", newLabel: "Radkastenverkleidung", hint: "Verkleidung der Radkästen" },
];

/** Material-Reiter: sichtbare Oberflächen von Wänden, Decke, Boden und Radkästen wählen. */
function MaterialTab() {
  const layers = useStore((s) => s.project.layers);
  const materials = useStore((s) => s.project.materials);
  const commit = useStore((s) => s.commit);
  const [zone, setZone] = useState<Zone>("wall");
  // Wände mit zwei Materialien: welcher Bereich gerade gewählt wird
  const [part, setPart] = useState<"lower" | "upper">("lower");
  const z = ZONES.find((x) => x.zone === zone)!;
  const matOf = (id: string) => materials.find((m) => m.id === id);
  // Sichtbare Oberfläche = letzte Schicht der Zone, die keine Dämmung ist
  const surfaceIdx = (ls: BuildLayer[], zn: Zone) => {
    for (let i = ls.length - 1; i >= 0; i--) if (ls[i]!.zone === zn && matOf(ls[i]!.materialId)?.category !== "Dämmung") return i;
    return -1;
  };
  const nodes = useStore((s) => s.project.nodes);
  // Decke als Bauteile gebaut (z. B. Preset-Deckenlamellen): dann dort das Material setzen statt eine Schicht anzulegen
  const isCeilingPart = (n: SceneNode) => n.type === "part" && /^Deckenlamelle|^Deckenverkleidung|^Deckenpaneel/i.test(n.name);
  const ceilingParts = zone === "ceiling" ? nodes.filter(isCeilingPart) : [];
  const idx = surfaceIdx(layers, zone);
  const useParts = idx < 0 && ceilingParts.length > 0;
  const layer = idx >= 0 ? layers[idx] : undefined;
  const firstPart = ceilingParts[0];
  const partMatId = firstPart && firstPart.type === "part" ? firstPart.materialId : undefined;
  const mat = useParts ? matOf(partMatId ?? "") : layer ? matOf(layer.materialId) : undefined;
  const pick = (id: string) => {
    let note: string | null = null;
    commit(`${z.label}: Material`, (d) => {
      pickInto(d, id);
      if (zone === "floor") note = ensureFloorSupport(d);
    });
    if (note) useStore.getState().toast("info", note);
  };
  const pickInto = (d: Project, id: string) => {
    {
      const i = surfaceIdx(d.layers, zone);
      const label = `${z.newLabel} (${d.materials.find((x) => x.id === id)?.name ?? id})`;
      if (useParts) {
        for (const n of d.nodes) if (isCeilingPart(n) && n.type === "part") n.materialId = id;
        return;
      }
      if (i >= 0 && zone === "wall" && d.layers[i]!.upperMaterialId && part === "upper") {
        d.layers[i]!.upperMaterialId = id;
        d.layers[i]!.enabled = true;
        d.layers[i]!.visible = true;
        return;
      }
      if (i >= 0) {
        if (d.layers[i]!.id.startsWith("surface-") || d.layers[i]!.label.startsWith(z.newLabel)) d.layers[i]!.label = label;
        d.layers[i]!.materialId = id;
        d.layers[i]!.enabled = true;
        d.layers[i]!.visible = true;
      } else {
        const m = d.materials.find((x) => x.id === id);
        const t = Math.min(30, m?.defaultThickness ?? 10);
        d.layers.push({ id: `surface-${zone}`, label, zone, thickness: t, materialId: id, enabled: true, visible: true });
      }
    }
  };
  return (
    <div className="panel-body mat-tab">
      <div className="seg" role="tablist" aria-label="Fläche">
        {ZONES.map((x) => {
          const li = surfaceIdx(layers, x.zone);
          const cp = x.zone === "ceiling" && li < 0 ? nodes.find(isCeilingPart) : undefined;
          const m = li >= 0 && layers[li]!.enabled ? matOf(layers[li]!.materialId) : cp && cp.type === "part" ? matOf(cp.materialId) : undefined;
          return (
            <button key={x.zone} className={`seg-btn ${zone === x.zone ? "active" : ""}`} onClick={() => setZone(x.zone)} data-testid={`mat-zone-${x.zone}`} title={m ? m.name : "noch keine Oberfläche"}>
              <MaterialSwatch mat={m} size={26} />
              <span>{x.label}</span>
            </button>
          );
        })}
      </div>
      <div className="mat-current">
        <MaterialSwatch mat={useParts || layer?.enabled ? mat : undefined} size={44} />
        <div>
          <b>{z.label}</b>
          <div className="hint">
            {useParts ? `${mat?.name ?? "—"} · ${ceilingParts.length} Deckenlamellen (Bauteile)` : layer?.enabled && mat ? mat.name : layer ? `${mat?.name ?? "—"} (Schicht ausgeschaltet)` : "noch keine Oberfläche – Material wählen legt sie an"}
          </div>
          {layer && !useParts && (
            <div className="mat-current-row">
              <label className="chk">
                <input type="checkbox" checked={layer.enabled} onChange={() => commit("Schicht", (d) => void (d.layers[idx]!.enabled = !d.layers[idx]!.enabled))} data-testid="mat-surface-enabled" />
                <span>anzeigen</span>
              </label>
              <NumberField label="Stärke" value={layer.thickness} min={0} max={200} onCommit={(v) => commit("Schichtstärke", (d) => void (d.layers[idx]!.thickness = v))} />
            </div>
          )}
          {layer && zone === "wall" && (
            <div className="mat-split">
              <label className="chk">
                <input
                  type="checkbox"
                  checked={!!layer.upperMaterialId}
                  onChange={() =>
                    commit("Wand: zwei Materialien", (d) => {
                      const L = d.layers[idx]!;
                      if (L.upperMaterialId) {
                        delete L.upperMaterialId;
                        delete L.splitHeight;
                        setPart("lower");
                      } else {
                        L.upperMaterialId = d.materials.some((m) => m.id === "felt-grey-melange") ? "felt-grey-melange" : L.materialId;
                        L.splitHeight = L.splitHeight ?? 750;
                        setPart("upper");
                      }
                    })
                  }
                  data-testid="mat-wall-two"
                />
                <span>Zwei Materialien (unten / oben)</span>
              </label>
              {layer.upperMaterialId && (
                <>
                  <NumberField label="Trennhöhe über Boden" value={layer.splitHeight ?? 750} min={50} max={2000} onCommit={(v) => commit("Trennhöhe", (d) => void (d.layers[idx]!.splitHeight = v))} testId="mat-wall-split" />
                  <div className="mat-parts" role="group" aria-label="Bereich wählen">
                    {(
                      [
                        ["upper", "Oben", layer.upperMaterialId],
                        ["lower", "Unten", layer.materialId],
                      ] as const
                    ).map(([k, l, id]) => (
                      <button key={k} className={`mat-part ${part === k ? "active" : ""}`} onClick={() => setPart(k)} data-testid={`mat-part-${k}`} title={`${l}: Material in der Liste unten wählen`}>
                        <MaterialSwatch mat={matOf(id)} size={28} />
                        <span>
                          <b>{l}</b>
                          <small>{matOf(id)?.name ?? "—"}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          {layer && !useParts && (zone === "floor" || zone === "ceiling") && (
            <div className="mat-current-row mat-dir" role="group" aria-label="Verlegerichtung">
              <span className="field-label">Verlegung</span>
              {(
                [
                  ["length", "↕ längs"],
                  ["cross", "↔ quer"],
                ] as const
              ).map(([k, l]) => (
                <button
                  key={k}
                  className={`small ${(layer.direction ?? "cross") === k ? "active" : ""}`}
                  title={k === "length" ? "Dielen/Lamellen in Fahrtrichtung verlegen" : "Dielen/Lamellen quer zur Fahrtrichtung verlegen"}
                  onClick={() => commit("Verlegerichtung", (d) => void (d.layers[idx]!.direction = k))}
                  data-testid={`mat-dir-${k}`}
                >
                  {l}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <p className="hint">{z.hint}. Dämmung und weitere Schichten stellst du im Reiter „Ausbau“ ein.</p>
      <MaterialGallery key={zone} materials={materials} value={useParts ? partMatId : layer?.enabled ? (zone === "wall" && layer.upperMaterialId && part === "upper" ? layer.upperMaterialId : layer.materialId) : undefined} onPick={pick} categories={ZONE_CATEGORIES[zone]} testIdPrefix={`mat-${zone}`} />
    </div>
  );
}

export function LeftPanel() {
  const tab = useStore((s) => s.ui.leftTab);
  const setUi = useStore((s) => s.setUi);
  const tabs = [
    ["library", "Bibliothek"],
    ["material", "Material"],
    ["layers", "Ausbau"],
  ] as const;
  // Projekt und Fahrzeug sitzen in der Werkzeugleiste; sie öffnen sich hier mit eigener Kopfzeile
  const extra = tab === "tree" ? "Projekt" : tab === "vehicle" ? "Fahrzeug" : null;
  return (
    <aside className="side left">
      <div className="tabs">
        {tabs.map(([k, l]) => (
          <button key={k} className={tab === k ? "active" : ""} onClick={() => setUi({ leftTab: k })} data-testid={`tab-${k}`}>
            {l}
          </button>
        ))}
      </div>
      {extra && (
        <div className="side-head">
          <b>{extra}</b>
          <button className="small" title="Schließen (zurück zur Bibliothek)" onClick={() => setUi({ leftTab: "library" })} data-testid="side-close">
            ✕
          </button>
        </div>
      )}
      {tab === "library" && <Library />}
      {tab === "material" && <MaterialTab />}
      {tab === "tree" && <Tree />}
      {tab === "vehicle" && <VehicleTab />}
      {tab === "layers" && <LayersTab />}
    </aside>
  );
}
