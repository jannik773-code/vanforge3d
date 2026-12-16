import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MATERIAL_CATEGORIES } from "../core/materials";
import type { Material } from "../core/model";
import { lookOf, swatchUrl } from "../viewport/materialLook";
import { tr } from "../core/i18n";

const OTHER = tr("Eigene & Sonstige");

/** Vorschaubild eines Materials; wird erst kurz nach dem Anzeigen erzeugt, damit die Oberfläche flüssig bleibt. */
export function MaterialSwatch({ mat, size = 56 }: { mat: Material | undefined; size?: number }) {
  const look = lookOf(mat);
  const color = mat?.color ?? "#cccccc";
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const t = window.setTimeout(() => {
      const u = swatchUrl(look, color);
      if (alive) setUrl(u);
    }, 0);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [look, color]);
  return <span className="mat-swatch" style={{ width: size, height: size, background: url ? `url(${url}) center/cover` : color }} />;
}

function group(materials: Material[], cats?: readonly string[]): [string, Material[]][] {
  const order = cats && cats.length ? [...cats] : [...MATERIAL_CATEGORIES];
  const map = new Map<string, Material[]>();
  for (const m of materials) {
    const c = m.category && (MATERIAL_CATEGORIES as readonly string[]).includes(m.category) ? m.category : OTHER;
    if (cats && cats.length && !cats.includes(c)) continue;
    if (!map.has(c)) map.set(c, []);
    map.get(c)!.push(m);
  }
  const out: [string, Material[]][] = [];
  for (const c of order) if (map.has(c)) out.push([c, map.get(c)!]);
  if (map.has(OTHER) && !order.includes(OTHER)) out.push([OTHER, map.get(OTHER)!]);
  return out;
}

/** Galerie mit Suche und Rubriken; für Popover und Material-Reiter. */
export function MaterialGallery({
  materials,
  value,
  onPick,
  categories,
  testIdPrefix = "mat-opt",
  autoFocus,
}: {
  materials: Material[];
  value: string | undefined;
  onPick: (id: string) => void;
  categories?: readonly string[];
  testIdPrefix?: string;
  autoFocus?: boolean;
}) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("");
  const [all, setAll] = useState(!categories);
  const groups = useMemo(() => group(materials, all ? undefined : categories), [materials, categories, all]);
  const ql = q.trim().toLowerCase();
  const shown = groups
    .filter(([c]) => !cat || c === cat)
    .map(([c, ms]) => [c, ql ? ms.filter((m) => `${tr(m.name)} ${c}`.toLowerCase().includes(ql)) : ms] as [string, Material[]])
    .filter(([, ms]) => ms.length > 0);
  return (
    <div className="mat-gallery">
      <div className="mat-filter">
        <input className="text" placeholder={tr("Material suchen …")} value={q} onChange={(e) => setQ(e.target.value)} autoFocus={autoFocus} data-testid={`${testIdPrefix}-search`} />
        <select value={cat} onChange={(e) => setCat(e.target.value)} title={tr("Rubrik")}>
          <option value="">{tr("Alle Rubriken")}</option>
          {groups.map(([c]) => (
            <option key={c} value={c}>
              {tr(c)}
            </option>
          ))}
        </select>
      </div>
      {categories && (
        <label className="chk mat-all">
          <input type="checkbox" checked={all} onChange={() => { setAll(!all); setCat(""); }} />
          <span>{tr("Alle Materialien zeigen (nicht nur passende)")}</span>
        </label>
      )}
      {shown.length === 0 && <p className="hint">{tr("Kein Material gefunden.")}</p>}
      {shown.map(([c, ms]) => (
        <section key={c} className="mat-group">
          <h5>
            {tr(c)} <small>{ms.length}</small>
          </h5>
          <div className="mat-grid">
            {ms.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`mat-tile ${m.id === value ? "sel" : ""}`}
                title={tr("{0}{1} · {2} kg/m³ (Richtwert)", tr(m.name), m.defaultThickness ? tr(" · üblich {0} mm", m.defaultThickness) : "", m.density)}
                onClick={() => onPick(m.id)}
                data-testid={`${testIdPrefix}-${m.id}`}
              >
                <MaterialSwatch mat={m} />
                <span className="mat-name">{tr(m.name)}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/** Ersatz für die Material-Klappliste: zeigt Vorschaubild + Name, öffnet eine Galerie. */
export function MaterialPicker({
  materials,
  value,
  onChange,
  disabled,
  testId,
  categories,
}: {
  materials: Material[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  testId?: string;
  categories?: readonly string[];
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; maxH: number }>({ left: 0, top: 0, maxH: 400 });
  const mat = materials.find((m) => m.id === value);
  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const w = 380;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w));
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    if (below >= 320 || below >= above) setPos({ left, top: r.bottom + 4, maxH: Math.max(200, below) });
    else setPos({ left, top: Math.max(8, r.top - 4 - Math.min(560, above)), maxH: Math.min(560, above) });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (pop.current?.contains(t) || btn.current?.contains(t)) return;
      setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [open]);
  const host = typeof document !== "undefined" ? (document.querySelector(".app") ?? document.body) : null;
  return (
    <>
      <button ref={btn} type="button" className="mat-picker" disabled={disabled} onClick={() => setOpen(!open)} data-testid={testId} data-value={value} title={mat ? tr(mat.name) : undefined}>
        <MaterialSwatch mat={mat} size={22} />
        <span className="mat-name">{mat?.name ?? "—"}</span>
        <span className="mat-caret">▾</span>
      </button>
      {open &&
        host &&
        createPortal(
          <div ref={pop} className="mat-pop" style={{ left: pos.left, top: pos.top, maxHeight: pos.maxH }} onKeyDown={(e) => e.stopPropagation()}>
            <MaterialGallery
              materials={materials}
              value={value}
              autoFocus
              {...(categories ? { categories } : {})}
              onPick={(id) => {
                onChange(id);
                setOpen(false);
              }}
            />
          </div>,
          host,
        )}
    </>
  );
}
