import { askConfirm } from "./confirm";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { addCabinet, addFastener, addPanel, addSolid, changeFastener, createProject, fastenerRow, deleteNodes, duplicateNode, findNode, groupNodes, mirrorAcrossCenter, ungroup } from "../core/project";
import { bomToCsv, computeBom } from "../core/bom";
import type { CabinetParams, Vec3 } from "../core/model";
import { serializeProject } from "../core/serialization";
import { findProduct } from "../core/products";
import { findFastener } from "../core/fasteners";
import { rectInfo, type Sketch } from "../core/sketch";
import { newId } from "../core/ids";
import { clearAutosave, exportFile, openProjectFile, saveProjectFile } from "../io/files";
import { useStore } from "../state/store";
import { sceneRootRef } from "../viewport/registry";
import { PRESETS, buildPresetProject, type PresetId } from "../examples/presets";

const st = () => useStore.getState();

/** Gehört der Knoten (als Kind) zu einer parametrischen Baugruppe? */
export function isGenerated(id: string): boolean {
  const p = st().project;
  let cur = findNode(p, id);
  while (cur && cur.parentId) {
    const parent = findNode(p, cur.parentId);
    if (parent && parent.type === "group" && parent.generator) return true;
    cur = parent;
  }
  return false;
}

async function confirmDiscard(): Promise<boolean> {
  if (!st().dirty) return true;
  return askConfirm("Ungespeicherte Änderungen gehen verloren. Fortfahren?");
}

export const actions = {
  async newProject() {
    if (!(await confirmDiscard())) return;
    st().replaceProject(createProject(), null);
    clearAutosave();
  },
  /** Preset laden: nur nach Rückfrage, wenn schon etwas gebaut ist; der vorige Stand bleibt per Rückgängig (Strg+Z) erreichbar. */
  async loadPreset(id: PresetId) {
    const label = PRESETS.find((x) => x.id === id)!.label;
    const prev = st().project;
    if (prev.nodes.length > 0 && !(await askConfirm(`„${label}“ laden? Dein aktueller Ausbau wird ersetzt – mit Rückgängig (Strg+Z) holst du ihn zurück.`))) return;
    const ui = st().ui;
    st().replaceProject(buildPresetProject(id, "day"), null);
    useStore.setState((s) => ({
      past: prev.nodes.length > 0 ? [prev] : [],
      dirty: prev.nodes.length > 0 || s.dirty,
      // Ansichts-Einstellungen (Maße, ausgeblendete Bereiche, Röntgen …) bleiben, wie sie waren
      ui: { ...ui, leftTab: "tree", dialog: null },
    }));
    st().toast("info", `${label} geladen – unten links zwischen ☀ Tag und ☾ Nacht umschalten.${prev.nodes.length > 0 ? " Strg+Z holt den vorherigen Ausbau zurück." : ""}`);
  },
  async open() {
    if (!(await confirmDiscard())) return;
    try {
      const r = await openProjectFile();
      if (!r) return;
      st().replaceProject(r.project, r.path);
      st().toast("success", `Projekt geöffnet: ${r.path}`);
    } catch (e) {
      st().toast("error", `Öffnen fehlgeschlagen: ${(e as Error).message}`);
    }
  },
  async save(saveAs = false) {
    try {
      const path = await saveProjectFile(st().project, st().filePath, saveAs);
      if (!path) return;
      st().markSaved(path);
      st().toast("success", `Gespeichert: ${path}`);
    } catch (e) {
      st().toast("error", `Speichern fehlgeschlagen: ${(e as Error).message}`);
    }
  },
  addPanel(thickness: number, orientation: "horizontal" | "vertical" = "horizontal", at?: Vec3) {
    let id = "";
    st().commit("Platte hinzufügen", (d) => {
      const floor = 0;
      const size = orientation === "horizontal" ? { x: 600, y: 400, z: thickness } : { x: thickness, y: 400, z: 500 };
      const n = addPanel(d, { name: `Holzplatte ${thickness} mm`, size, thicknessAxis: orientation === "horizontal" ? "z" : "x", position: at ?? { x: -300, y: 900, z: floor } });
      id = n.id;
    });
    if (id) st().select([id]);
  },
  addSolid(at?: Vec3) {
    let id = "";
    st().commit("Quader hinzufügen", (d) => {
      id = addSolid(d, { position: at ?? { x: -150, y: 900, z: 0 } }).id;
    });
    if (id) st().select([id]);
  },
  /** Fertiges Kaufteil (Kühlbox, Powerstation) mit Herstellermaßen einfügen, Standard: Laderaummitte auf dem Boden. */
  addProduct(productId: string, at?: Vec3) {
    const pr = findProduct(productId);
    if (!pr) return;
    let id = "";
    st().commit("Bauteil einfügen", (d) => {
      id = addSolid(d, { name: `${pr.manufacturer} ${pr.model}`, size: { ...pr.size }, position: at ?? { x: -pr.size.x / 2, y: 1000, z: 0 }, materialId: "plastic", productId: pr.id }).id;
    });
    if (id) st().select([id]);
  },
  /** Befestiger-Werkzeug ein (Typ wählen) bzw. aus */
  startFastenerTool(fastenerId: string | null) {
    const f = findFastener(fastenerId ?? undefined);
    st().setUi({ fastenerTool: f ? f.id : null, ...(f ? { sketchTool: null, measureMode: false, measurePoints: [] } : {}) });
    if (f) st().toast("info", `${f.label}: auf ein Bauteil oder die Karosserie klicken, um zu setzen. Esc beendet.`);
  },
  /** Setzt einen Befestiger auf eine Fläche (Treffer aus der 3D-Ansicht). */
  placeFastener(fastenerId: string, hit: { at: Vec3; normal: Vec3; parentId: string | null }) {
    let id = "";
    let parentId = hit.parentId;
    // Gesperrte Teile bleiben unverändert: dann an der Karosserie/Welt setzen
    if (parentId && findNode(st().project, parentId)?.locked) parentId = null;
    st().commit("Befestiger setzen", (d) => {
      id = addFastener(d, fastenerId, { parentId, at: hit.at, normal: hit.normal })?.id ?? "";
    });
    if (id) st().select([id]);
  },
  changeFastenerType(id: string, fastenerId: string) {
    st().commit("Befestiger tauschen", (d) => void changeFastener(d, id, fastenerId));
  },
  /** Reihe aus count Befestigern im Abstand spacing (inkl. des gewählten) */
  fastenerRow(id: string, count: number, spacing: number, dir: "u" | "v") {
    let ids: string[] = [];
    st().commit("Befestiger-Reihe", (d) => {
      ids = fastenerRow(d, id, count, spacing, dir);
    });
    if (ids.length) st().toast("success", `${ids.length} weitere gesetzt (Abstand ${spacing} mm).`);
  },
  addCabinet(params: CabinetParams, name?: string, at?: Vec3) {
    let id = "";
    st().commit("Möbel hinzufügen", (d) => {
      id = addCabinet(d, params, { ...(name ? { name } : {}), position: at ?? { x: -params.width / 2, y: 800, z: 0 } }).id;
    });
    if (id) st().select([id]);
  },
  /** Verschiebt die Auswahl um dx/dy/dz mm (Fahrzeugkoordinaten). Gesperrte und generierte Teile bleiben stehen. */
  nudgeSelection(dx: number, dy: number, dz: number) {
    const sel = st().selection.filter((id) => !findNode(st().project, id)?.locked && !isGenerated(id));
    if (!sel.length) return;
    st().commit("Verschieben", (d) => {
      for (const id of sel) {
        const n = findNode(d, id);
        if (!n) continue;
        n.transform.position = { x: n.transform.position.x + dx, y: n.transform.position.y + dy, z: n.transform.position.z + dz };
      }
    });
  },
  /** Dreht die Auswahl um die Hochachse (Z) um ihre Bezugsecke. */
  rotateSelection(deg: number) {
    const sel = st().selection.filter((id) => !findNode(st().project, id)?.locked && !isGenerated(id));
    if (!sel.length) return;
    st().commit("Drehen", (d) => {
      for (const id of sel) {
        const n = findNode(d, id);
        if (!n) continue;
        n.transform.rotation = { ...n.transform.rotation, z: (((n.transform.rotation.z + deg) % 360) + 540) % 360 - 180 };
      }
    });
  },
  /** Skizze übernehmen (ein Undo-Schritt) */
  addSketch(sk: Omit<Sketch, "id" | "name">) {
    st().commit("Skizze", (d) => {
      const list = (d.sketches ??= []);
      const label = sk.kind === "free" ? "Freihand" : sk.kind === "rect" ? "Rechteck" : "Linie";
      const n = list.filter((x) => x.kind === sk.kind).length + 1;
      list.push({ ...sk, id: newId("s"), name: `${label} ${n}` });
    });
  },
  deleteSketch(id: string) {
    st().commit("Skizze löschen", (d) => {
      d.sketches = (d.sketches ?? []).filter((x) => x.id !== id);
    });
  },
  toggleSketch(id: string) {
    st().commit("Skizze ein/aus", (d) => {
      const s = d.sketches?.find((x) => x.id === id);
      if (s) s.visible = !s.visible;
    });
  },
  /** Achsparalleles Rechteck als Holzplatte übernehmen (liegt auf/an der Zeichenebene). */
  sketchToPanel(id: string, thickness = 15) {
    const sk = st().project.sketches?.find((x) => x.id === id);
    const r = sk ? rectInfo(sk) : null;
    if (!sk || !r) return;
    let nid = "";
    st().commit("Platte aus Skizze", (d) => {
      const pl = sk.plane;
      if (pl.kind === "floor" || pl.kind === "height") {
        nid = addPanel(d, { name: `Platte aus ${sk.name}`, size: { x: r.w, y: r.h, z: thickness }, position: { x: r.min.u, y: r.min.v, z: pl.offset }, thicknessAxis: "z" }).id;
      } else {
        const x = pl.kind === "wallLeft" ? pl.offset : pl.offset - thickness;
        nid = addPanel(d, { name: `Platte aus ${sk.name}`, size: { x: thickness, y: r.w, z: r.h }, position: { x, y: r.min.u, z: r.min.v }, thicknessAxis: "x" }).id;
      }
    });
    if (nid) st().select([nid]);
  },
  deleteSelection() {
    const sel = st().selection.filter((id) => !findNode(st().project, id)?.locked);
    if (!sel.length) return;
    // Generierte Teile können nicht einzeln gelöscht werden
    const generated = sel.filter((id) => isGenerated(id));
    if (generated.length) {
      st().toast("error", "Teile einer parametrischen Baugruppe werden über deren Parameter gesteuert. Bitte die Baugruppe löschen oder auflösen.");
      return;
    }
    st().commit("Löschen", (d) => deleteNodes(d, sel));
    st().select([]);
  },
  duplicateSelection() {
    const sel = st().selection;
    if (sel.length !== 1) return;
    let nid: string | null = null;
    st().commit("Duplizieren", (d) => {
      nid = duplicateNode(d, sel[0]!);
    });
    if (nid) st().select([nid]);
  },
  groupSelection() {
    const sel = st().selection;
    if (sel.length < 2) {
      st().toast("info", "Zum Gruppieren mindestens zwei Elemente mit Strg+Klick auswählen.");
      return;
    }
    let gid: string | null = null;
    st().commit("Gruppieren", (d) => {
      gid = groupNodes(d, sel);
    });
    if (gid) st().select([gid]);
  },
  async ungroupSelection() {
    const sel = st().selection;
    const n = sel.length === 1 ? findNode(st().project, sel[0]!) : undefined;
    if (!n || n.type !== "group") return;
    if (n.joint) {
      st().toast("error", "Bewegliche Unterbaugruppen (Schubladen) können nicht aufgelöst werden.");
      return;
    }
    if (n.generator && !(await askConfirm("Die parametrische Baugruppe wird zu freien Einzelteilen. Parameter (z. B. Plattenstärke) wirken danach nicht mehr. Fortfahren?"))) return;
    let kids: string[] = [];
    st().commit("Auflösen", (d) => {
      // generierte Kinder erhalten freie IDs, damit sie normal bearbeitbar sind
      kids = ungroup(d, n.id);
    });
    st().select(kids);
  },
  mirrorSelection() {
    const sel = st().selection;
    if (sel.length !== 1) return;
    let ok = false;
    st().commit("Spiegeln", (d) => {
      ok = mirrorAcrossCenter(d, sel[0]!);
    });
    if (!ok) {
      st().undo();
      st().toast("info", "Spiegeln ist für Platten und parametrische Möbel auf oberster Ebene möglich, die nur um Z gedreht sind.");
    }
  },
  toggleVisibility(id: string) {
    st().commit("Sichtbarkeit", (d) => {
      const n = findNode(d, id);
      if (n) n.visible = !n.visible;
    });
  },
  toggleLock(id: string) {
    st().commit("Sperren", (d) => {
      const n = findNode(d, id);
      if (n) n.locked = !n.locked;
    });
  },
  setAllJoints(open: boolean) {
    for (const n of st().project.nodes) if (n.type === "group" && n.joint) st().animateJoint(n.id, open ? n.joint.max : n.joint.min, 600);
  },
  async exportBomCsv() {
    const p = st().project;
    const csv = bomToCsv(computeBom(p), p.meta.name);
    const r = await exportFile(`${p.meta.name} – Stückliste.csv`, csv, "CSV (Excel)", "csv");
    if (r) st().toast("success", `Stückliste exportiert: ${r}`);
  },
  async exportJson() {
    const p = st().project;
    const r = await exportFile(`${p.meta.name}.json`, serializeProject(p), "JSON", "json");
    if (r) st().toast("success", `JSON exportiert: ${r}`);
  },
  async exportGlb() {
    const root = sceneRootRef.current;
    if (!root) return;
    try {
      const exporter = new GLTFExporter();
      const result = await exporter.parseAsync(root, { binary: true, onlyVisible: true });
      const blob = new Blob([result as ArrayBuffer], { type: "model/gltf-binary" });
      const r = await exportFile(`${st().project.meta.name}.glb`, blob, "glTF binär", "glb");
      if (r) st().toast("success", `GLB exportiert (Meter, Y-oben): ${r}`);
    } catch (e) {
      st().toast("error", `GLB-Export fehlgeschlagen: ${(e as Error).message}`);
    }
  },
};
