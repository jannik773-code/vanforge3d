import { useMemo, useState } from "react";
import {
  DEFAULT_PLACE,
  FURNITURE_TYPES,
  archFromGeometry,
  defaultFurniture,
  furnitureType,
  generateFurniture,
  kitCutList,
  kitPlacement,
  resolvedValues,
  type DimLine,
  type FurnitureParams,
  type FurnitureType,
  type KitPlace,
  type KitResult,
  type KitView,
  type ParamSpec,
} from "../core/furnitureKit";
import type { Material, PartNode, SceneNode, Vec3 } from "../core/model";
import { addFurniture, findNode, regenerate } from "../core/project";
import { PRODUCTS, findProduct } from "../core/products";
import { useStore } from "../state/store";
import { useVehicle } from "../state/derived";
import { MaterialPicker } from "./MaterialPicker";
import { NumberField, fmtNum } from "./NumberField";
import { tr } from "../core/i18n";

const PLACES: { v: KitPlace; label: string }[] = [
  { v: "front", label: tr("Hinten an der Rückwand, Auszug nach vorne") },
  { v: "rear", label: tr("Am Heck, Fronten zur Hecktür") },
  { v: "left", label: tr("An der linken Wand") },
  { v: "right", label: tr("An der rechten Wand") },
  { v: "center", label: tr("Fahrzeugmitte") },
];

/** Position of a generated part in the furniture's local system; prismatic joints are applied when open. */
function localBox(n: PartNode, index: Map<string, SceneNode>, open: boolean): { min: Vec3; moving: boolean } {
  const min = { ...n.transform.position };
  let moving = false;
  let cur = n.parentId ? index.get(n.parentId) : undefined;
  while (cur) {
    if (cur.type === "group" && cur.joint) {
      moving = true;
      if (open && cur.joint.type === "prismatic") {
        const a = cur.joint.axis;
        const len = Math.hypot(a.x, a.y, a.z) || 1;
        min.x += (a.x / len) * cur.joint.max;
        min.y += (a.y / len) * cur.joint.max;
        min.z += (a.z / len) * cur.joint.max;
      }
    }
    cur = cur.parentId ? index.get(cur.parentId) : undefined;
  }
  return { min, moving };
}

const VIEW_LABEL: Record<KitView, string> = { top: tr("Draufsicht"), front: tr("Vorderansicht"), side: tr("Seitenansicht") };

/** Orthographic view of all parts with dimension lines on mm grid paper. Top: front edge at the top. */
function KitDrawing({ res, view, open, materials, mode }: { res: KitResult; view: KitView; open: boolean; materials: readonly Material[]; mode: "day" | "night" }) {
  const index = useMemo(() => new Map(res.children.map((c) => [c.id, c])), [res]);
  const color = useMemo(() => new Map(materials.map((m) => [m.id, m.color])), [materials]);
  const parts = res.children.filter((c): c is PartNode => c.type === "part" && (!c.modeOnly || c.modeOnly === mode));
  const rects = parts.map((n) => {
    const { min, moving } = localBox(n, index, open);
    const r =
      view === "top"
        ? { u: min.x, v: min.y, w: n.size.x, h: n.size.y, depth: min.z + n.size.z }
        : view === "front"
          ? { u: min.x, v: -(min.z + n.size.z), w: n.size.x, h: n.size.z, depth: -min.y }
          : { u: min.y, v: -(min.z + n.size.z), w: n.size.y, h: n.size.z, depth: -min.x };
    return { n, moving, ...r };
  });
  rects.sort((a, b) => a.depth - b.depth);
  const dims = res.dims.filter((d) => d.view === view && (!d.state || d.state === (open ? "open" : "closed")));
  // screen coordinates: u right, v down (front/side views flip Z)
  const sv = (v: number) => (view === "top" ? v : -v);
  let u0 = Infinity;
  let u1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  const grow = (u: number, v: number) => {
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
    v0 = Math.min(v0, v);
    v1 = Math.max(v1, v);
  };
  for (const r of rects) {
    grow(r.u, r.v);
    grow(r.u + r.w, r.v + r.h);
  }
  for (const d of dims) {
    const horiz = d.a[1] === d.b[1];
    if (horiz) grow(d.a[0], sv(d.a[1] + d.off) + Math.sign(sv(d.off)) * 40);
    else grow(d.a[0] + d.off + Math.sign(d.off) * 40, sv(d.a[1]));
  }
  if (!Number.isFinite(u0)) return null;
  const pad = 40;
  const W = u1 - u0 + 2 * pad;
  const H = v1 - v0 + 2 * pad;
  const sw = Math.max(W, H) / 700; // 1 screen px at about 700 px drawing width
  const fs = Math.max(W, H) / 48;
  const dimLine = (d: DimLine, i: number) => {
    const horiz = d.a[1] === d.b[1];
    const len = horiz ? Math.abs(d.b[0] - d.a[0]) : Math.abs(d.b[1] - d.a[1]);
    const label = d.label ?? fmtNum(len, 1);
    if (horiz) {
      const y = sv(d.a[1] + d.off);
      const ya = sv(d.a[1]);
      const xa = Math.min(d.a[0], d.b[0]);
      const xb = Math.max(d.a[0], d.b[0]);
      const ty = y + (Math.sign(y - ya) >= 0 ? fs * 1.1 : -fs * 0.35);
      return (
        <g key={i} className="wb-dim">
          <line x1={xa} y1={ya} x2={xa} y2={y + Math.sign(y - ya) * 10} strokeWidth={sw * 0.7} />
          <line x1={xb} y1={ya} x2={xb} y2={y + Math.sign(y - ya) * 10} strokeWidth={sw * 0.7} />
          <line x1={xa} y1={y} x2={xb} y2={y} strokeWidth={sw} markerStart="url(#wb-tick)" markerEnd="url(#wb-tick)" />
          <text x={(xa + xb) / 2} y={ty} fontSize={fs} textAnchor="middle">
            {label}
          </text>
        </g>
      );
    }
    const x = d.a[0] + d.off;
    const xa0 = d.a[0];
    const ya = sv(d.a[1]);
    const yb = sv(d.b[1]);
    const tx = x + (d.off >= 0 ? fs * 1.1 : -fs * 0.4);
    return (
      <g key={i} className="wb-dim">
        <line x1={xa0} y1={ya} x2={x + Math.sign(d.off) * 10} y2={ya} strokeWidth={sw * 0.7} />
        <line x1={xa0} y1={yb} x2={x + Math.sign(d.off) * 10} y2={yb} strokeWidth={sw * 0.7} />
        <line x1={x} y1={ya} x2={x} y2={yb} strokeWidth={sw} markerStart="url(#wb-tick)" markerEnd="url(#wb-tick)" />
        <text x={tx} y={(ya + yb) / 2} fontSize={fs} textAnchor="middle" transform={`rotate(-90 ${tx} ${(ya + yb) / 2})`}>
          {label}
        </text>
      </g>
    );
  };
  const minor = 10;
  const major = 100;
  return (
    <svg className="wb-svg" viewBox={`${u0 - pad} ${v0 - pad} ${W} ${H}`} preserveAspectRatio="xMidYMid meet" data-testid={`wb-view-${view}`}>
      <defs>
        <pattern id={`wb-minor-${view}`} width={minor} height={minor} patternUnits="userSpaceOnUse" x={0} y={0}>
          <path d={`M ${minor} 0 L 0 0 0 ${minor}`} fill="none" stroke="#d9e6f2" strokeWidth={sw * 0.5} />
        </pattern>
        <pattern id={`wb-major-${view}`} width={major} height={major} patternUnits="userSpaceOnUse" x={0} y={0}>
          <rect width={major} height={major} fill={`url(#wb-minor-${view})`} />
          <path d={`M ${major} 0 L 0 0 0 ${major}`} fill="none" stroke="#b7cde3" strokeWidth={sw} />
        </pattern>
        <marker id="wb-tick" viewBox="-5 -5 10 10" markerWidth={8} markerHeight={8} orient="auto">
          <path d="M -3 3 L 3 -3" stroke="#1f4e79" strokeWidth={1.4} />
        </marker>
      </defs>
      <rect x={u0 - pad} y={v0 - pad} width={W} height={H} fill={`url(#wb-major-${view})`} />
      {rects.map((r) => (
        <rect
          key={r.n.id}
          x={r.u}
          y={r.v}
          width={r.w}
          height={r.h}
          fill={r.n.category === "hardware" ? "#9aa3ad" : r.n.category === "solid" ? (r.n.productId ? "#dfe4ea" : (color.get(r.n.materialId) ?? "#e9e2d4")) : (color.get(r.n.materialId) ?? "#e6cfa6")}
          fillOpacity={r.n.category === "solid" && !r.n.productId ? 0.55 : 0.9}
          stroke={r.moving ? "#1f6fd1" : "#6b5434"}
          strokeWidth={sw * (r.moving ? 1.2 : 0.9)}
          strokeDasharray={r.n.category === "solid" ? `${sw * 6} ${sw * 4}` : undefined}
        >
          <title>{`${r.n.partNo ? `${r.n.partNo} · ` : ""}${tr(r.n.name)} – ${fmtNum(r.n.size.x, 1)} × ${fmtNum(r.n.size.y, 1)} × ${fmtNum(r.n.size.z, 1)} mm`}</title>
        </rect>
      ))}
      {dims.map(dimLine)}
    </svg>
  );
}

function ParamInput({ s, value, onChange }: { s: ParamSpec; value: number; onChange: (v: number) => void }) {
  if (s.kind === "toggle")
    return (
      <label className="chk wb-chk" title={s.hint}>
        <input type="checkbox" checked={value > 0} onChange={(e) => onChange(e.target.checked ? 1 : 0)} data-testid={`wb-p-${s.key}`} />
        {s.label}
      </label>
    );
  return (
    <div className="wb-param">
      <NumberField label={s.label} unit={s.unit ?? "mm"} value={value} min={s.min} max={s.max} step={s.step ?? (s.unit && s.unit !== "mm" ? 1 : 0.5)} onCommit={(v) => onChange(s.unit === tr("Stk") ? Math.round(v) : v)} title={s.hint ? `${s.hint} (${fmtNum(s.min)} … ${fmtNum(s.max)} ${s.unit ?? "mm"})` : undefined} testId={`wb-p-${s.key}`} />
    </div>
  );
}

/**
 * Workbench: the furniture kit in its own window. Pick a furniture type, set exact dimensions, read the computed
 * values, check the dimensioned views (closed / pulled out) and the cut list, then insert it into the van.
 */
export function Workbench() {
  const setUi = useStore((s) => s.setUi);
  const project = useStore((s) => s.project);
  const targetId = useStore((s) => s.ui.workbenchTarget);
  const startType = useStore((s) => s.ui.workbenchType) as FurnitureType | null;
  const geometry = useVehicle().geometry;
  const target = targetId ? findNode(project, targetId) : undefined;
  const editing = target?.type === "group" && target.furniture ? target : undefined;
  const firstType: FurnitureType = editing?.furniture?.type ?? (startType && FURNITURE_TYPES.includes(startType) ? startType : "slatBed");
  const [p, setP] = useState<FurnitureParams>(() => (editing?.furniture ? structuredClone(editing.furniture) : defaultFurniture(firstType)));
  const [name, setName] = useState(editing?.name ?? furnitureType(firstType).name);
  const [place, setPlace] = useState<KitPlace>(DEFAULT_PLACE[firstType]);
  const [open, setOpen] = useState(true);
  const [views, setViews] = useState<KitView[]>(["top", "side", "front"]);
  const def = furnitureType(p.type);
  const values = resolvedValues(p);
  const existing = useMemo(() => new Map(project.nodes.filter((n): n is PartNode => n.type === "part").map((n) => [n.id, n.partNo])), [project.nodes]);
  const gid = editing?.id ?? "neu";
  const ctx = { materials: project.materials, clearHeight: geometry?.usable.clearHeight };
  const res = generateFurniture({ id: gid }, p, (id) => existing.get(id) ?? "", ctx);
  const cut = kitCutList(res.children);
  const hardware = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of res.children) if (c.type === "part" && c.category !== "panel" && !/matratze|polster/i.test(c.name)) m.set(c.name.replace(/ \d+( \(.*\))?$/, "$1"), (m.get(c.name.replace(/ \d+( \(.*\))?$/, "$1")) ?? 0) + 1);
    return [...m.entries()];
  }, [res]);
  const hasError = res.issues.some((i) => i.level === "error");
  const matName = (id: string) => tr(project.materials.find((m) => m.id === id)?.name ?? id);
  const close = () => setUi({ dialog: null, workbenchTarget: null, workbenchType: null });
  const set = (key: string, v: number) => setP((cur) => ({ ...cur, values: { ...cur.values, [key]: v } }));
  const pickType = (t: FurnitureType) => {
    setP(defaultFurniture(t));
    setName(furnitureType(t).name);
    setPlace(DEFAULT_PLACE[t]);
  };
  const arch = geometry ? archFromGeometry(geometry) : null;
  const fitVehicle = () => {
    if (!geometry) return;
    const u = geometry.usable;
    if (p.type === "slatBed") setP((cur) => ({ ...cur, values: { ...cur.values, width: Math.floor(u.clearWidthMax - 10), frameWidth: Math.floor(u.clearWidthBetweenArches - 10) } }));
    else if (p.type === "rearKitchen") setP((cur) => ({ ...cur, values: { ...cur.values, width: Math.floor(u.clearWidthBetweenArches - 10) } }));
    else if (p.type === "wheelArchCabinet" && arch) setP((cur) => ({ ...cur, values: { ...cur.values, archLength: arch.length, archDepth: arch.depth, archHeight: arch.height } }));
  };
  const groups = [...new Set(def.params.map((s) => s.group))];
  const cooler = p.type === "coolerPullout";

  const insert = () => {
    let id = "";
    if (editing) {
      useStore.getState().commit(tr("Möbel bearbeiten"), (d) => {
        const g = findNode(d, editing.id);
        if (!g || g.type !== "group" || !g.furniture) return;
        g.furniture = structuredClone(p);
        g.name = name;
        const err = regenerate(d, g.id, ctx).find((i) => i.level === "error");
        if (err) throw new Error(err.message);
      });
      id = editing.id;
    } else {
      let pl = kitPlacement(place, res.envelope, geometry?.usable);
      // Wheel-arch cabinet: line the arch notch up with the vehicle's wheel arch
      if (p.type === "wheelArchCabinet" && arch && (place === "left" || place === "right")) {
        const y = place === "left" ? arch.y0 - values.archStart! : arch.y0 + arch.length + values.archStart! - res.envelope.x;
        pl = kitPlacement(place, res.envelope, geometry?.usable, y);
      }
      useStore.getState().commit(tr("Möbel einfügen"), (d) => {
        id = addFurniture(d, p, { name, position: pl.position, rotationZ: pl.rotationZ }).id;
      });
    }
    if (id) useStore.getState().select([id]);
    close();
  };

  return (
    <div className="modal-back wb-back" onMouseDown={close}>
      <div className="modal wb" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label={tr("Werkbank")} data-testid="workbench">
        <div className="modal-head">
          <h3>
            {tr("Werkbank – Möbelbaukasten")}
            {editing ? <span className="wb-sub"> · {tr(editing.name)}</span> : null}
          </h3>
          <button onClick={close} title={tr("Schließen")}>
            ✕
          </button>
        </div>
        <div className="wb-body">
          <aside className="wb-types">
            {FURNITURE_TYPES.map((t) => (
              <button key={t} className={`type-card ${p.type === t ? "active-card" : ""}`} disabled={!!editing && p.type !== t} onClick={() => pickType(t)} data-testid={`wb-type-${t}`}>
                <b>{furnitureType(t).label}</b>
              </button>
            ))}
            <p className="hint">{def.description}</p>
          </aside>

          <section className="wb-params">
            <label className="field">
              <span className="field-label">{tr("Bezeichnung")}</span>
              <input className="text" value={name} onChange={(e) => setName(e.target.value)} data-testid="wb-name" />
            </label>
            {(p.type === "slatBed" || p.type === "rearKitchen" || (p.type === "wheelArchCabinet" && arch)) && geometry && (
              <button className="wb-fit" onClick={fitVehicle} data-testid="wb-fit" title={tr("Lichte Maße aus dem Fahrzeugmodell (inkl. Wand- und Radkastenverkleidung) übernehmen")}>
                {tr("Maße vom Fahrzeug übernehmen")}
              </button>
            )}
            {cooler && (
              <label className="field">
                <span className="field-label">{tr("Kühlbox")}</span>
                <select
                  value={p.productId ?? ""}
                  onChange={(e) => {
                    const pr = findProduct(e.target.value);
                    setP((cur) => ({ ...cur, ...(pr ? { productId: pr.id } : {}), values: pr ? { ...cur.values, coolerWidth: pr.size.x, coolerDepth: pr.size.y, coolerHeight: pr.size.z } : cur.values }));
                    if (!pr) setP((cur) => ({ ...cur, productId: undefined }));
                  }}
                  data-testid="wb-cooler"
                >
                  <option value="">{tr("eigene Maße")}</option>
                  {PRODUCTS.filter((x) => x.kind === "fridge").map((x) => (
                    <option key={x.id} value={x.id}>
                      {`${x.manufacturer} ${x.model} (${x.size.x} × ${x.size.y} × ${x.size.z})`}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {groups.map((g) => (
              <div key={g} className="wb-group">
                <h4>{g}</h4>
                {def.params
                  .filter((s) => s.group === g)
                  .map((s) => (
                    <ParamInput key={s.key} s={s} value={values[s.key]!} onChange={(v) => set(s.key, v)} />
                  ))}
              </div>
            ))}
            <div className="wb-group">
              <h4>{tr("Material")}</h4>
              <label className="field">
                <span className="field-label">{p.type === "slatBed" ? tr("Unterbau") : tr("Korpus")}</span>
                <MaterialPicker materials={project.materials} value={p.materialId} onChange={(id) => setP((cur) => ({ ...cur, materialId: id }))} />
              </label>
              <label className="field">
                <span className="field-label">{p.type === "slatBed" ? tr("Latten") : tr("Fronten/Deckel")}</span>
                <MaterialPicker materials={project.materials} value={p.accentMaterialId ?? p.materialId} onChange={(id) => setP((cur) => ({ ...cur, accentMaterialId: id }))} />
              </label>
            </div>
          </section>

          <section className="wb-main">
            <div className="wb-bar">
              <div className="seg" role="group">
                {(["top", "side", "front"] as KitView[]).map((v) => (
                  <button key={v} className={views.includes(v) ? "active" : ""} onClick={() => setViews((cur) => (cur.includes(v) ? (cur.length > 1 ? cur.filter((x) => x !== v) : cur) : [...cur, v]))} data-testid={`wb-viewbtn-${v}`}>
                    {VIEW_LABEL[v]}
                  </button>
                ))}
              </div>
              <div className="seg" role="radiogroup">
                <button className={!open ? "active" : ""} onClick={() => setOpen(false)} data-testid="wb-closed">
                  {p.type === "slatBed" ? tr("Tag (eingefahren)") : tr("geschlossen")}
                </button>
                <button className={open ? "active" : ""} onClick={() => setOpen(true)} data-testid="wb-open">
                  {p.type === "slatBed" ? tr("Nacht (ausgezogen)") : tr("ausgezogen")}
                </button>
              </div>
              <span className="wb-legend">
                <i className="wb-l-fixed" /> {tr("fest")} <i className="wb-l-moving" /> {tr("beweglich")} · {tr("Raster 10 / 100 mm")}
              </span>
            </div>
            <div className={`wb-views n${views.length}`}>
              {views.map((v) => (
                <figure key={v} className="wb-view">
                  <figcaption>{VIEW_LABEL[v]}</figcaption>
                  <KitDrawing res={res} view={v} open={open} materials={project.materials} mode={open ? "night" : "day"} />
                </figure>
              ))}
            </div>
            <div className="wb-lower">
              <div className="wb-metrics" data-testid="wb-metrics">
                <h4>{tr("Rechenwerte")}</h4>
                <table>
                  <tbody>
                    {res.metrics.map((m) => (
                      <tr key={m.key} className={m.state === "warn" ? "warn" : m.state === "ok" ? "ok" : ""} title={m.hint} data-testid={`wb-m-${m.key}`}>
                        <td>{m.label}</td>
                        <td className="num">{m.unit ? `${fmtNum(m.value, m.digits ?? 0)} ${m.unit}` : (m.hint ?? "")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {res.issues.map((i) => (
                  <div key={i.message} className={`issue ${i.level}`}>
                    {i.message}
                  </div>
                ))}
                {p.type === "slatBed" && <p className="hint">{tr("Rechnerische Richtwerte (Einfeldträger, gleichmäßige Last), nicht statisch geprüft. Ohne Radkästen und Verkleidung.")}</p>}
              </div>
              <div className="wb-cut">
                <h4>{tr("Zuschnittliste ({0} Teile)", cut.reduce((s, r) => s + r.count, 0))}</h4>
                <table className="bom" data-testid="wb-cutlist">
                  <thead>
                    <tr>
                      <th>{tr("Anz.")}</th>
                      <th>{tr("Länge")}</th>
                      <th>{tr("Breite")}</th>
                      <th>{tr("Stärke")}</th>
                      <th>{tr("Material")}</th>
                      <th>{tr("Bauteil")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cut.map((r) => (
                      <tr key={`${r.materialId}${r.length}${r.width}${r.thickness}${r.shaped}`} title={r.partNos.filter(Boolean).join(", ")}>
                        <td className="num">{r.count}</td>
                        <td className="num">{fmtNum(r.length, 1)}</td>
                        <td className="num">{fmtNum(r.width, 1)}</td>
                        <td className="num">{fmtNum(r.thickness, 1)}</td>
                        <td>{matName(r.materialId)}</td>
                        <td>
                          {r.names.map((n) => tr(n)).join(", ")}
                          {r.shaped ? <span className="wb-tag">{tr("Kontur")}</span> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {hardware.length > 0 && (
                  <>
                    <h4>{tr("Beschläge & Kaufteile")}</h4>
                    <ul className="wb-hw">
                      {hardware.map(([n, c]) => (
                        <li key={n}>
                          {c} × {tr(n)}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            </div>
          </section>
        </div>
        <div className="modal-foot wb-foot">
          {!editing && (
            <label className="field wb-place">
              <span className="field-label">{tr("Platzierung")}</span>
              <select value={place} onChange={(e) => setPlace(e.target.value as KitPlace)} data-testid="wb-place">
                {PLACES.map((x) => (
                  <option key={x.v} value={x.v}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <span className="wb-env">{tr("Außenmaß {0} × {1} × {2} mm", fmtNum(res.envelope.x, 1), fmtNum(res.envelope.y, 1), fmtNum(res.envelope.z, 1))}</span>
          <span className="grow" />
          <button onClick={close}>{tr("Abbrechen")}</button>
          <button className="primary" disabled={hasError || !name.trim()} onClick={insert} data-testid="wb-insert">
            {editing ? tr("Übernehmen") : tr("In den Van einfügen")}
          </button>
        </div>
      </div>
    </div>
  );
}
