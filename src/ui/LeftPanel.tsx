import { useDevice } from "../state/device";
import { Fragment, useState } from "react";
import { defaultCabinetParams } from "../core/generators";
import { ARMAFLEX_THICKNESSES, PANEL_THICKNESS_PRESETS, ZONE_CATEGORIES } from "../core/materials";
import { MaterialGallery, MaterialSwatch } from "./MaterialPicker";
import type { InlayFixing, InlayPanelMaterial } from "../core/claddingPresets";
import type { BuildLayer, CabinetParams, Project, SceneNode, VerificationStatus } from "../core/model";
import { useStore } from "../state/store";
import { PRODUCTS, PRODUCT_KIND_LABEL } from "../core/products";
import { FASTENERS, FASTENER_KIND_LABEL, fastenerHint } from "../core/fasteners";
import { surfacePick } from "../viewport/FastenerPlacer";
import { PRESETS, presetCosts, type PresetId } from "../examples/presets";
import { useVehicle } from "../state/derived";
import { STATUS_LABEL } from "../vehicle/types";
import { dropRef } from "../viewport/Viewport";
import { actions } from "./actions";
import { askConfirm } from "./confirm";
import { polylineLength, rectInfo } from "../core/sketch";
import { NumberField, fmtNum } from "./NumberField";
import { ensureFloorSupport } from "../core/floorBuild";
import { DEFAULT_BATTENS } from "../vehicle/geometry";
import { VehicleModelPanel } from "./VehicleModelPanel";
import { findTemplate, useDrawerTemplates, type DrawerTemplate } from "../core/drawerTemplates";
import { numberLocale, tr } from "../core/i18n";
import { FURNITURE_TYPES, furnitureType } from "../core/furnitureKit";
import { hidePreset, resetPresetText, restoreHidden, setPresetText, usePresetOverrides } from "../core/presetOverrides";

export const CABINET_PRESETS: Record<string, { label: string; name: string; params: CabinetParams }> = {
  drawer1: { label: tr("Schrank mit Schublade"), name: "Schubladenschrank", params: defaultCabinetParams() },
  kitchen: { label: tr("Küchenmodul (3 Schubladen)"), name: "Küchenmodul", params: { ...defaultCabinetParams(), width: 800, depth: 450, height: 750, drawerCount: 3, extension: 380, drawerDepth: 400 } },
  bench: { label: tr("Sitzbank-Korpus"), name: "Sitzbank", params: { ...defaultCabinetParams(), width: 900, depth: 450, height: 400, drawerCount: 0 } },
  bedbase: { label: tr("Bettunterbau mit Heckauszug"), name: "Bettunterbau", params: { ...defaultCabinetParams(), width: 1150, depth: 1000, height: 300, drawerCount: 1, extension: 600, drawerDepth: 900 } },
  box: { label: tr("Staubox / Korpus"), name: "Staubox", params: { ...defaultCabinetParams(), width: 500, depth: 400, height: 400, drawerCount: 0 } },
};

type LibItem = { key: string; label: string; hint: string; /** Zwischenüberschrift innerhalb der Kategorie */ sub?: string; run: (at?: { x: number; y: number; z: number }) => void };

function libraryItems(openWizard: (preset: string) => void): { id: string; title: string; items: LibItem[] }[] {
  return [
    {
      id: "panels",
      title: tr("Holzplatten"),
      items: [
        ...PANEL_THICKNESS_PRESETS.map((t) => ({ key: `panel-${t}`, label: tr("Platte {0} mm (liegend)", t), hint: tr("600 × 400 mm, Birke Multiplex"), run: (at?: { x: number; y: number; z: number }) => actions.addPanel(t, "horizontal", at) })),
        { key: "panel-v", label: tr("Platte 15 mm (stehend)"), hint: tr("Seitenwand 400 × 500 mm"), run: (at) => actions.addPanel(15, "vertical", at) },
      ],
    },
    {
      id: "cladding",
      title: tr("Verkleidung & Dämmung (Zuschnitt)"),
      items: [
        { key: "clad-fields", sub: tr("Wandverkleidung"), label: tr("Blechfelder verkleiden (beide Seiten)"), hint: tr("je Prägefeld eine Platte mit runden Ecken – passt genau ins Feld"), run: () => actions.addWallCladding("fields") },
        { key: "clad-full", sub: tr("Wandverkleidung"), label: tr("Seitenwände ganz verkleiden"), hint: tr("an den Säulen gestoßen, Ausklinkung über dem Radkasten, Schiebetür frei"), run: () => actions.addWallCladding("full") },
        { key: "clad-felt-inlay", sub: tr("Wandverkleidung"), label: tr("Preset: Filz + Holzeinlagen (Vertiefungen bleiben)"), hint: tr("Alubutyl punktuell, Armaflex 19/6 mm, Birke Multiplex 4 mm in den Feldern, Stretchfilz auf Säulen und Radkästen, Serviceblenden mit Lüftungsgitter"), run: () => actions.applyFeltInlayCladding() },
        { key: "clad-panel", sub: tr("Wandverkleidung"), label: tr("Verkleidungsplatte (an Wand)"), hint: tr("500 × 400 mm, an die nächste Wand geklebt – frei zuschneidbar"), run: (at) => actions.addCladdingPanel(at) },
        ...ARMAFLEX_THICKNESSES.map((t) => ({ key: `arma-${t}`, sub: tr("Armaflex aufkleben"), label: tr("Armaflex {0} mm Stück", t), hint: tr("500 × 300 mm, selbstklebend aufs Blech (Wand, Dach oder Boden) – Maße frei"), run: (at?: { x: number; y: number; z: number }) => actions.addArmaflex(t, 500, 300, at) })),
      ],
    },
    {
      id: "kit",
      title: tr("Möbelbaukasten (Werkbank)"),
      items: FURNITURE_TYPES.map((t) => ({
        key: `kit-${t}`,
        label: furnitureType(t).label,
        hint: tr("in der Werkbank auf den Millimeter einstellen"),
        run: () => useStore.getState().setUi({ dialog: "workbench", workbenchTarget: null, workbenchType: t }),
      })),
    },
    {
      id: "cabinets",
      title: tr("Möbel & Schubladen"),
      items: Object.entries(CABINET_PRESETS).map(([k, v]) => ({ key: k, label: v.label, hint: tr("{0} × {1} × {2} mm – Assistent", v.params.width, v.params.depth, v.params.height), run: () => openWizard(k) })),
    },
    {
      id: "products",
      title: tr("Kaufteile (Kühlbox, Strom, Küche, Fenster)"),
      items: PRODUCTS.map((pr) => ({
        key: `product-${pr.id}`,
        label: `${tr(pr.manufacturer)} ${tr(pr.model)}`,
        sub: PRODUCT_KIND_LABEL[pr.kind],
        hint: `${pr.size.x} × ${pr.size.y} × ${pr.size.z} mm · ${String(pr.weightKg).replace(".", ",")} kg${pr.priceEur ? ` · ca. ${pr.priceEur} €` : ""} · ${pr.spec}`,
        run: (at?: { x: number; y: number; z: number }) => actions.addProduct(pr.id, at),
      })),
    },
    {
      id: "fasteners",
      title: tr("Schrauben, Nieten & Befestiger"),
      items: FASTENERS.map((f) => ({
        key: `fastener-${f.id}`,
        label: `${tr(f.label)}${f.finish === "stainless" ? " A2" : ""}`,
        sub: FASTENER_KIND_LABEL[f.kind],
        hint: `${fastenerHint(f)} · ${f.use}`,
        run: () => actions.startFastenerTool(f.id),
      })),
    },
    {
      id: "objects",
      title: tr("Individuelle Objekte"),
      items: [{ key: "solid", label: tr("Quader (Kühlbox, Wassertank …)"), hint: tr("300 × 300 × 300 mm"), run: (at) => actions.addSolid(at) }],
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
      onClick={() => {
        it.run();
        // Phone: show the new part instead of the library sheet
        useDevice.getState().setSheet(null);
      }}
      title={tr(it.hint)}
    >
      <span>{tr(it.label)}</span>
      <small>{tr(it.hint)}</small>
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

  const presetOv = usePresetOverrides((s) => s.overrides);
  const presetItems = PRESETS.filter((pr) => !presetOv.hidden.includes(pr.id))
    .map((pr) => ({ id: pr.id, label: presetOv.texts[pr.id]?.label ?? pr.label, short: presetOv.texts[pr.id]?.short ?? pr.short }))
    .filter((pr) => !searching || matches(q, pr.label, pr.short));
  const hiddenPresets = presetOv.hidden.filter((id) => PRESETS.some((pr) => pr.id === id)).length;
  const tplHits = templates.filter((t) => !searching || matches(q, tr(t.name), tr("Auszug Schublade")));
  const myDrawersVisible = !searching || tplHits.length > 0 || matches(q, tr("Eigenen Auszug erstellen Meine Auszüge"));
  const filtered = groups.map((g) => ({ ...g, items: searching ? g.items.filter((it) => matches(q, it.label, it.hint, it.sub ?? "")) : g.items }));
  const nothing = searching && !myDrawersVisible && presetItems.length === 0 && filtered.every((g) => g.items.length === 0);

  // Bei aktiver Suche sind alle Kategorien mit Treffern aufgeklappt (ohne den gemerkten Zustand zu ändern)
  const sec = (id: string) => ({ open: searching || lib.isOpen(id), onToggle: () => (searching ? undefined : lib.toggle(id)) });

  return (
    <div className="panel-body">
        <button className="primary new-part-btn" onClick={() => useStore.getState().setUi({ dialog: "newPart" })} data-testid="lib-new-part">
          {tr("＋ Neues Bauteil")}
        </button>
      <p className="hint">{tr("Klicken zum Einfügen oder in die 3D-Ansicht ziehen. Möbel werden über einen Assistenten mit exakten Maßen erstellt.")}</p>
      <div className="lib-search">
        <input
          type="search"
          placeholder={tr("Bibliothek durchsuchen …")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          data-testid="lib-search"
        />
        {!searching && lib.anyOpen && (
          <button className="link-btn" onClick={lib.closeAll} data-testid="lib-collapse-all" title={tr("Alle Kategorien zuklappen")}>
            {tr("alle zu")}
          </button>
        )}
      </div>
      {nothing && <p className="hint">{tr("Keine Treffer für „{0}“.", q)}</p>}
      {myDrawersVisible && (
        <LibSection id="mydrawers" title={tr("Meine Auszüge")} count={templates.length} {...sec("mydrawers")}>
          <MyDrawers templates={tplHits} />
        </LibSection>
      )}
      {filtered.map(
        (g) =>
          g.items.length > 0 && (
            <LibSection key={g.id} id={g.id} title={tr(g.title)} count={g.items.length} {...sec(g.id)}>
              {g.items.map((it, i) => (
                <Fragment key={it.key}>
                  {it.sub && it.sub !== g.items[i - 1]?.sub && <div className="lib-sub">{it.sub}</div>}
                  <LibButton it={it} />
                </Fragment>
              ))}
            </LibSection>
          ),
      )}
      {(presetItems.length > 0 || (!searching && hiddenPresets > 0)) && (
        <LibSection id="presets" title={tr("Ausbau-Presets (komplett, Tag/Nacht)")} count={presetItems.length} {...sec("presets")}>
          {presetItems.map((pr) => (
            <PresetRow key={pr.id} id={pr.id} label={pr.label} short={pr.short} />
          ))}
          {!searching && hiddenPresets > 0 && (
            <button
              className="link-btn"
              onClick={() => usePresetOverrides.getState().update(restoreHidden)}
              data-testid="lib-preset-restore"
              title={tr("Gelöschte Presets wieder in der Liste anzeigen")}
            >
              {tr("{0} gelöschte Presets wiederherstellen", hiddenPresets)}
            </button>
          )}
        </LibSection>
      )}
    </div>
  );
}

/** One build-out preset in the library: click loads it; edit title/description or delete (hide) it. */
function PresetRow({ id, label, short }: { id: PresetId; label: string; short: string }) {
  const [editing, setEditing] = useState(false);
  const [draftLabel, setDraftLabel] = useState(label);
  const [draftShort, setDraftShort] = useState(short);
  const update = usePresetOverrides((s) => s.update);
  const custom = usePresetOverrides((s) => id in s.overrides.texts);
  const info = PRESETS.find((pr) => pr.id === id)!;
  const defaults = { label: info.label, short: info.short };
  const startEdit = () => {
    setDraftLabel(label);
    setDraftShort(short);
    setEditing(true);
  };
  const save = () => {
    update((o) => setPresetText(o, id, { label: draftLabel, short: draftShort }, defaults));
    setEditing(false);
  };
  return (
    <>
      <div className="lib-row">
        <button className="lib-item" onClick={() => actions.loadPreset(id)} data-testid={`lib-preset-${id}`}>
          <span>{label}</span>
          <small>{tr("{0} · ca. {1} €", short, presetCosts(id).total.toLocaleString(numberLocale()))}</small>
        </button>
        <button className="icon-btn" title={tr("Titel und Beschreibung bearbeiten")} onClick={() => (editing ? setEditing(false) : startEdit())} data-testid={`lib-preset-edit-${id}`}>
          ✎
        </button>
        <button
          className="icon-btn"
          title={tr("Preset löschen")}
          data-testid={`lib-preset-delete-${id}`}
          onClick={async () => {
            if (await askConfirm(tr("Preset „{0}“ aus der Liste löschen? Über „gelöschte Presets wiederherstellen“ unten in der Liste holst du es zurück.", label))) {
              update((o) => hidePreset(o, id));
            }
          }}
        >
          🗑
        </button>
      </div>
      {editing && (
        <div className="preset-edit" data-testid={`lib-preset-form-${id}`}>
          <label>
            {tr("Titel")}
            <input value={draftLabel} onChange={(e) => setDraftLabel(e.target.value)} data-testid="preset-edit-label" />
          </label>
          <label>
            {tr("Beschreibung")}
            <textarea
              rows={4}
              value={draftShort}
              onChange={(e) => setDraftShort(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save();
                if (e.key === "Escape") setEditing(false);
              }}
              data-testid="preset-edit-short"
            />
          </label>
          <div className="preset-edit-actions">
            <button className="primary small" onClick={save} data-testid="preset-edit-save">
              {tr("Speichern")}
            </button>
            <button className="small" onClick={() => setEditing(false)}>
              {tr("Abbrechen")}
            </button>
            {custom && (
              <button
                className="link-btn"
                onClick={() => {
                  update((o) => resetPresetText(o, id));
                  setEditing(false);
                }}
                data-testid="preset-edit-reset"
              >
                {tr("Originaltext")}
              </button>
            )}
          </div>
        </div>
      )}
    </>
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
        <span>{tr("＋ Eigenen Auszug erstellen")}</span>
        <small>{tr("Einzeln, nebeneinander, übereinander · Führung, Front, Griff")}</small>
      </button>
      {templates.map((t) => (
        <div key={t.id} className="lib-row">
          <button
            className="lib-item"
            draggable
            data-testid={`lib-tpl-${t.name}`}
            onDragStart={(e) => e.dataTransfer.setData("application/x-vanforge", `drawertpl-${t.id}`)}
            onClick={() => actions.addCabinet(t.params, t.name)}
            title={tr("Klicken zum Einfügen oder in die 3D-Ansicht ziehen")}
          >
            <span>{tr(t.name)}</span>
            <small>
              {tr("{0} × {1} × {2} mm · {3} Schubl. · Auszug {4} mm", t.params.width, t.params.depth, t.params.height, t.params.drawerCount * (t.params.drawerColumns ?? 1), t.params.extension)}
            </small>
          </button>
          <button className="icon-btn" title={tr("Im Auszug-Editor öffnen")} onClick={() => openEditor(t.id)}>
            ✎
          </button>
          <button
            className="icon-btn"
            title={tr("Vorlage löschen")}
            onClick={async () => {
              if (await askConfirm(tr("Vorlage „{0}“ löschen? Bereits eingefügte Auszüge bleiben erhalten.", tr(t.name)))) remove(t.id);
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
    else st.toast("info", tr("Bitte auf eine Fläche (Bauteil oder Karosserie) ziehen."));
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
  else if (key === "clad-felt-inlay") actions.applyFeltInlayCladding();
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
          {tr(node.name)}
          {node.type === "part" && <small> {node.partNo}</small>}
        </span>
        <span className="tree-actions">
          <button title={node.visible ? tr("Ausblenden (Kollisionsprüfung bleibt aktiv)") : tr("Einblenden")} onClick={(e) => { e.stopPropagation(); actions.toggleVisibility(node.id); }}>
            {node.visible ? "👁" : "◌"}
          </button>
          <button title={node.locked ? tr("Entsperren") : tr("Sperren")} onClick={(e) => { e.stopPropagation(); actions.toggleLock(node.id); }}>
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
        <span className="field-label">{tr("Projektname")}</span>
        <input className="text" value={name} onChange={(e) => commit(tr("Projektname"), (d) => void (d.meta.name = e.target.value))} />
      </label>
      {notes && (
        <details className="preset-notes" open data-testid="project-notes">
          <summary>{tr("Beschreibung, Kosten & Hinweise")}</summary>
          <pre>{notes}</pre>
        </details>
      )}
      <p className="hint">{tr("Klick: Auswahl · Strg+Klick: Mehrfachauswahl · Augensymbol blendet nur aus, die Kollisionsprüfung bleibt aktiv.")}</p>
      {(byParent.get(null) ?? []).length === 0 && <p className="hint">{tr("Noch keine Bauteile. Fügen Sie Elemente aus der Bibliothek hinzu.")}</p>}
      {(byParent.get(null) ?? []).map((n) => (
        <TreeNode key={n.id} node={n} depth={0} byParent={byParent} />
      ))}
      <SketchList />
    </div>
  );
}

const PLANE_LABEL: Record<string, string> = { floor: tr("Boden"), height: tr("Höhe"), wallLeft: tr("Wand links"), wallRight: tr("Wand rechts") };

function SketchList() {
  const sketches = useStore((s) => s.project.sketches ?? []);
  const setUi = useStore((s) => s.setUi);
  return (
    <div className="sketch-list" data-testid="sketch-list">
      <h4>
        {tr("Skizzen")}{" "}
        <button className="mini" title={tr("Zeichnen (B)")} onClick={() => setUi({ sketchTool: "line" })}>
          {tr("✎ Zeichnen")}
        </button>
      </h4>
      {sketches.length === 0 && <p className="hint">{tr("Noch keine Skizzen. Mit „✎ Zeichnen“ (Taste B) auf Boden oder Wand skizzieren – Längen lassen sich direkt eintippen.")}</p>}
      {sketches.map((s) => {
        const len = polylineLength(s.points, s.closed);
        const r = rectInfo(s);
        return (
          <div key={s.id} className={`sketch-row ${s.visible ? "" : "off"}`} data-testid={`sketch-row-${s.id}`}>
            <span className="sk-dot" style={{ background: s.color }} />
            <span className="sk-name" title={PLANE_LABEL[s.plane.kind] + (s.plane.kind === "height" ? ` ${s.plane.offset} mm` : "")}>
              {tr(s.name)}
            </span>
            <span className="sk-len">{r ? `${fmtNum(r.w)} × ${fmtNum(r.h)}` : `${fmtNum(Math.round(len))} mm`}</span>
            {(r || (s.closed && s.points.length >= 3)) && (
              <button className="mini" title={r ? tr("Als 15-mm-Platte übernehmen") : tr("Als 15-mm-Formplatte übernehmen (Kontur = Skizze, danach frei zuschneidbar)")} onClick={() => actions.sketchToPanel(s.id)} data-testid={`sketch-panel-${s.id}`}>
                {tr("Als Platte")}
              </button>
            )}
            <button className="mini" title={s.visible ? tr("Ausblenden") : tr("Einblenden")} onClick={() => actions.toggleSketch(s.id)}>
              {s.visible ? "👁" : "–"}
            </button>
            <button className="mini" title={tr("Löschen")} onClick={() => actions.deleteSketch(s.id)}>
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
          {tr("HSN {0} / TSN {1}", def.identification.hsn, def.identification.tsn)} <StatusBadge s={def.identification.status} />
        </div>
        <p className="hint">{tr(def.identification.note)}</p>
        <label className="field">
          <span className="field-label">{tr("Karosserielänge")}</span>
          <select value={variant} onChange={(e) => commit(tr("Variante"), (d) => void (d.vehicle.variant = e.target.value as "L1" | "L2"))} data-testid="variant">
            <option value="L1">{tr("L1 (4.403 mm)")}</option>
            <option value="L2">{tr("L2 (4.753 mm)")}</option>
          </select>
        </label>
        <p className="hint">{tr("Schiebetür rechts · Trennwand entfernt · Koordinaten: {0}", tr(def.coordinateSystem))}</p>
      </div>
      <VehicleModelPanel />
      <div className="seg">
        <button className={filter === "geo" ? "active" : ""} onClick={() => setFilter("geo")}>{tr("Geometrie")}</button>
        <button className={filter === "open" ? "active" : ""} onClick={() => setFilter("open")}>{tr("Zu messen")}</button>
        <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>{tr("Alle")}</button>
      </div>
      <p className="hint">
        <b>{tr("Messassistent:")}</b> {tr("Wert am Fahrzeug messen und eintragen. Der Status wird auf GEMESSEN gesetzt, Geometrie und Kollisionsprüfung werden sofort neu berechnet.")}
      </p>
      {groups.map((g) => (
        <div key={g} className="meas-group">
          <h4>{tr(g)}</h4>
          {list
            .filter((m) => m.group === g)
            .map((m) => (
              <div key={m.key} className={`meas ${m.overridden ? "overridden" : ""}`} data-testid={`meas-${m.key}`}>
                <div className="meas-top">
                  <span className="meas-label">{tr(m.label)}</span>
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
                      commit(tr("Kalibrierung {0}", m.key), (d) => {
                        d.vehicle.overrides[m.key] = { value: v, status: "GEMESSEN", verifiedAt: new Date().toISOString(), tolerance: 2, note: tr("Am Fahrzeug gemessen") };
                      })
                    }
                  />
                  {m.value === null && <span className="hint">{tr("kein Wert")}</span>}
                  {m.overridden && (
                    <button
                      className="small"
                      title={tr("Kalibrierung verwerfen und Ausgangswert verwenden")}
                      onClick={() =>
                        commit(tr("Kalibrierung zurücksetzen {0}", m.key), (d) => {
                          delete d.vehicle.overrides[m.key];
                        })
                      }
                    >
                      ↺
                    </button>
                  )}
                </div>
                <div className="meas-meta">
                  {m.range && <span>{tr("Herstellerspanne {0}–{1} {2}.", fmtNum(m.range[0]), fmtNum(m.range[1]), m.unit)} </span>}
                  {m.tolerance > 0 && <span>{tr("Unsicherheit ±{0} {1}.", fmtNum(m.tolerance), m.unit)} </span>}
                  {m.verifiedAt && <span>{tr("Gemessen {0}.", new Date(m.verifiedAt).toLocaleString(numberLocale()))} </span>}
                  {m.note && <span>{tr(m.note)} </span>}
                  {m.sourceIds.map((id) => {
                    const s = src.get(id);
                    return s ? (
                      <span key={id} className="src" title={tr("{0}, {1}, {2}; gilt für: {3}; geprüft {4}", tr(s.publisher), tr(s.version), tr(s.documentDate), tr(s.variantScope), s.checkedAt)}>
                        {tr("Quelle: {0} ({1})", tr(s.title), tr(s.documentDate))}
                      </span>
                    ) : null;
                  })}
                </div>
              </div>
            ))}
        </div>
      ))}
      <div className="meas-group">
        <h4>{tr("Quellen")}</h4>
        {def.sources.map((s) => (
          <div key={s.id} className="source">
            <b>{tr(s.title)}</b> {tr("– {0}, {1}, {2}. Gilt für: {3}. Geprüft: {4}.", tr(s.publisher), tr(s.version), tr(s.documentDate), tr(s.variantScope), s.checkedAt)}
            {s.note && <> {tr(s.note)}</>}
            <div className="url">{s.url}</div>
          </div>
        ))}
        <h4>{tr("Offene Punkte")}</h4>
        <ul className="open-q">
          {def.openQuestions.map((q) => (
            <li key={q}>{tr(q)}</li>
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
      <h4>{tr("Ausbauschichten")}</h4>
      <p className="hint">{tr("Vereinfachte Aufbauannahme: konstante Schichtstärke an ebenen Ersatzflächen (keine echte Folgefläche gekrümmter Wände). Aktive Schichten nehmen an der Kollisionsprüfung teil.")}</p>
      {layers.map((l, i) => (
        <div key={l.id} className="layer-block">
          <div className="layer-row" data-testid={`layer-${l.id}`}>
            <label className="chk">
              <input
                type="checkbox"
                checked={l.enabled}
                onChange={() => {
                  let note: string | null = null;
                  commit(tr("Schicht"), (d) => {
                    d.layers[i]!.enabled = !d.layers[i]!.enabled;
                    if (d.layers[i]!.enabled && d.layers[i]!.zone === "floor") note = ensureFloorSupport(d);
                  });
                  if (note) useStore.getState().toast("info", note);
                }}
              />
              <span>
                {tr(l.label)} <small>({tr(zoneLabel[l.zone])})</small>
              </span>
            </label>
            <NumberField label="" value={l.thickness} min={0} max={200} onCommit={(v) => commit(tr("Schichtstärke"), (d) => void (d.layers[i]!.thickness = v))} />
            <button className="small" title={l.visible ? tr("Ausblenden") : tr("Einblenden")} onClick={() => commit(tr("Schicht Sichtbarkeit"), (d) => void (d.layers[i]!.visible = !d.layers[i]!.visible))}>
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
                    commit(tr("Lattung"), (d) => {
                      const L = d.layers[i]!;
                      L.battens = L.battens ? null : { ...DEFAULT_BATTENS };
                    })
                  }
                  data-testid={`battens-toggle-${l.id}`}
                />
                <span>{tr("einzelne Latten, Dämmung dazwischen")}</span>
              </label>
              {l.battens && (
                <>
                  <NumberField label={tr("Lattenbreite")} value={l.battens.width} min={10} max={200} onCommit={(v) => commit(tr("Lattenbreite"), (d) => void (d.layers[i]!.battens = { ...d.layers[i]!.battens!, width: v }))} testId={`battens-width-${l.id}`} />
                  <NumberField label={tr("Achsabstand max.")} value={l.battens.spacing} min={100} max={1200} onCommit={(v) => commit(tr("Lattenabstand"), (d) => void (d.layers[i]!.battens = { ...d.layers[i]!.battens!, spacing: v }))} testId={`battens-spacing-${l.id}`} />
                  <div className="mat-current-row mat-dir" role="group" aria-label={tr("Lattenrichtung")}>
                    <span className="field-label">{tr("Latten")}</span>
                    {(
                      [
                        ["cross", "↔ quer"],
                        ["length", "↕ längs"],
                      ] as const
                    ).map(([k, t]) => (
                      <button key={k} className={`small ${(l.direction ?? "cross") === k ? "active" : ""}`} onClick={() => commit(tr("Lattenrichtung"), (d) => void (d.layers[i]!.direction = k))}>
                        {tr(t)}
                      </button>
                    ))}
                  </div>
                  <small className="hint">{tr("Höhe = Schichtstärke ({0} mm). Holz:", fmtNum(l.thickness))} {materials.find((m) => m.id === l.battens!.materialId)?.name ?? l.battens.materialId}</small>
                </>
              )}
            </div>
          )}
        </div>
      ))}
      <button
        className="small"
        title={tr("Bodenplatte einschalten; darunter Lattung mit Armaflex dazwischen ergänzen")}
        onClick={() => {
          let note: string | null = null;
          commit(tr("Bodenaufbau"), (d) => {
            let plate = d.layers.find((x) => x.zone === "floor" && !x.battens && d.materials.find((m) => m.id === x.materialId)?.kind === "wood");
            if (!plate) {
              plate = { id: "floorboard", label: tr("Bodenplatte Pappel 12 mm"), zone: "floor", thickness: 12, materialId: "poplar", enabled: true, visible: true };
              d.layers.push(plate);
            }
            plate.enabled = true;
            plate.visible = true;
            note = ensureFloorSupport(d);
          });
          useStore.getState().toast("info", note ?? tr("Bodenplatte liegt bereits auf der Lattung."));
        }}
        data-testid="floor-buildup"
      >
        {tr("Bodenaufbau: Platte auf Lattung + Armaflex")}
      </button>
      {u && (
        <div className="usable" data-testid="usable">
          <h4>{tr("Nutzbarer Innenraum")}</h4>
          <table>
            <tbody>
              <tr><td>{tr("Fertiger Boden (Z)")}</td><td>{fmtNum(u.finishedFloorZ)} mm</td></tr>
              <tr><td>{tr("Lichte Höhe")}</td><td>{fmtNum(u.clearHeight)} mm</td></tr>
              <tr><td>{tr("Breite max.")}</td><td>{fmtNum(u.clearWidthMax)} mm</td></tr>
              <tr><td>{tr("Breite zw. Radkästen")}</td><td>{fmtNum(u.clearWidthBetweenArches)} mm</td></tr>
              <tr><td>{tr("Länge bis Trennwandebene")}</td><td>{fmtNum(u.cargoLength)} mm</td></tr>
            </tbody>
          </table>
          <p className="hint">{tr("Breite/Höhe beziehen sich auf die bestätigten Maximalmaße. Lage der Radkästen und Dacheinzug sind GESCHÄTZT (bis ±{0} mm).", fmtNum(u.uncertainty))}</p>
        </div>
      )}
      <h4>{tr("Abstände & Prüfung")}</h4>
      <NumberField label={tr("Mindestabstand Karosserie")} value={settings.minClearanceBody} min={0} max={200} onCommit={(v) => commit(tr("Abstand"), (d) => void (d.settings.minClearanceBody = v))} />
      <NumberField label={tr("Abstand bewegliche Teile")} value={settings.minClearanceMoving} min={0} max={100} onCommit={(v) => commit(tr("Abstand"), (d) => void (d.settings.minClearanceMoving = v))} />
      <NumberField label={tr("Schrittweite Bewegungsprüfung")} value={settings.motionStep} min={0.5} max={50} onCommit={(v) => commit(tr("Schrittweite"), (d) => void (d.settings.motionStep = v))} />
      <NumberField label={tr("Drehraster")} unit="°" value={settings.rotationSnapDeg} min={1} max={90} onCommit={(v) => commit(tr("Drehraster"), (d) => void (d.settings.rotationSnapDeg = v))} />
      <NumberField label={tr("Fertigungstoleranz (Info)")} value={settings.manufacturingTolerance} min={0} max={10} step={0.1} onCommit={(v) => commit(tr("Toleranz"), (d) => void (d.settings.manufacturingTolerance = v))} />
    </div>
  );
}

type Zone = BuildLayer["zone"];
const ZONES: { zone: Zone; label: string; newLabel: string; hint: string }[] = [
  { zone: "wall", label: tr("Wände"), newLabel: tr("Wandverkleidung"), hint: tr("Sichtbare Wandfläche (Filz, Profilholz, Akustik …)") },
  { zone: "ceiling", label: tr("Decke"), newLabel: tr("Deckenverkleidung"), hint: tr("Sichtbare Deckenfläche (Akustik-Lamellen, Filz, Holz …)") },
  { zone: "floor", label: tr("Boden"), newLabel: tr("Bodenbelag"), hint: tr("Oberster Bodenbelag (Vinyl, Kork, Teppich …)") },
  { zone: "wheelarch", label: tr("Radkästen"), newLabel: tr("Radkastenverkleidung"), hint: tr("Verkleidung der Radkästen") },
];

/** Wall build-up presets (complete cladding with insulation, panels, felt and fasteners). */
function WallPresetBox() {
  const [panelMaterial, setPanel] = useState<InlayPanelMaterial>("birch");
  const [fixing, setFixing] = useState<InlayFixing>("rivnut");
  return (
    <div className="wall-preset" data-testid="wall-preset">
      <b>{tr("Wandaufbau-Preset: Filz + Holzeinlagen")}</b>
      <p className="hint">{tr("Vertiefungen zwischen den Sicken bleiben (mehr Innenbreite). Alubutyl punktuell, Armaflex 19 mm in den Feldern und 6 mm auf schmalen Bereichen, Holzeinlagen 4 mm, Säulen und Radkästen mit grauem 4-Wege-Stretchfilz, unten abnehmbare Serviceblenden mit Lüftungsgitter.")}</p>
      <div className="mat-current-row" role="group" aria-label={tr("Sichtpaneele")}>
        <span className="field-label">{tr("Paneele")}</span>
        {(
          [
            ["birch", "Birke Multiplex 4 mm"],
            ["poplar", "Pappel 4 mm (leichter)"],
          ] as const
        ).map(([k, l]) => (
          <button key={k} className={`small ${panelMaterial === k ? "active" : ""}`} onClick={() => setPanel(k)} data-testid={`wall-preset-panel-${k}`}>
            {tr(l)}
          </button>
        ))}
      </div>
      <div className="mat-current-row" role="group" aria-label={tr("Befestigung")}>
        <span className="field-label">{tr("Befestigung")}</span>
        {(
          [
            ["rivnut", "M4-Einnietmuttern"],
            ["uclip", "U-Clips"],
          ] as const
        ).map(([k, l]) => (
          <button key={k} className={`small ${fixing === k ? "active" : ""}`} onClick={() => setFixing(k)} data-testid={`wall-preset-fix-${k}`}>
            {tr(l)}
          </button>
        ))}
      </div>
      <button className="primary" onClick={() => actions.applyFeltInlayCladding({ panelMaterial, fixing })} data-testid="wall-preset-apply">
        {tr("Wandverkleidung anlegen")}
      </button>
    </div>
  );
}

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
    commit(tr("{0}: Material", tr(z.label)), (d) => {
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
      <div className="seg" role="tablist" aria-label={tr("Fläche")}>
        {ZONES.map((x) => {
          const li = surfaceIdx(layers, x.zone);
          const cp = x.zone === "ceiling" && li < 0 ? nodes.find(isCeilingPart) : undefined;
          const m = li >= 0 && layers[li]!.enabled ? matOf(layers[li]!.materialId) : cp && cp.type === "part" ? matOf(cp.materialId) : undefined;
          return (
            <button key={x.zone} className={`seg-btn ${zone === x.zone ? "active" : ""}`} onClick={() => setZone(x.zone)} data-testid={`mat-zone-${x.zone}`} title={m ? m.name : tr("noch keine Oberfläche")}>
              <MaterialSwatch mat={m} size={26} />
              <span>{tr(x.label)}</span>
            </button>
          );
        })}
      </div>
      <div className="mat-current">
        <MaterialSwatch mat={useParts || layer?.enabled ? mat : undefined} size={44} />
        <div>
          <b>{tr(z.label)}</b>
          <div className="hint">
            {useParts ? tr("{0} · {1} Deckenlamellen (Bauteile)", mat?.name ?? "—", ceilingParts.length) : layer?.enabled && mat ? mat.name : layer ? tr("{0} (Schicht ausgeschaltet)", mat?.name ?? "—") : tr("noch keine Oberfläche – Material wählen legt sie an")}
          </div>
          {layer && !useParts && (
            <div className="mat-current-row">
              <label className="chk">
                <input type="checkbox" checked={layer.enabled} onChange={() => commit(tr("Schicht"), (d) => void (d.layers[idx]!.enabled = !d.layers[idx]!.enabled))} data-testid="mat-surface-enabled" />
                <span>anzeigen</span>
              </label>
              <NumberField label={tr("Stärke")} value={layer.thickness} min={0} max={200} onCommit={(v) => commit(tr("Schichtstärke"), (d) => void (d.layers[idx]!.thickness = v))} />
            </div>
          )}
          {layer && zone === "wall" && (
            <div className="mat-split">
              <label className="chk">
                <input
                  type="checkbox"
                  checked={!!layer.upperMaterialId}
                  onChange={() =>
                    commit(tr("Wand: zwei Materialien"), (d) => {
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
                <span>{tr("Zwei Materialien (unten / oben)")}</span>
              </label>
              {layer.upperMaterialId && (
                <>
                  <NumberField label={tr("Trennhöhe über Boden")} value={layer.splitHeight ?? 750} min={50} max={2000} onCommit={(v) => commit(tr("Trennhöhe"), (d) => void (d.layers[idx]!.splitHeight = v))} testId="mat-wall-split" />
                  <div className="mat-parts" role="group" aria-label={tr("Bereich wählen")}>
                    {(
                      [
                        ["upper", "Oben", layer.upperMaterialId],
                        ["lower", "Unten", layer.materialId],
                      ] as const
                    ).map(([k, l, id]) => (
                      <button key={k} className={`mat-part ${part === k ? "active" : ""}`} onClick={() => setPart(k)} data-testid={`mat-part-${k}`} title={tr("{0}: Material in der Liste unten wählen", l)}>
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
            <div className="mat-current-row mat-dir" role="group" aria-label={tr("Verlegerichtung")}>
              <span className="field-label">{tr("Verlegung")}</span>
              {(
                [
                  ["length", "↕ längs"],
                  ["cross", "↔ quer"],
                ] as const
              ).map(([k, l]) => (
                <button
                  key={k}
                  className={`small ${(layer.direction ?? "cross") === k ? "active" : ""}`}
                  title={k === "length" ? tr("Dielen/Lamellen in Fahrtrichtung verlegen") : tr("Dielen/Lamellen quer zur Fahrtrichtung verlegen")}
                  onClick={() => commit(tr("Verlegerichtung"), (d) => void (d.layers[idx]!.direction = k))}
                  data-testid={`mat-dir-${k}`}
                >
                  {tr(l)}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {zone === "wall" && <WallPresetBox />}
      <p className="hint">{tr("{0}. Dämmung und weitere Schichten stellst du im Reiter „Ausbau“ ein.", z.hint)}</p>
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
  const extra = tab === "tree" ? tr("Projekt") : tab === "vehicle" ? tr("Fahrzeug") : null;
  return (
    <aside className="side left">
      <div className="tabs">
        {tabs.map(([k, l]) => (
          <button key={k} className={tab === k ? "active" : ""} onClick={() => setUi({ leftTab: k })} data-testid={`tab-${k}`}>
            {tr(l)}
          </button>
        ))}
      </div>
      {extra && (
        <div className="side-head">
          <b>{extra}</b>
          <button className="small" title={tr("Schließen (zurück zur Bibliothek)")} onClick={() => setUi({ leftTab: "library" })} data-testid="side-close">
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
