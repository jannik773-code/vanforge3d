import { generateCabinet } from "../core/generators";
import { furnitureType, generateFurniture } from "../core/furnitureKit";
import { ARMAFLEX_THICKNESSES, PANEL_THICKNESS_PRESETS } from "../core/materials";
import { GLUE_LABEL, type GlueSurface } from "../core/glue";
import type { Axis, CabinetParams, GroupNode, PartNode, Project, SceneNode, Transform } from "../core/model";
import { fastenerAnchor, findNode, regenerate, resizePart } from "../core/project";
import { describeCut } from "../core/panelCut";
import { CutPreview } from "./CutEditor";
import { FASTENERS, FASTENER_KIND_LABEL, FINISH_LABEL, fastenerGrams, findFastener, type FastenerKind } from "../core/fasteners";
import { Matrix4, Vector3 } from "three";
import { useState } from "react";
import { canBeFlap, flapInfo, flapsOf } from "../core/flaps";
import { FLAP_ANGLE, type FlapDirection } from "../core/flapJoint";
import { useAnalysis } from "../state/derived";
import { BodyClearance } from "./BodyClearance";
import { useStore } from "../state/store";
import { NumberField, fmtNum } from "./NumberField";
import { actions, isGenerated } from "./actions";
import type { CollisionIssue, MotionResult } from "../core/analysis";
import { descendantIds, indexNodes, transformToMatrix, worldMatrix } from "../core/transforms";
import { findProduct, productLabel } from "../core/products";
import { useDrawerTemplates } from "../core/drawerTemplates";
import { MaterialPicker } from "./MaterialPicker";
import { tr } from "../core/i18n";

const STATUS_TEXT: Record<string, string> = { BESTAETIGT: tr("BESTÄTIGT"), GEMESSEN: "GEMESSEN", ABGELEITET: "ABGELEITET", GESCHAETZT: tr("GESCHÄTZT"), UNBEKANNT: "UNBEKANNT" };

function ProductInfo({ id, size }: { id: string; size: { x: number; y: number; z: number } }) {
  const pr = findProduct(id)!;
  const changed = pr.size.x !== size.x || pr.size.y !== size.y || pr.size.z !== size.z;
  return (
    <div className="derived product-info" data-testid="product-info">
      <div className="kv">
        <b>
          {tr("Kaufteil: {0}", productLabel(pr))}
        </b>
        <span className={`badge st-${pr.status}`}>{STATUS_TEXT[pr.status]}</span>
      </div>
      <div>
        {tr("{0} · {1} kg{2}", pr.spec, String(pr.weightKg).replace(".", ","), pr.sku ? tr(" · Art.-Nr. {0}", pr.sku) : "")}
      </div>
      <div className="meas-meta">
        <span className="src">{tr("Quelle: {0}", pr.source)}</span>
        <span className="url">{pr.sourceUrl}</span>
        {pr.note && <span>{pr.note}</span>}
        {changed && <span className="st-warn">{tr("Maße weichen von der Herstellerangabe ab ({0} × {1} × {2} mm).", pr.size.x, pr.size.y, pr.size.z)}</span>}
        <span>{tr("Lüftungsabstände laut Bedienungsanleitung zusätzlich einplanen.")}</span>
      </div>
    </div>
  );
}

/** Gesetzte Schraube/Niete: Typ tauschen, Lage auf der Fläche, Reihe erzeugen */
function FastenerEditor({ node, project }: { node: PartNode; project: Project }) {
  const f = findFastener(node.fastenerId)!;
  const [count, setCount] = useState(4);
  const [spacing, setSpacing] = useState(100);
  const kinds = [...new Set(FASTENERS.map((x) => x.kind))] as FastenerKind[];
  const anchor = fastenerAnchor(node);
  const parent = node.parentId ? findNode(project, node.parentId) : undefined;
  // Welche Fahrzeugachse entspricht ungefähr den beiden Richtungen in der Fläche?
  const dirLabel = (dir: "u" | "v") => {
    const index = indexNodes(project.nodes);
    const m = worldMatrix(node.id, index);
    const v = new Vector3(dir === "u" ? 1 : 0, dir === "v" ? 1 : 0, 0).transformDirection(m);
    const a = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)];
    const i = a.indexOf(Math.max(...a));
    const sign = [v.x, v.y, v.z][i]! >= 0;
    return ["X (" + (sign ? tr("nach rechts") : tr("nach links")) + ")", "Y (" + (sign ? tr("nach vorne") : tr("nach hinten")) + ")", "Z (" + (sign ? tr("nach oben") : tr("nach unten")) + ")"][i]!;
  };
  const move = (dx: number, dy: number) =>
    useStore.getState().commit(tr("Befestiger verschieben"), (d) => {
      const n = findNode(d, node.id);
      if (!n || n.type !== "part") return;
      const m = transformToMatrix(n.transform);
      const v = new Vector3(dx, dy, 0).transformDirection(m).multiplyScalar(Math.hypot(dx, dy));
      n.transform.position = { x: n.transform.position.x + v.x, y: n.transform.position.y + v.y, z: n.transform.position.z + v.z };
    });
  const index = indexNodes(project.nodes);
  const world = anchor ? new Vector3(anchor.at.x, anchor.at.y, anchor.at.z).applyMatrix4(node.parentId ? worldMatrix(node.parentId, index) : new Matrix4()) : null;
  return (
    <section data-testid="fastener-editor">
      <div className="kv">
        <span>{tr("Bauteilnummer")}</span>
        <b data-testid="part-no">{node.partNo}</b>
      </div>
      <label className="field">
        <span className="field-label">{tr("Befestiger")}</span>
        <select value={f.id} disabled={node.locked} onChange={(e) => actions.changeFastenerType(node.id, e.target.value)} data-testid="fastener-select">
          {kinds.map((k) => (
            <optgroup key={k} label={FASTENER_KIND_LABEL[k]}>
              {FASTENERS.filter((x) => x.kind === k).map((x) => (
                <option key={x.id} value={x.id}>
                  {tr(x.label)} ({FINISH_LABEL[x.finish]})
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <div className="derived product-info" data-testid="fastener-info">
        <div className="kv">
          <b>{f.norm}</b>
          <span className={`badge st-${f.status}`}>{STATUS_TEXT[f.status]}</span>
        </div>
        <div>
          {tr("{0} · Ø {1} mm{2} · Kopf Ø {3} mm · {4} g", FINISH_LABEL[f.finish], fmtNum(f.d, 1), f.length ? ` × ${fmtNum(f.length, 1)} mm` : "", fmtNum(f.headD, 1), fmtNum(fastenerGrams(f), 2))}
        </div>
        <div className="meas-meta">
          {f.drill && <span>{tr("Bohrung Ø {0} mm", fmtNum(f.drill, 1))}</span>}
          {f.grip && <span>{f.grip}</span>}
          <span>{tr("Verwendung: {0}", f.use)}</span>
          <span>
            {tr("Richtpreis ca. {0} €/Stück (Packung {1} Stück, GESCHÄTZT). Maße nach Norm (ABGELEITET).", fmtNum(f.priceEach, 2), f.pack)}
          </span>
        </div>
      </div>
      <div className="kv">
        <span>{tr("Sitzt auf")}</span>
        <b>{parent ? parent.name : tr("Karosserie")}</b>
      </div>
      {world && (
        <div className="kv">
          <span>{tr("Lage (Fahrzeug)")}</span>
          <b data-testid="fastener-pos">
            X {fmtNum(world.x, 1)} · Y {fmtNum(world.y, 1)} · Z {fmtNum(world.z, 1)}
          </b>
        </div>
      )}
      {!node.locked && (
        <>
          <h4>{tr("Auf der Fläche verschieben (mm)")}</h4>
          <div className="presets">
            {([["u", 1, 0], ["u", -1, 0], ["v", 0, 1], ["v", 0, -1]] as const).map(([d, dx, dy]) => (
              <button key={`${d}${dx}${dy}`} onClick={() => move(dx * 10, dy * 10)} title={tr("10 mm entlang {0}{1}", dirLabel(d), dx + dy < 0 ? tr(" zurück") : "")}>
                {d === "u" ? (dx > 0 ? "→" : "←") : dy > 0 ? "↑" : "↓"} 10
              </button>
            ))}
          </div>
          <p className="hint">{tr("→/← verschiebt entlang {0}, ↑/↓ entlang {1}. Neu setzen geht schneller: Typ in der Bibliothek wählen und auf die Fläche klicken.", dirLabel("u"), dirLabel("v"))}</p>
          <h4>{tr("Reihe setzen")}</h4>
          <div className="grid3">
            <NumberField label={tr("Anzahl")} value={count} min={2} step={1} onCommit={(v) => setCount(Math.max(2, Math.round(v)))} testId="row-count" />
            <NumberField label={tr("Abstand")} value={spacing} min={1} step={10} onCommit={(v) => setSpacing(v)} testId="row-spacing" />
          </div>
          <div className="presets">
            <button onClick={() => actions.fastenerRow(node.id, count, spacing, "u")} data-testid="row-u">
              {tr("Reihe entlang {0}", dirLabel("u"))}
            </button>
            <button onClick={() => actions.fastenerRow(node.id, count, -spacing, "u")}>{tr("Gegenrichtung")}</button>
          </div>
          <div className="presets">
            <button onClick={() => actions.fastenerRow(node.id, count, spacing, "v")} data-testid="row-v">
              {tr("Reihe entlang {0}", dirLabel("v"))}
            </button>
            <button onClick={() => actions.fastenerRow(node.id, count, -spacing, "v")}>{tr("Gegenrichtung")}</button>
          </div>
        </>
      )}
    </section>
  );
}

function TransformEditor({ node, expert }: { node: SceneNode; expert: boolean }) {
  const commit = useStore((s) => s.commit);
  const set = (fn: (t: Transform) => void) =>
    commit(tr("Transformation"), (d) => {
      const n = findNode(d, node.id);
      if (n) fn(n.transform);
    });
  const t = node.transform;
  const dis = node.locked;
  return (
    <section>
      <h4>{tr("Position (Bezugsecke, mm)")}</h4>
      <div className="grid3">
        <NumberField label="X" value={t.position.x} onCommit={(v) => set((tt) => void (tt.position.x = v))} disabled={dis} testId="pos-x" />
        <NumberField label="Y" value={t.position.y} onCommit={(v) => set((tt) => void (tt.position.y = v))} disabled={dis} testId="pos-y" />
        <NumberField label="Z" value={t.position.z} onCommit={(v) => set((tt) => void (tt.position.z = v))} disabled={dis} testId="pos-z" />
      </div>
      <h4>{tr("Drehung (°)")}</h4>
      <div className="grid3">
        {expert && <NumberField label={tr("um X")} unit="°" value={t.rotation.x} onCommit={(v) => set((tt) => void (tt.rotation.x = v))} disabled={dis} />}
        {expert && <NumberField label={tr("um Y")} unit="°" value={t.rotation.y} onCommit={(v) => set((tt) => void (tt.rotation.y = v))} disabled={dis} />}
        <NumberField label={tr("um Z")} unit="°" value={t.rotation.z} step={15} onCommit={(v) => set((tt) => void (tt.rotation.z = v))} disabled={dis} testId="rot-z" />
      </div>
    </section>
  );
}

function PartEditor({ node, project, expert, generated }: { node: PartNode; project: Project; expert: boolean; generated: boolean }) {
  const commit = useStore((s) => s.commit);
  const upd = (fn: (n: PartNode) => void) =>
    commit(tr("Bauteil"), (d) => {
      const n = findNode(d, node.id);
      if (n && n.type === "part") fn(n);
    });
  const axes: Axis[] = ["x", "y", "z"];
  const label: Record<Axis, string> = { x: tr("Ausdehnung X"), y: tr("Ausdehnung Y"), z: tr("Ausdehnung Z") };
  const dis = node.locked || generated;
  return (
    <section>
      <div className="kv">
        <span>{tr("Bauteilnummer")}</span>
        <b data-testid="part-no">{node.partNo}</b>
      </div>
      {findProduct(node.productId) && <ProductInfo id={node.productId!} size={node.size} />}
      {generated && <p className="hint">{tr("Teil einer parametrischen Baugruppe – Maße werden über die Baugruppenparameter gesteuert.")}</p>}
      <h4>{tr("Maße")}</h4>
      {axes.map((a) => (
        <NumberField key={a} label={`${label[a]}${node.category === "panel" && a === node.thicknessAxis ? tr(" (Stärke)") : ""}`} value={node.size[a]} min={0.1} onCommit={(v) => upd((n) => resizePart(n, a, v))} disabled={dis} testId={`size-${a}`} />
      ))}
      {node.category === "panel" && !dis && (
        <div className="presets">
          {tr("Stärke:")}
          {(node.materialId.startsWith("armaflex") ? ARMAFLEX_THICKNESSES : PANEL_THICKNESS_PRESETS).map((t) => (
            <button key={t} className={node.size[node.thicknessAxis] === t ? "active" : ""} onClick={() => upd((n) => void (n.size[n.thicknessAxis] = t))}>
              {t}
            </button>
          ))}
        </div>
      )}
      {expert && node.category === "panel" && (
        <label className="field">
          <span className="field-label">{tr("Stärkenachse")}</span>
          <select value={node.thicknessAxis} disabled={dis} onChange={(e) =>
              upd((n) => {
                n.thicknessAxis = e.target.value as Axis;
                delete n.cut; // Plattenebene ändert sich – Zuschnitt passt nicht mehr
              })
            }>
            {axes.map((a) => (
              <option key={a} value={a}>
                {a.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        <span className="field-label">{tr("Material")}</span>
        <MaterialPicker materials={project.materials} value={node.materialId} disabled={node.locked} onChange={(id) => upd((n) => void (n.materialId = id))} testId="material" />
      </label>
      {node.category === "panel" && (
        <>
          <label className="field">
            <span className="field-label">{tr("Maserung")}</span>
            <select value={node.grain} disabled={node.locked} onChange={(e) => upd((n) => void (n.grain = e.target.value as PartNode["grain"]))}>
              <option value="length">{tr("längs")}</option>
              <option value="width">quer</option>
              <option value="none">ohne</option>
            </select>
          </label>
          {node.parentId === null && !node.productId && (
            <div className="glue-row" data-testid="glue-row">
              <span className="field-label">{node.mount === "body" ? tr("Klebt am Blech – neu ankleben:") : tr("Aufs Blech kleben:")}</span>
              <div className="presets">
                {(Object.keys(GLUE_LABEL) as GlueSurface[]).map((g) => (
                  <button key={g} disabled={node.locked} onClick={() => actions.glueSelection(g)} data-testid={`glue-${g}`} title={tr("Flächig an {0} legen", GLUE_LABEL[g])}>
                    {GLUE_LABEL[g].replace(" (von unten)", "")}
                  </button>
                ))}
                {node.mount === "body" && (
                  <button disabled={node.locked} onClick={() => upd((n) => void delete n.mount)} title={tr("Nicht mehr als angeklebt behandeln (Mindestabstand zur Karosserie gilt wieder)")}>
                    {tr("lösen")}
                  </button>
                )}
              </div>
            </div>
          )}
          <h4>{tr("Zuschnitt")}</h4>
          <div className="cut-row">
            <CutPreview node={node} />
            <div>
              <small data-testid="cut-desc">{describeCut(node.cut)}</small>
              <button onClick={() => useStore.getState().setUi({ dialog: "cut", cutEditorTarget: node.id })} disabled={dis} data-testid="cut-edit" title={tr("Kontur frei formen: Ecken, Radien, Schrägen, Ausklinkungen, Ausschnitte")}>
                {tr("✂ Zuschnitt bearbeiten…")}
              </button>
            </div>
          </div>
          <div className="edges">
            {tr("Kanten:")}
            {(["front", "back", "left", "right"] as const).map((k) => (
              <label key={k} className="chk">
                <input type="checkbox" checked={node.edges[k]} disabled={node.locked} onChange={() => upd((n) => void (n.edges[k] = !n.edges[k]))} />
                {tr({ front: "vorne", back: "hinten", left: "links", right: "rechts" }[k])}
              </label>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/** Kit furniture in the properties panel: key values and the way back into the workbench. */
function FurnitureSummary({ node }: { node: GroupNode }) {
  const setUi = useStore((s) => s.setUi);
  const materials = useStore((s) => s.project.materials);
  const res = generateFurniture(node, node.furniture!, () => "", { materials });
  return (
    <section data-testid="furniture-summary">
      <div className="presets cab-actions">
        <button disabled={node.locked} onClick={() => setUi({ dialog: "workbench", workbenchTarget: node.id, workbenchType: null })} data-testid="furniture-open-workbench">
          {tr("✎ In der Werkbank bearbeiten")}
        </button>
      </div>
      <div className="kv">
        <span>{tr("Außenmaß")}</span>
        <b>
          {fmtNum(res.envelope.x, 1)} × {fmtNum(res.envelope.y, 1)} × {fmtNum(res.envelope.z, 1)} mm
        </b>
      </div>
      {res.metrics.slice(0, 4).map((m) => (
        <div key={m.key} className="kv">
          <span>{m.label}</span>
          <b>{m.unit ? `${fmtNum(m.value, m.digits ?? 0)} ${m.unit}` : (m.hint ?? "")}</b>
        </div>
      ))}
      {res.issues
        .filter((i) => i.level !== "info")
        .map((i) => (
          <div key={i.message} className={`issue ${i.level}`}>
            {i.message}
          </div>
        ))}
    </section>
  );
}

function CabinetEditor({ node, expert }: { node: GroupNode; expert: boolean }) {
  const commit = useStore((s) => s.commit);
  const materials = useStore((s) => s.project.materials);
  const p = node.generator!;
  const upd = (patch: Partial<CabinetParams>) =>
    commit(tr("Möbelparameter"), (d) => {
      const g = findNode(d, node.id);
      if (!g || g.type !== "group" || !g.generator) return;
      Object.assign(g.generator, patch);
      const issues = regenerate(d, g.id);
      const err = issues.find((i) => i.level === "error");
      if (err) throw new Error(err.message);
    });
  const preview = generateCabinet(node, p, () => "");
  const dis = node.locked;
  const setUi = useStore((s) => s.setUi);
  const saveTemplate = useDrawerTemplates((s) => s.save);
  return (
    <section>
      <div className="presets cab-actions">
        <button disabled={dis} onClick={() => setUi({ dialog: "drawer", drawerEditorTarget: node.id, drawerEditorTemplate: null })} data-testid="cab-open-editor" title={tr("Alle Auszug-Optionen: nebeneinander/übereinander, Front, Griff, Führung, Schienenlänge")}>
          {tr("✎ Im Auszug-Editor bearbeiten")}
        </button>
        <button
          onClick={() => {
            const t = saveTemplate(node.name, p);
            useStore.getState().toast("success", tr("Vorlage „{0}“ unter „Meine Auszüge“ gespeichert.", tr(t.name)));
          }}
          data-testid="cab-save-template"
        >
          {tr("Als Vorlage speichern")}
        </button>
      </div>
      <h4>{tr("Außenmaße (fixiert)")}</h4>
      <NumberField label={tr("Breite")} value={p.width} min={50} onCommit={(v) => upd({ width: v })} disabled={dis} testId="cab-width" />
      <NumberField label={tr("Tiefe")} value={p.depth} min={50} onCommit={(v) => upd({ depth: v })} disabled={dis} testId="cab-depth" />
      <NumberField label={tr("Höhe")} value={p.height} min={50} onCommit={(v) => upd({ height: v })} disabled={dis} testId="cab-height" />
      <h4>{tr("Platten")}</h4>
      <NumberField label={tr("Korpusstärke")} value={p.thickness} min={3} max={50} onCommit={(v) => upd({ thickness: v })} disabled={dis} testId="cab-thickness" />
      <div className="presets">
        {PANEL_THICKNESS_PRESETS.map((t) => (
          <button key={t} className={p.thickness === t ? "active" : ""} disabled={dis} onClick={() => upd({ thickness: t })}>
            {t}
          </button>
        ))}
      </div>
      <NumberField label={tr("Rückwand")} value={p.backThickness} min={3} max={30} onCommit={(v) => upd({ backThickness: v })} disabled={dis} />
      <label className="field">
        <span className="field-label">{tr("Material Korpus")}</span>
        <MaterialPicker materials={materials} value={p.materialId} disabled={dis} onChange={(id) => upd({ materialId: id })} />
      </label>
      <h4>{tr("Schubladen")}</h4>
      <NumberField label={tr("Anzahl")} unit={tr("Stk")} value={p.drawerCount} min={0} max={8} onCommit={(v) => upd({ drawerCount: Math.round(v) })} disabled={dis} testId="cab-drawers" />
      {p.drawerCount === 0 && (
        <label className="field">
          <span className="field-label">{tr("Front")}</span>
          <select
            value={p.flap ?? "open"}
            disabled={dis}
            data-testid="cab-flap"
            onChange={(e) => {
              const flap = e.target.value;
              commit(tr("Möbelparameter"), (d) => {
                const g = findNode(d, node.id);
                if (g?.type !== "group" || !g.generator) return;
                if (flap === "up" || flap === "down") g.generator.flap = flap;
                else delete g.generator.flap;
                const err = regenerate(d, g.id).find((i) => i.level === "error");
                if (err) throw new Error(err.message);
              });
            }}
          >
            <option value="open">{tr("offen, ohne Front")}</option>
            <option value="up">{tr("Klappe, öffnet nach oben")}</option>
            <option value="down">{tr("Klappe, öffnet nach unten")}</option>
          </select>
        </label>
      )}
      {p.drawerCount > 0 && (
        <>
          <NumberField label={tr("Auszugslänge")} value={p.extension} min={0} max={2000} onCommit={(v) => upd({ extension: v })} disabled={dis} testId="cab-extension" />
          <NumberField label={tr("Kastentiefe (Soll)")} value={p.drawerDepth} min={50} onCommit={(v) => upd({ drawerDepth: v })} disabled={dis} />
          <NumberField label={tr("Zargenstärke")} value={p.drawerSideThickness} min={3} max={30} onCommit={(v) => upd({ drawerSideThickness: v })} disabled={dis} />
          {expert && (
            <>
              <NumberField label={tr("Kastenhöhe (0 = auto)")} value={p.drawerBoxHeight} min={0} onCommit={(v) => upd({ drawerBoxHeight: v })} disabled={dis} />
              <NumberField label={tr("Bodenstärke Schublade")} value={p.drawerBottomThickness} min={3} max={30} onCommit={(v) => upd({ drawerBottomThickness: v })} disabled={dis} />
              <NumberField label={tr("Führungsspiel je Seite")} value={p.runnerClearance} min={0} max={50} step={0.5} onCommit={(v) => upd({ runnerClearance: v })} disabled={dis} />
              <NumberField label={tr("Frontfuge")} value={p.frontGap} min={0} max={20} step={0.5} onCommit={(v) => upd({ frontGap: v })} disabled={dis} />
              <NumberField label={tr("Frontstärke")} value={p.frontThickness} min={3} max={40} onCommit={(v) => upd({ frontThickness: v })} disabled={dis} />
            </>
          )}
          <div className="derived">
            {tr("Kasten: {0} × {1} × {2} mm · Führung: seitlicher Teleskopauszug", fmtNum(preview.derived.drawerBoxWidth), fmtNum(preview.derived.drawerBoxDepth), fmtNum(preview.derived.drawerBoxHeight))}
          </div>
        </>
      )}
      <div className="derived">
        {tr("Innenmaß: {0} × {1} × {2} mm", fmtNum(preview.derived.innerWidth), fmtNum(preview.derived.innerDepth), fmtNum(preview.derived.innerHeight))}
      </div>
      {preview.issues.map((i) => (
        <div key={i.message} className={`issue ${i.level === "error" ? "error" : "warning"}`}>
          {i.message}
        </div>
      ))}
    </section>
  );
}

/** Tag/Nacht für eigene Ausbauten: Vorhandensein, Lage und Gelenkstellung je Modus. */
function DayNightEditor({ node, jointNode }: { node: SceneNode; jointNode: GroupNode | undefined }) {
  const commit = useStore((s) => s.commit);
  const mode = useStore((s) => s.project.mode ?? "day");
  const other = mode === "day" ? tr("Nacht") : tr("Tag");
  const generated = isGenerated(node.id);
  const tracked = !!node.modeTransforms;
  const upd = (label: string, fn: (n: SceneNode) => void) =>
    commit(label, (d) => {
      const n = findNode(d, node.id);
      if (n) fn(n);
    });
  return (
    <section className="daynight" data-testid="daynight">
      <h4>{tr("Tag / Nacht")}</h4>
      <label className="field">
        <span className="field-label">{tr("Vorhanden")}</span>
        <select
          value={node.modeOnly ?? "both"}
          onChange={(e) =>
            upd(tr("Vorhanden je Modus"), (n) => {
              const v = e.target.value;
              if (v === "both") delete n.modeOnly;
              else n.modeOnly = v as "day" | "night";
            })
          }
          data-testid="mode-only"
        >
          <option value="both">{tr("immer (Tag und Nacht)")}</option>
          <option value="day">{tr("nur tagsüber (z. B. Sitzpolster)")}</option>
          <option value="night">{tr("nur nachts (z. B. Matratze)")}</option>
        </select>
      </label>
      {!generated && (
        <label className="check" title={tr("Das Teil bekommt eine eigene Lage für Tag und Nacht. Verschieben wirkt dann nur auf den gerade aktiven Modus.")}>
          <input
            type="checkbox"
            checked={tracked}
            onChange={() =>
              upd(tr("Lage je Modus"), (n) => {
                if (n.modeTransforms) delete n.modeTransforms;
                else n.modeTransforms = { day: structuredClone(n.transform), night: structuredClone(n.transform) };
              })
            }
            data-testid="mode-transform"
          />{" "}
          {tr("Eigene Lage für Tag und Nacht")}
        </label>
      )}
      {jointNode && (
        <label className="check" title={tr("Die Bewegung (Auszug/Klappe) hat eine eigene Stellung für Tag und Nacht.")}>
          <input
            type="checkbox"
            checked={!!jointNode.joint?.modes}
            onChange={() =>
              commit(tr("Stellung je Modus"), (d) => {
                const n = findNode(d, jointNode.id);
                if (n?.type !== "group" || !n.joint) return;
                if (n.joint.modes) delete n.joint.modes;
                else n.joint.modes = { day: n.joint.value, night: n.joint.value };
              })
            }
            data-testid="mode-joint"
          />{" "}
          {tr("Eigene Stellung für Tag und Nacht ({0})", tr(jointNode.name))}
        </label>
      )}
      {(tracked || jointNode?.joint?.modes) && (
        <p className="hint">
          {tr("Jetzt ist")} <b>{mode === "day" ? tr("☀ Tag") : tr("☾ Nacht")}</b> {tr("aktiv: Lage bzw. Stellung einfach einstellen – sie wird für diesen Modus gemerkt. Mit dem Schalter oben (oder Taste U) auf {0} wechseln und dort genauso einstellen.", other)}
        </p>
      )}
    </section>
  );
}

/** Fixed / opens upwards / opens downwards. onFixed is missing where the front always is a flap. */
function FlapDirectionPicker({ value, onPick, onFixed, disabled }: { value: FlapDirection | "fixed" | null; onPick: (dir: FlapDirection) => void; onFixed?: () => void; disabled?: boolean }) {
  const btn = (key: FlapDirection | "fixed", label: string, title: string, onClick: () => void) => (
    <button className={value === key ? "active" : ""} aria-pressed={value === key} disabled={disabled} title={title} onClick={onClick} data-testid={`flap-${key}`}>
      {label}
    </button>
  );
  return (
    <div className="seg" role="group" aria-label={tr("Öffnungsrichtung")}>
      {onFixed && btn("fixed", tr("Fest"), tr("Front lässt sich nicht öffnen"), onFixed)}
      {btn("up", tr("↑ Nach oben"), tr("Scharnier an der Oberkante"), () => onPick("up"))}
      {btn("down", tr("↓ Nach unten"), tr("Scharnier an der Unterkante"), () => onPick("down"))}
    </div>
  );
}

/** Opening direction of a single front, or of all flaps of a cabinet at once. */
function FlapSection({ node }: { node: SceneNode }) {
  const project = useStore((s) => s.project);
  if (node.type === "part") {
    if (!canBeFlap(project, node.id)) return null;
    return (
      <section data-testid="flap-section">
        <h4>{tr("Als Klappe öffnen")}</h4>
        <FlapDirectionPicker value="fixed" onFixed={() => undefined} onPick={(dir) => actions.moveFlaps(actions.setFlaps([node.id], dir), true)} disabled={node.locked} />
      </section>
    );
  }
  if (node.joint) return null;
  const { movable, fixed } = flapsOf(project, node.id);
  const count = movable.length + fixed.length;
  if (!count) return null;
  const dirs = new Set(movable.map((f) => f.direction));
  const value = fixed.length ? (movable.length ? null : "fixed") : dirs.size === 1 ? [...dirs][0]! : null;
  const ids = [...movable.map((f) => f.group.id), ...fixed];
  return (
    <section data-testid="flap-section">
      <h4>{count === 1 ? tr("Klappe") : tr("Alle {0} Klappen", count)}</h4>
      <FlapDirectionPicker value={value} onPick={(dir) => actions.moveFlaps(actions.setFlaps(ids, dir), true)} disabled={node.locked} />
      {movable.length > 0 && (
        <div className="btnrow">
          <button onClick={() => actions.moveFlaps(ids, false)} data-testid="flaps-close">{tr("Schließen")}</button>
          <button onClick={() => actions.moveFlaps(ids, true)} data-testid="flaps-open">{tr("Öffnen")}</button>
        </div>
      )}
      <p className="hint">{tr("In der 3D-Ansicht öffnet und schließt ein Klick auf den Griff die Klappe.")}</p>
    </section>
  );
}

function JointEditor({ node, expert, motion }: { node: GroupNode; expert: boolean; motion: MotionResult | undefined }) {
  const setJoint = useStore((s) => s.setJointValue);
  const animate = useStore((s) => s.animateJoint);
  const commit = useStore((s) => s.commit);
  const j = node.joint!;
  const unit = j.type === "prismatic" ? "mm" : "°";
  const slide = j.type === "prismatic";
  const flap = useStore((s) => (slide ? null : flapInfo(s.project, node.id)?.direction ?? null));
  return (
    <section className="joint">
      <h4>
        {tr("Bewegung: {0} – {1}", j.label ? tr(j.label) : j.type === "prismatic" ? tr("Linearführung") : tr("Scharnier"), tr(node.name))}
      </h4>
      {flap && (
        <FlapDirectionPicker
          value={flap}
          onPick={(dir) => actions.moveFlaps(actions.setFlaps([node.id], dir), true)}
          {...(isGenerated(node.id) ? {} : { onFixed: () => actions.setFlaps([node.id], "fixed") })}
          disabled={node.locked}
        />
      )}
      <input type="range" min={j.min} max={j.max} step={1} value={j.value} onChange={(e) => setJoint(node.id, Number(e.target.value))} data-testid="joint-slider" />
      <NumberField label={slide ? tr("Auszugsweg") : tr("Öffnungswinkel")} unit={unit} value={Math.round(j.value * 10) / 10} min={j.min} max={j.max} onCommit={(v) => setJoint(node.id, v)} testId="joint-value" />
      <div className="btnrow">
        <button onClick={() => animate(node.id, j.min)}>{tr("Schließen")}</button>
        <button onClick={() => animate(node.id, (j.min + j.max) / 2)}>{slide ? tr("Teilauszug") : tr("Halb öffnen")}</button>
        <button onClick={() => animate(node.id, j.max)} data-testid="joint-open">
          {slide ? tr("Vollauszug") : tr("Ganz öffnen")}
        </button>
      </div>
      {expert && (
        <div className="grid2">
          <NumberField label={tr("Grenze min")} unit={unit} value={j.min} onCommit={(v) => commit(tr("Gelenkgrenze"), (d) => { const n = findNode(d, node.id); if (n?.type === "group" && n.joint) { n.joint.min = Math.min(v, n.joint.max); n.joint.value = Math.max(n.joint.value, n.joint.min); } })} />
          <NumberField label={tr("Grenze max")} unit={unit} value={j.max} onCommit={(v) => commit(tr("Gelenkgrenze"), (d) => { const n = findNode(d, node.id); if (n?.type === "group" && n.joint) { n.joint.max = Math.max(v, n.joint.min); n.joint.value = Math.min(n.joint.value, n.joint.max); } })} />
        </div>
      )}
      {flap && j.max < FLAP_ANGLE && <p className="hint">{tr("Die Klappe hält bei {0}°, damit sie nirgends anstößt.", fmtNum(j.max))}</p>}
      <p className="hint">{slide ? tr("Schublade direkt in der 3D-Ansicht mit der rechten Maustaste ziehen oder auf den Griff klicken. Grenzen werden eingehalten.") : tr("In der 3D-Ansicht öffnet und schließt ein Klick auf den Griff die Klappe.")}</p>
      {motion && (
        <div className={`issue ${motion.blocked ? (motion.firstHit?.doorLeaf ? "warning" : "error") : "ok"}`} data-testid="motion-result">
          {motion.blocked && motion.firstHit?.doorLeaf ? `${tr("Geht nur {0} ganz auf.", motion.firstHit.doorLeaf === "rear" ? tr("bei geöffneten Hecktüren") : tr("bei geöffneter Schiebetür"))} ` : ""}
          {motion.blocked && motion.firstHit
            ? tr("Bewegungsweg blockiert bei {0} {1}: „{2}“ stößt an {3} ({4} mm). Frei bis {5} {6}.", fmtNum(motion.firstHit.value, 1), unit, motion.firstHit.partName, motion.firstHit.otherLabel, fmtNum(motion.firstHit.depth, 1), fmtNum(motion.freeUntil, 1), unit)
            : tr("Bewegungsweg frei bis {0} {1} ({2} Zwischenpositionen geprüft).", fmtNum(motion.max, 1), unit, motion.samples)}
        </div>
      )}
    </section>
  );
}

function IssueList({ issues, emptyText }: { issues: CollisionIssue[]; emptyText: string }) {
  const select = useStore((s) => s.select);
  if (!issues.length) return <div className="issue ok">{emptyText}</div>;
  return (
    <div className="issues" data-testid="issues">
      {issues.map((i) => (
        <div key={i.key} className={`issue ${i.severity}`} onClick={() => select([i.nodeId])} title={tr("Klicken zum Auswählen")}>
          <span className="ik">{{ overlap: tr("Überschneidung"), clearance: tr("Abstand"), opening: tr("Fahrzeugöffnung"), uncertain: tr("Unsicher"), motion: tr("Bewegung"), service: tr("Service") }[i.kind]}</span> {i.message}
        </div>
      ))}
    </div>
  );
}

function SectionControl() {
  const section = useStore((s) => s.ui.section);
  const setUi = useStore((s) => s.setUi);
  if (!section.enabled) return null;
  return (
    <section>
      <h4>{tr("Schnittebene")}</h4>
      <div className="seg">
        {(["x", "y", "z"] as const).map((a) => (
          <button key={a} className={section.axis === a ? "active" : ""} onClick={() => setUi({ section: { ...section, axis: a } })}>
            {a.toUpperCase()}
          </button>
        ))}
        <button onClick={() => setUi({ section: { ...section, flip: !section.flip } })}>{tr("Seite wechseln")}</button>
      </div>
      <input type="range" min={section.axis === "x" ? -900 : section.axis === "y" ? -200 : 0} max={section.axis === "x" ? 900 : section.axis === "y" ? 3800 : 1300} value={section.value} onChange={(e) => setUi({ section: { ...section, value: Number(e.target.value) } })} />
      <NumberField label={tr("Lage")} value={section.value} onCommit={(v) => setUi({ section: { ...section, value: v } })} />
    </section>
  );
}

export function RightPanel() {
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);
  const expert = useStore((s) => s.ui.expert);
  const commit = useStore((s) => s.commit);
  const { issues, motion, enabled: collisionOn } = useAnalysis();
  const setUi = useStore((s) => s.setUi);
  const primary = selection.length === 1 ? findNode(project, selection[0]!) : undefined;
  const scope = primary ? new Set([primary.id, ...descendantIds(project.nodes, primary.id)]) : null;
  const relevant = scope ? issues.filter((i) => scope.has(i.nodeId) || (i.jointId && scope.has(i.jointId)) || (i.otherNodeId && scope.has(i.otherNodeId))) : issues;
  // Gelenk: das Gelenk selbst oder das erste Gelenk in der Auswahl
  let jointNode: GroupNode | undefined;
  if (primary?.type === "group" && primary.joint) jointNode = primary;
  else if (primary) {
    let cur: SceneNode | undefined = primary;
    while (cur && !(cur.type === "group" && cur.joint)) cur = cur.parentId ? findNode(project, cur.parentId) : undefined;
    if (cur?.type === "group") jointNode = cur;
  }
  const drawerJoints = primary && !jointNode ? project.nodes.filter((n): n is GroupNode => n.type === "group" && !!n.joint && scope!.has(n.id)) : [];
  return (
    <aside className="side right" data-testid="properties">
      <div className="panel-title">{tr("Eigenschaften")}</div>
      <div className="panel-body">
        {!primary && selection.length === 0 && <p className="hint">{tr("Nichts ausgewählt. Klick auf ein Möbel wählt die Baugruppe, ein zweiter Klick das Einzelteil.")}</p>}
        {selection.length > 1 && <p className="hint">{tr("{0} Elemente ausgewählt. „Gruppieren“ fasst sie zu einer Baugruppe zusammen.", selection.length)}</p>}
        {primary && (
          <>
            <label className="field">
              <span className="field-label">{tr("Bezeichnung")}</span>
              <input className="text" value={tr(primary.name)} disabled={primary.locked} onChange={(e) => commit(tr("Name"), (d) => { const n = findNode(d, primary.id); if (n) n.name = e.target.value; })} data-testid="prop-name" />
            </label>
            <div className="kv">
              <span>{tr("Typ")}</span>
              <b>{primary.type === "part" ? (primary.category === "panel" ? tr("Holzplatte") : primary.fastenerId ? tr("Befestiger") : primary.category === "hardware" ? tr("Beschlag") : tr("Körper")) : primary.joint ? tr("Bewegliche Baugruppe") : primary.furniture ? furnitureType(primary.furniture.type).label : primary.generator ? tr("Parametrisches Möbel") : tr("Baugruppe")}</b>
            </div>
            {primary.locked && <p className="hint">{tr("Gesperrt – zum Bearbeiten im Projektbaum entsperren.")}</p>}
            {primary.type === "part" && primary.fastenerId && <FastenerEditor node={primary} project={project} />}
            {!(primary.type === "part" && primary.fastenerId) && !primary.locked && !isGenerated(primary.id) && (
              <p className="hint move-hint">
                <b>{tr("Verschieben:")}</b> {tr("Möbel mit gedrückter rechter Maustaste ziehen (mit Strg oder Umschalt: Höhe). Pfeiltasten: ein Rasterschritt (mit Umschalt ×10), Bild↑/↓: Höhe, X: 90° drehen. Kamera: W/A/S/D, Q/E runter/hoch, R/F zoomen.")}
              </p>
            )}
            {!(primary.type === "group" && primary.joint) && !isGenerated(primary.id) && !(primary.type === "part" && primary.fastenerId) && <TransformEditor node={primary} expert={expert} />}
            {!(primary.type === "part" && primary.fastenerId) && <BodyClearance node={primary} />}
            {primary.type === "part" && !primary.fastenerId && <PartEditor node={primary} project={project} expert={expert} generated={isGenerated(primary.id)} />}
            {primary.type === "group" && primary.generator && <CabinetEditor node={primary} expert={expert} />}
            {primary.type === "group" && primary.furniture && <FurnitureSummary node={primary} />}
            <FlapSection node={primary} />
            {jointNode && <JointEditor node={jointNode} expert={expert} motion={motion.find((m) => m.jointId === jointNode!.id)} />}
            <DayNightEditor node={primary} jointNode={jointNode} />
            {drawerJoints.map((d) => (
              <JointEditor key={d.id} node={d} expert={expert} motion={motion.find((m) => m.jointId === d.id)} />
            ))}
          </>
        )}
        <SectionControl />
        <section>
          <h4>{tr("Kollisionsstatus {0}", primary ? tr("der Auswahl") : tr("(gesamtes Projekt)"))}</h4>
          {collisionOn ? (
            <IssueList issues={relevant} emptyText={primary ? tr("Keine Konflikte für die Auswahl.") : tr("Keine Konflikte erkannt.")} />
          ) : (
            <div className="issue warning" data-testid="collision-off">
              {tr("Kollisionsprüfung ist ausgeschaltet. Überschneidungen und blockierte Schubladen werden nicht gemeldet.")}{" "}
              <button className="link-btn" onClick={() => setUi({ collisionEnabled: true })}>
                {tr("Einschalten (K)")}
              </button>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
