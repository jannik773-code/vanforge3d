import { useState } from "react";
import { generateCabinet } from "../core/generators";
import type { CabinetParams, FrontStyle, HandleStyle, PartNode, SceneNode, SlideType, Vec3 } from "../core/model";
import { addCabinet, findNode, regenerate } from "../core/project";
import { DRAWER_STARTERS, HANDLE_STYLES, SLIDE_LENGTHS, SLIDE_TYPES, findTemplate, useDrawerTemplates } from "../core/drawerTemplates";
import { useStore } from "../state/store";
import { useVehicle } from "../state/derived";
import { Modal } from "./Dialogs";
import { NumberField, fmtNum } from "./NumberField";
import { MaterialPicker } from "./MaterialPicker";
import { tr } from "../core/i18n";

type Place = "left" | "right" | "rear" | "center";

/** "1:1:2" / "1 1 2" / "100;100;200" -> [1,1,2]; leer = gleich hoch */
export function parseRatios(text: string): number[] | null {
  const parts = text
    .split(/[:;/\s]+/)
    .map((s) => s.trim().replace(",", "."))
    .filter(Boolean)
    .map(Number);
  if (parts.length === 0) return null;
  return parts.every((v) => Number.isFinite(v) && v > 0) ? parts : null;
}

function placement(place: Place, p: CabinetParams, usable: { clearWidthMax: number; finishedFloorZ: number } | undefined): { position: Vec3; rotationZ: number } {
  const W = usable?.clearWidthMax ?? 1630;
  const floor = usable?.finishedFloorZ ?? 0;
  const wall = W / 2 - 10;
  // Front zur Fahrzeugmitte (Wand links/rechts) bzw. zur Hecktür (Heck); aufliegende Fronten ragen um die Frontstärke vor
  const lead = p.frontStyle === "overlay" ? p.frontThickness : 0;
  if (place === "left") return { position: { x: -wall + p.depth, y: 1250, z: floor }, rotationZ: 90 };
  if (place === "right") return { position: { x: wall - p.depth, y: 1250 + p.width, z: floor }, rotationZ: -90 };
  if (place === "rear") return { position: { x: -p.width / 2, y: 80 + lead, z: floor }, rotationZ: 0 };
  return { position: { x: -p.width / 2, y: 900, z: floor }, rotationZ: 0 };
}

/** Schematische Vorschau: Frontansicht (X/Z) und Seitenansicht (Y/Z) mit ausgezogenem Zustand. */
function Preview({ p, name }: { p: CabinetParams; name: string }) {
  const gen = generateCabinet({ id: "pv", name }, p, () => "");
  const parts = gen.children.filter((c): c is PartNode => c.type === "part");
  const isDrawer = (n: SceneNode) => n.parentId !== "pv";
  const fill = (n: PartNode) => (n.category === "hardware" ? "#9aa3ad" : n.role === "front" ? "#d6b27c" : isDrawer(n) ? "#efdcb8" : "#e6cfa6");
  const stroke = (n: PartNode) => (n.category === "hardware" ? "#5c636b" : "#8a6d45");
  const pad = 60;
  const minY = Math.min(0, ...parts.map((n) => n.transform.position.y)) - p.extension;
  // Frontansicht: x -> rechts, z -> oben
  const fw = p.width + 2 * pad;
  const fh = p.height + 2 * pad;
  const front = [...parts].sort((a, b) => (a.role === "front" ? 1 : 0) - (b.role === "front" ? 1 : 0) || (a.category === "hardware" ? 1 : 0) - (b.category === "hardware" ? 1 : 0));
  // Seitenansicht: Front links (y=0), Auszug nach links (negativ)
  const sw = p.depth - minY + 2 * pad;
  const firstDrawer = gen.children.find((c) => c.type === "group");
  const moving = (n: PartNode) => firstDrawer && n.parentId === firstDrawer.id;
  return (
    <div className="dz-preview" data-testid="dz-preview">
      <div>
        <div className="dz-cap">{tr("Frontansicht")}</div>
        <svg viewBox={`${-pad} ${-pad} ${fw} ${fh}`} preserveAspectRatio={"xMidYMid meet"}>
          {front.map((n) => (
            <rect key={n.id} x={n.transform.position.x} y={p.height - n.transform.position.z - n.size.z} width={n.size.x} height={n.size.z} fill={fill(n)} stroke={stroke(n)} strokeWidth={Math.max(1, p.width / 260)} />
          ))}
          <text x={p.width / 2} y={p.height + pad * 0.75} textAnchor="middle" className="dz-dim" fontSize={Math.max(12, p.width / 22)}>
            {fmtNum(p.width)} mm
          </text>
        </svg>
      </div>
      <div>
        <div className="dz-cap">{tr("Seite, Schublade 1 ausgezogen ({0} mm)", fmtNum(p.extension))}</div>
        <svg viewBox={`${minY - pad} ${-pad} ${sw} ${fh}`} preserveAspectRatio={"xMidYMid meet"}>
          {parts
            .filter((n) => n.role !== "side-left" && n.role !== "side-right" && !n.role?.startsWith("divider"))
            .map((n) => {
              const dy = moving(n) ? -p.extension : 0;
              return (
                <rect
                  key={n.id}
                  x={n.transform.position.y + dy}
                  y={p.height - n.transform.position.z - n.size.z}
                  width={n.size.y}
                  height={n.size.z}
                  fill={fill(n)}
                  stroke={stroke(n)}
                  strokeWidth={Math.max(1, sw / 300)}
                  opacity={!moving(n) && isDrawer(n) ? 0.35 : 1}
                />
              );
            })}
          <rect x={0} y={0} width={p.depth} height={p.height} fill="none" stroke="#8a6d45" strokeDasharray="12 8" strokeWidth={Math.max(1, sw / 300)} />
          <text x={(minY + p.depth) / 2} y={p.height + pad * 0.75} textAnchor="middle" className="dz-dim" fontSize={Math.max(12, sw / 26)}>
            {tr("Tiefe {0} · Schiene {1} mm", fmtNum(p.depth), fmtNum(gen.derived.slideLength))}
          </text>
        </svg>
      </div>
    </div>
  );
}

function Seg<T extends string | number>({ value, options, onChange, testId }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void; testId?: string }) {
  return (
    <div className="seg" role="radiogroup" data-testid={testId}>
      {options.map((o) => (
        <button key={String(o.v)} className={o.v === value ? "active" : ""} onClick={() => onChange(o.v)} role="radio" aria-checked={o.v === value} data-testid={testId ? `${testId}-${o.v}` : undefined}>
          {tr(o.label)}
        </button>
      ))}
    </div>
  );
}

/**
 * Auszug-Editor: eigene Auszüge/Schubladen zusammenstellen – einzeln, nebeneinander, übereinander (frei aufgeteilt),
 * Front eingelegt/aufliegend, Griff, Führung, Schienen- und Auszugslänge, Material. Ergebnis wird als parametrisches
 * Möbel eingefügt (bleibt im Eigenschaften-Panel änderbar) und kann als Vorlage unter „Meine Auszüge“ gespeichert werden.
 */
export function DrawerEditor() {
  const setUi = useStore((s) => s.setUi);
  const materials = useStore((s) => s.project.materials);
  const targetId = useStore((s) => s.ui.drawerEditorTarget);
  const templateId = useStore((s) => s.ui.drawerEditorTemplate);
  const usable = useVehicle().geometry?.usable;
  const saveTemplate = useDrawerTemplates((s) => s.save);
  const target = useStore((s) => (targetId ? findNode(s.project, targetId) : undefined));
  const editing = target?.type === "group" && target.generator ? target : undefined;
  const tpl = findTemplate(templateId);
  const initial = editing ? { name: editing.name, params: editing.generator! } : tpl ? { name: tpl.name, params: tpl.params } : DRAWER_STARTERS[0]!;
  const [name, setName] = useState(initial.name);
  const [p, setP] = useState<CabinetParams>(() => structuredClone(initial.params));
  const [ratioText, setRatioText] = useState((initial.params.drawerRatios ?? []).join(":"));
  const [place, setPlace] = useState<Place>("rear");
  const [starter, setStarter] = useState<string | null>(editing || tpl ? null : DRAWER_STARTERS[0]!.id);
  const up = (patch: Partial<CabinetParams>) => setP((cur) => ({ ...cur, ...patch }));
  const gen = generateCabinet({ id: "pv", name }, p, () => "");
  const hasError = gen.issues.some((i) => i.level === "error");
  const close = () => setUi({ dialog: null, drawerEditorTarget: null, drawerEditorTemplate: null });
  const rows = p.drawerCount;
  const cols = p.drawerColumns ?? 1;
  const ratiosOk = !p.drawerRatios || p.drawerRatios.length === rows;

  const pickStarter = (id: string) => {
    const s = DRAWER_STARTERS.find((x) => x.id === id)!;
    setStarter(id);
    setName(s.name);
    setP(structuredClone(s.params));
    setRatioText((s.params.drawerRatios ?? []).join(":"));
    if (id === "rear" || id === "underbed") setPlace("rear");
  };
  const setRatios = (text: string) => {
    setRatioText(text);
    const r = parseRatios(text);
    setP((cur) => {
      const next = { ...cur };
      if (r) next.drawerRatios = r;
      else delete next.drawerRatios;
      return next;
    });
  };
  const setRows = (v: number) => {
    const n = Math.round(v);
    setP((cur) => {
      const next = { ...cur, drawerCount: n };
      delete next.drawerRatios;
      return next;
    });
    setRatioText("");
  };
  const setSlide = (id: SlideType) => up({ slideType: id, runnerClearance: SLIDE_TYPES.find((s) => s.id === id)!.clearance });

  const insert = () => {
    let id = "";
    if (editing) {
      useStore.getState().commit(tr("Auszug bearbeiten"), (d) => {
        const g = findNode(d, editing.id);
        if (!g || g.type !== "group" || !g.generator) return;
        g.generator = structuredClone(p);
        g.name = name;
        const err = regenerate(d, g.id).find((i) => i.level === "error");
        if (err) throw new Error(err.message);
      });
      id = editing.id;
    } else {
      const pl = placement(place, p, usable);
      useStore.getState().commit(tr("Auszug einfügen"), (d) => {
        id = addCabinet(d, p, { name, position: pl.position, rotationZ: pl.rotationZ }).id;
      });
    }
    if (id) useStore.getState().select([id]);
    close();
  };
  const saveAsTemplate = () => {
    const t = saveTemplate(name, p);
    useStore.getState().toast("success", tr("Vorlage „{0}“ unter „Meine Auszüge“ in der Bibliothek gespeichert.", tr(t.name)));
  };

  const slideInfo = SLIDE_TYPES.find((s) => s.id === p.slideType) ?? SLIDE_TYPES[0]!;
  const full = Math.round(gen.derived.drawerBoxDepth + (p.frontStyle === "overlay" ? 0 : p.frontThickness));
  return (
    <Modal title={editing ? tr("Auszug bearbeiten – {0}", tr(editing.name)) : tr("Auszug-Editor")} onClose={close} wide>
      {!editing && (
        <div className="dz-starters">
          <span className="field-label">{tr("Start mit")}</span>
          {DRAWER_STARTERS.map((s) => (
            <button key={s.id} className={`type-card ${starter === s.id ? "active-card" : ""}`} onClick={() => pickStarter(s.id)} data-testid={`dz-start-${s.id}`}>
              {tr(s.label)}
            </button>
          ))}
        </div>
      )}
      <div className="dz-grid">
        <div>
          <label className="field">
            <span className="field-label">{tr("Bezeichnung")}</span>
            <input className="text" value={name} onChange={(e) => setName(e.target.value)} data-testid="dz-name" />
          </label>
          <h4>{tr("Außenmaße")}</h4>
          <NumberField label={tr("Breite")} value={p.width} min={100} onCommit={(v) => up({ width: v })} testId="dz-width" />
          <NumberField label={tr("Tiefe")} value={p.depth} min={100} onCommit={(v) => up({ depth: v })} testId="dz-depth" />
          <NumberField label={tr("Höhe")} value={p.height} min={60} onCommit={(v) => up({ height: v })} testId="dz-height" />
          <NumberField label={tr("Plattenstärke")} value={p.thickness} min={3} max={50} onCommit={(v) => up({ thickness: v })} />
          <label className="field">
            <span className="field-label">{tr("Material Korpus")}</span>
            <MaterialPicker materials={materials} value={p.materialId} onChange={(id) => up({ materialId: id })} />
          </label>
          <label className="chk dz-chk">
            <input type="checkbox" checked={p.topPanel !== false} onChange={(e) => up({ topPanel: e.target.checked })} data-testid="dz-top" />
            {tr("Mit Deckel (aus z. B. unter einer Bettplatte)")}
          </label>

          <h4>{tr("Aufteilung")}</h4>
          <NumberField label={tr("Übereinander")} unit={tr("Stk")} value={rows} min={1} max={8} onCommit={setRows} testId="dz-rows" />
          <div className="field">
            <span className="field-label">{tr("Nebeneinander")}</span>
            <Seg value={cols} options={[1, 2, 3].map((v) => ({ v, label: String(v) }))} onChange={(v) => up({ drawerColumns: v })} testId="dz-cols" />
          </div>
          {rows > 1 && (
            <label className="field" title={tr("Höhenverhältnis der Reihen von oben nach unten, z. B. 1:1:2 = unten doppelt so hoch")}>
              <span className="field-label">{tr("Höhen von oben")}</span>
              <input className={`text ${ratiosOk ? "" : "invalid"}`} value={ratioText} placeholder={Array.from({ length: rows }, () => "1").join(":")} onChange={(e) => setRatios(e.target.value)} data-testid="dz-ratios" />
            </label>
          )}
          {rows > 1 && !ratiosOk && <div className="issue warning">{tr("Bitte {0} Werte angeben (z. B.", rows)} {Array.from({ length: rows }, (_, i) => (i === rows - 1 ? 2 : 1)).join(":")}{tr(") – sonst werden alle Reihen gleich hoch.")}</div>}
        </div>

        <div>
          <h4>{tr("Front & Griff")}</h4>
          <div className="field">
            <span className="field-label">{tr("Front")}</span>
            <Seg<FrontStyle>
              value={p.frontStyle ?? "inset"}
              options={[
                { v: "inset", label: tr("eingelegt") },
                { v: "overlay", label: tr("aufliegend") },
              ]}
              onChange={(v) => up({ frontStyle: v })}
              testId="dz-front"
            />
          </div>
          <label className="field">
            <span className="field-label">{tr("Griff")}</span>
            <select value={p.handleStyle ?? "bar"} onChange={(e) => up({ handleStyle: e.target.value as HandleStyle })} data-testid="dz-handle">
              {HANDLE_STYLES.map((h) => (
                <option key={h.id} value={h.id}>
                  {tr(h.label)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">{tr("Material Front")}</span>
            <MaterialPicker materials={materials} value={p.frontMaterialId ?? p.materialId} onChange={(id) => up({ frontMaterialId: id })} />
          </label>
          <NumberField label={tr("Frontstärke")} value={p.frontThickness} min={3} max={40} onCommit={(v) => up({ frontThickness: v })} />
          <NumberField label={tr("Fuge")} value={p.frontGap} min={0} max={20} step={0.5} onCommit={(v) => up({ frontGap: v })} />

          <h4>{tr("Führung & Auszug")}</h4>
          <label className="field">
            <span className="field-label">{tr("Führung")}</span>
            <select value={p.slideType} onChange={(e) => setSlide(e.target.value as SlideType)} data-testid="dz-slide">
              {SLIDE_TYPES.map((s) => (
                <option key={s.id} value={s.id}>
                  {tr(s.label)}
                </option>
              ))}
            </select>
          </label>
          <p className="hint">{tr("{0} Richtwerte – bitte mit dem Datenblatt deiner Führung abgleichen.", slideInfo.hint)}</p>
          <NumberField label={tr("Einbauluft je Seite")} value={p.runnerClearance} min={0} max={50} step={0.5} onCommit={(v) => up({ runnerClearance: v })} />
          <label className="field">
            <span className="field-label">{tr("Schienenlänge")}</span>
            <select value={p.slideLength ?? 0} onChange={(e) => up({ slideLength: Number(e.target.value) })} data-testid="dz-slide-length">
              <option value={0}>{tr("automatisch (= Kastentiefe)")}</option>
              {SLIDE_LENGTHS.filter((l) => l <= gen.derived.innerDepth).map((l) => (
                <option key={l} value={l}>
                  {l} mm
                </option>
              ))}
            </select>
          </label>
          <NumberField label={tr("Auszugslänge")} value={p.extension} min={0} max={2000} onCommit={(v) => up({ extension: v })} testId="dz-extension" />
          <div className="presets">
            <button onClick={() => up({ extension: full })} title={tr("Vollauszug: Kasten komplett zugänglich")}>
              {tr("Vollauszug")}
            </button>
            <button onClick={() => up({ extension: Math.round(full * 0.75) })} title={tr("Teilauszug ca. 3/4")}>
              ¾
            </button>
            <button onClick={() => up({ extension: Math.round(full * 0.5) })}>½</button>
          </div>
        </div>

        <div>
          <h4>{tr("Schubladenkasten")}</h4>
          <NumberField label={tr("Kastentiefe")} value={p.drawerDepth} min={50} onCommit={(v) => up({ drawerDepth: v })} testId="dz-box-depth" />
          <NumberField label={tr("Kastenhöhe (0 = auto)")} value={p.drawerBoxHeight} min={0} onCommit={(v) => up({ drawerBoxHeight: v })} />
          <NumberField label={tr("Zargenstärke")} value={p.drawerSideThickness} min={3} max={30} onCommit={(v) => up({ drawerSideThickness: v })} />
          <NumberField label={tr("Bodenstärke")} value={p.drawerBottomThickness} min={3} max={30} onCommit={(v) => up({ drawerBottomThickness: v })} />
          <label className="field">
            <span className="field-label">{tr("Material Kasten")}</span>
            <MaterialPicker materials={materials} value={p.drawerMaterialId} onChange={(id) => up({ drawerMaterialId: id })} />
          </label>
          {!editing && (
            <label className="field">
              <span className="field-label">{tr("Platzierung")}</span>
              <select value={place} onChange={(e) => setPlace(e.target.value as Place)} data-testid="dz-place">
                <option value="rear">{tr("Am Heck, Front zur Hecktür")}</option>
                <option value="left">{tr("An linker Wand, Front zur Mitte")}</option>
                <option value="right">{tr("An rechter Wand, Front zur Mitte")}</option>
                <option value="center">{tr("Fahrzeugmitte")}</option>
              </select>
            </label>
          )}
          <div className="derived" data-testid="dz-derived">
            {tr("{0} Schublade{1} · Kasten {2} × {3} × {4} mm {5}", gen.derived.drawerTotal, gen.derived.drawerTotal === 1 ? "" : "n", fmtNum(gen.derived.drawerBoxWidth), fmtNum(gen.derived.drawerBoxDepth), fmtNum(gen.derived.drawerBoxHeight), rows > 1 ? " (unten)" : "")}
            <br />
            {tr("Innenmaß {0} × {1} × {2} mm", fmtNum(gen.derived.innerWidth), fmtNum(gen.derived.innerDepth), fmtNum(gen.derived.innerHeight))}
          </div>
          {gen.issues.map((i) => (
            <div key={i.message} className={`issue ${i.level}`}>
              {i.message}
            </div>
          ))}
        </div>
      </div>
      <Preview p={p} name={name} />
      <div className="modal-foot">
        <button onClick={saveAsTemplate} disabled={hasError || !name.trim()} title={tr("Unter „Meine Auszüge“ in der Bibliothek speichern – in jedem Projekt wiederverwendbar")} data-testid="dz-save-template">
          {tr("Als Vorlage speichern")}
        </button>
        <span className="grow" />
        <button onClick={close}>{tr("Abbrechen")}</button>
        <button className="primary" disabled={hasError || !name.trim()} onClick={insert} data-testid="dz-insert">
          {editing ? tr("Übernehmen") : tr("Einfügen")}
        </button>
      </div>
    </Modal>
  );
}
