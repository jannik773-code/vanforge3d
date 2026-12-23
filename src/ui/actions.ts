import { askConfirm } from "./confirm";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { addCabinet, addFastener, addPanel, addSolid, changeFastener, createProject, fastenerRow, deleteNodes, duplicateNode, findNode, groupNodes, mirrorAcrossCenter, ungroup } from "../core/project";
import { bomToCsv, computeBom } from "../core/bom";
import type { CabinetParams, Project, Vec3 } from "../core/model";
import { serializeProject } from "../core/serialization";
import { freeFloorSpot } from "../core/freeSpot";
import { roofSpots } from "../core/roofMount";
import { findProduct, productName, type ProductSpec } from "../core/products";
import { rectInfo, toUV, type Sketch } from "../core/sketch";
import { setPanelCut } from "../core/project";
import { glueToSurface, nearestSurface, type GlueSurface } from "../core/glue";
import { buildWallCladding, claddingMaterial, gluedWallDepth, wallSurfaceFor, type CladdingMode } from "../core/wallCladding";
import { applyFeltInlayCladding, type FeltInlayOptions } from "../core/claddingPresets";
import { projectGeometry } from "../vehicle/geometry";
import { measurementsOf } from "../vehicle/resolve";
import { hasReferenceContour } from "../vehicle/contour";
import { newProjectVehicle } from "../state/myVehicle";
import { findFastener } from "../core/fasteners";
import { newId } from "../core/ids";
import { fixFlap, flapInfo, frontOfHandle, naturalDirection, setFlapDirection } from "../core/flaps";
import type { FlapDirection } from "../core/flapJoint";
import { clearAutosave, exportFile, openProjectFile, saveProjectFile, writeAutosave } from "../io/files";
import type { Concept } from "../core/buildGenerator";
import { useGenerator } from "../state/generator";
import { prepareProject, useStore } from "../state/store";
import { sceneRootRef } from "../viewport/registry";
import { getLang, persistLang, tr, type Lang } from "../core/i18n";

const st = () => useStore.getState();

/** Vehicle geometry of the current project (for actions outside React) */
function vehicleNow() {
  const p = st().project;
  try {
    return { measurements: measurementsOf(p), geometry: projectGeometry(p) };
  } catch (e) {
    st().toast("error", tr("Fahrzeuggeometrie nicht verfügbar: {0}", (e as Error).message));
    return null;
  }
}

/** Does the node belong (as a child) to a parametric assembly? */
export function isGenerated(id: string): boolean {
  const p = st().project;
  let cur = findNode(p, id);
  while (cur && cur.parentId) {
    const parent = findNode(p, cur.parentId);
    if (parent && parent.type === "group" && (parent.generator || parent.furniture)) return true;
    cur = parent;
  }
  return false;
}

async function confirmDiscard(): Promise<boolean> {
  if (!st().dirty) return true;
  return askConfirm(tr("Ungespeicherte Änderungen gehen verloren. Fortfahren?"));
}

export const actions = {
  async newProject() {
    if (!(await confirmDiscard())) return;
    // New projects plan against the body contour of the reference model; generator concepts keep the nominal boxes
    const p = createProject(undefined, newProjectVehicle());
    if (hasReferenceContour(p.vehicle)) p.vehicle.bodyModel = "contour";
    st().replaceProject(p, null);
    clearAutosave();
  },
  /** Shows a generator concept in the 3D view; the user's own build stays untouched until they decide. */
  viewConcept(concept: Concept, letter: string) {
    const base = st().preview?.base ?? st().project;
    const next = prepareProject(concept.candidate.build("day"));
    if (base.versions?.length) next.versions = structuredClone(base.versions);
    st().startPreview(next, { title: concept.candidate.label, results: [], concept: { letter, concept } });
    st().setUi({ dialog: null });
  },
  /** Keeps the viewed concept as a version and returns to the user's build and the other proposals. */
  keepConcept(name: string) {
    const id = st().preview?.concept?.concept.candidate.id;
    const version = st().keepPreviewAsVersion(name);
    if (!id || !version) return;
    useGenerator.getState().markKept(id, version.id);
    st().setUi({ dialog: "generator" });
    st().toast("success", tr("„{0}“ behalten – du findest ihn unter Planung → Varianten.", version.name));
  },
  /** Drops the viewed concept and returns to the user's build and the other proposals. */
  discardConcept() {
    st().discardPreview();
    st().setUi({ dialog: "generator" });
  },
  /** Continues with the viewed concept in place of the user's build (one undo step). */
  applyConcept() {
    const pv = st().preview;
    if (!pv?.concept) return;
    st().acceptPreview();
    // The concept is a new project: saving must not overwrite the file of the previous build
    useStore.setState({ filePath: null });
    st().setUi({ leftTab: "tree" });
    st().toast("info", tr("„{0}“ übernommen.{1}", pv.title, pv.base.nodes.length > 0 ? tr(" Strg+Z holt den vorherigen Ausbau zurück.") : ""));
  },
  /** Loads a complete layout (used by the tests): asks first if something is built already; the previous build stays reachable with undo (Ctrl+Z). */
  async loadLayout(label: string, build: () => Project) {
    const prev = st().project;
    if (prev.nodes.length > 0 && !(await askConfirm(tr("„{0}“ laden? Dein aktueller Ausbau wird ersetzt – mit Rückgängig (Strg+Z) holst du ihn zurück.", label)))) return;
    const ui = st().ui;
    const next = build();
    // Saved versions are the user's alternatives: keep them, so a concept can be compared with them
    if (prev.versions?.length) next.versions = structuredClone(prev.versions);
    st().replaceProject(next, null);
    useStore.setState((s) => ({
      past: prev.nodes.length > 0 ? [prev] : [],
      dirty: prev.nodes.length > 0 || s.dirty,
      // View settings (dimensions, hidden areas, x-ray …) stay as they were
      ui: { ...ui, leftTab: "tree", dialog: null },
    }));
    st().toast("info", tr("{0} geladen – unten links zwischen ☀ Tag und ☾ Nacht umschalten.{1}", label, prev.nodes.length > 0 ? tr(" Strg+Z holt den vorherigen Ausbau zurück.") : ""));
  },
  async open() {
    if (!(await confirmDiscard())) return;
    try {
      const r = await openProjectFile();
      if (!r) return;
      st().replaceProject(r.project, r.path);
      st().toast("success", tr("Projekt geöffnet: {0}", r.path));
    } catch (e) {
      st().toast("error", tr("Öffnen fehlgeschlagen: {0}", (e as Error).message));
    }
  },
  async save(saveAs = false) {
    if (st().preview) {
      st().toast("info", tr("Erst die Vorschau übernehmen oder verwerfen."));
      return;
    }
    try {
      const path = await saveProjectFile(st().project, st().filePath, saveAs);
      if (!path) return;
      st().markSaved(path);
      st().toast("success", tr("Gespeichert: {0}", path));
    } catch (e) {
      st().toast("error", tr("Speichern fehlgeschlagen: {0}", (e as Error).message));
    }
  },
  addPanel(thickness: number, orientation: "horizontal" | "vertical" = "horizontal", at?: Vec3) {
    let id = "";
    st().commit(tr("Platte hinzufügen"), (d) => {
      const floor = 0;
      const size = orientation === "horizontal" ? { x: 600, y: 400, z: thickness } : { x: thickness, y: 400, z: 500 };
      const n = addPanel(d, { name: `Holzplatte ${thickness} mm`, size, thicknessAxis: orientation === "horizontal" ? "z" : "x", position: at ?? { x: -300, y: 900, z: floor } });
      id = n.id;
    });
    if (id) st().select([id]);
  },
  /** Armaflex piece of fixed size glued flat to the sheet metal (surface nearest to the drop point, otherwise left wall) */
  addArmaflex(thickness: number, len = 500, height = 300, at?: Vec3) {
    const geo = vehicleNow();
    if (!geo) return;
    let id = "";
    st().commit(tr("Armaflex aufkleben"), (d) => {
      const surface = at ? nearestSurface(geo.geometry, at) : "wallLeft";
      const matId = d.materials.some((m) => m.id === "armaflex-sk") ? "armaflex-sk" : "armaflex";
      const n = addPanel(d, { name: `Armaflex ${thickness} mm`, size: { x: thickness, y: len, z: height }, thicknessAxis: "x", materialId: matId, position: at ? { x: at.x, y: at.y - len / 2, z: at.z - height / 2 } : { x: 0, y: 900, z: 450 }, grain: "none" });
      glueToSurface(n, geo.geometry, surface);
      id = n.id;
    });
    if (id) st().select([id]);
  },
  /** Glues the selected panels flat to wall/roof/floor */
  glueSelection(surface: GlueSurface) {
    const geo = vehicleNow();
    if (!geo) return;
    const sel = st().selection.filter((id) => {
      const n = findNode(st().project, id);
      return n?.type === "part" && n.parentId === null && !n.locked;
    });
    if (!sel.length) {
      st().toast("error", tr("Nur freie Einzelteile (nicht in einer Baugruppe) lassen sich ankleben."));
      return;
    }
    st().commit(tr("Ankleben"), (d) => {
      for (const id of sel) {
        const n = findNode(d, id);
        if (n && n.type === "part") glueToSurface(n, geo.geometry, surface);
      }
    });
  },
  /** Single lining panel glued to the nearest wall */
  addCladdingPanel(at?: Vec3) {
    const geo = vehicleNow();
    if (!geo) return;
    let id = "";
    st().commit(tr("Verkleidungsplatte"), (d) => {
      const { materialId, thickness } = claddingMaterial(d);
      const n = addPanel(d, { name: `Verkleidung ${thickness} mm`, size: { x: thickness, y: 500, z: 400 }, thicknessAxis: "x", materialId, position: at ? { x: at.x, y: at.y - 250, z: at.z - 200 } : { x: 0, y: 900, z: 400 } });
      const s = at ? nearestSurface(geo.geometry, at) : "wallLeft";
      glueToSurface(n, geo.geometry, s === "floor" ? "wallLeft" : s);
      id = n.id;
    });
    if (id) st().select([id]);
  },
  /** Wall lining as cut panels: into the sheet-metal fields or a whole wall with a wheel-arch notch */
  addWallCladding(mode: CladdingMode) {
    const geo = vehicleNow();
    if (!geo) return;
    let gid = "";
    let count = 0;
    st().commit(mode === "fields" ? tr("Blechfelder verkleiden") : tr("Seitenwände verkleiden"), (d) => {
      const { materialId, thickness } = claddingMaterial(d);
      const panels = buildWallCladding(geo.geometry, geo.measurements, mode, thickness, 5, gluedWallDepth(d, geo.geometry), wallSurfaceFor(d, geo.geometry, geo.measurements));
      if (!panels.length) return;
      gid = newId("g");
      d.nodes.push({ id: gid, type: "group", name: mode === "fields" ? tr("Verkleidung Blechfelder") : tr("Wandverkleidung (Zuschnitt)"), parentId: null, transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } }, visible: true, locked: false });
      for (const p of panels) addPanel(d, { name: p.name, parentId: gid, size: { x: thickness, y: p.w, z: p.h }, thicknessAxis: "x", materialId, position: { x: p.x, y: p.y, z: p.z }, mount: "body", ...(p.cut ? { cut: p.cut } : {}) });
      count = panels.length;
    });
    if (gid) {
      st().select([gid]);
      st().toast("success", tr("{0} Verkleidungsplatten erzeugt – jede lässt sich einzeln zuschneiden (Platte wählen, „✂ Zuschnitt bearbeiten“).", count));
    }
  },
  /** Wall cladding preset "felt + wood inlays": replaces earlier wall cladding, one undo step. */
  applyFeltInlayCladding(opts?: FeltInlayOptions) {
    const geo = vehicleNow();
    if (!geo) return;
    let res: ReturnType<typeof applyFeltInlayCladding> | null = null;
    st().commit(tr("Wandverkleidung: Filz + Holzeinlagen"), (d) => {
      res = applyFeltInlayCladding(d, geo.measurements, opts);
    });
    const r = res as ReturnType<typeof applyFeltInlayCladding> | null;
    if (!r) return;
    st().select([r.groupId]);
    st().toast(
      "success",
      tr("Wandverkleidung angelegt: {0} Holzeinlagen, {1} Serviceblenden, Filz auf Säulen und Radkästen – ca. {2} € (Aufstellung im Reiter „Projekt“).", r.panels, r.covers, Math.round(r.total).toLocaleString()) +
        (r.replacedGroups || r.disabledLayers ? " " + tr("Vorherige Wandverkleidung bzw. Wandschichten ersetzt (Strg+Z macht es rückgängig).") : ""),
    );
  },
  addSolid(at?: Vec3) {
    let id = "";
    st().commit(tr("Quader hinzufügen"), (d) => {
      id = addSolid(d, { position: at ?? { x: -150, y: 900, z: 0 } }).id;
    });
    if (id) st().select([id]);
  },
  /** Inserts a bought part (cooler, power station) with the manufacturer's dimensions, default: middle of the cargo floor. */
  addProduct(productId: string, at?: Vec3) {
    const pr = findProduct(productId);
    if (!pr) return;
    // Solar modules always go onto the roof, wherever they are dropped
    if (pr.kind === "solar") return actions.addProducts([{ productId, count: 1 }]);
    let id = "";
    st().commit(tr("Bauteil einfügen"), (d) => {
      id = addSolid(d, { name: productName(pr), size: { ...pr.size }, position: at ?? { x: -pr.size.x / 2, y: 1000, z: 0 }, materialId: "plastic", productId: pr.id }).id;
    });
    if (id) st().select([id]);
  },
  /** Puts several bought parts into the cargo space as one undo step, each on a free spot of the floor. */
  addProducts(items: { productId: string; count: number }[]) {
    const vehicle = vehicleNow();
    if (!vehicle) return;
    const ids: string[] = [];
    let onRoof = 0;
    let noRoom = 0;
    const place = (d: Project, pr: ProductSpec, size: Vec3, position: Vec3) => ids.push(addSolid(d, { name: productName(pr), size: { ...size }, position, materialId: "plastic", productId: pr.id }).id);
    st().commit(tr("Geräte einbauen"), (d) => {
      for (const { productId, count } of items) {
        const pr = findProduct(productId);
        if (!pr) continue;
        if (pr.kind === "solar") {
          const spots = roofSpots(d, vehicle.geometry, pr.size, count);
          for (const s of spots) place(d, pr, s.size, s.position);
          onRoof += spots.length;
          noRoom += count - spots.length;
        } else for (let i = 0; i < count; i++) place(d, pr, pr.size, freeFloorSpot(d, vehicle.geometry, pr.size));
      }
    });
    if (ids.length) st().select(ids);
    const inside = ids.length - onRoof;
    const text = [
      inside === 1 ? tr("Gerät in den Laderaum gestellt. Zieh es in der 3D-Ansicht an seinen Platz.") : inside > 1 ? tr("{0} Geräte in den Laderaum gestellt. Zieh sie in der 3D-Ansicht an ihren Platz.", inside) : "",
      onRoof === 1 ? tr("Solarmodul aufs Dach gesetzt.") : onRoof > 1 ? tr("{0} Solarmodule aufs Dach gesetzt.", onRoof) : "",
      noRoom === 1 ? tr("Für ein Solarmodul ist auf dem Dach kein Platz mehr.") : noRoom > 1 ? tr("Für {0} Solarmodule ist auf dem Dach kein Platz mehr.", noRoom) : "",
    ].filter(Boolean);
    if (text.length) st().toast(noRoom ? "info" : "success", text.join(" "));
  },
  /** Measuring tool ("Zollstock") on/off; switches the drawing and fastener tools off. Finished lines stay. */
  setMeasureMode(on: boolean) {
    st().setUi(on ? { measureMode: true, measureStart: null, sketchTool: null, fastenerTool: null } : { measureMode: false, measureStart: null });
  },
  /** Finishes a measuring line from the pending start point to b. */
  addMeasureLine(a: Vec3, b: Vec3) {
    const ui = st().ui;
    st().setUi({ measureStart: null, measureLines: [...ui.measureLines, { id: newId("m"), a, b }] });
  },
  removeMeasureLine(id: string | null) {
    st().setUi({ measureLines: id ? st().ui.measureLines.filter((l) => l.id !== id) : [] });
  },
  /** Fastener tool on (choose a type) or off */
  startFastenerTool(fastenerId: string | null) {
    const f = findFastener(fastenerId ?? undefined);
    st().setUi({ fastenerTool: f ? f.id : null, ...(f ? { sketchTool: null, measureMode: false, measureStart: null } : {}) });
    if (f) st().toast("info", tr("{0}: auf ein Bauteil oder die Karosserie klicken, um zu setzen. Esc beendet.", tr(f.label)));
  },
  /** Places a fastener on a surface (hit from the 3D view). */
  placeFastener(fastenerId: string, hit: { at: Vec3; normal: Vec3; parentId: string | null }) {
    let id = "";
    let parentId = hit.parentId;
    // Locked parts stay unchanged: then attach to the body/world
    if (parentId && findNode(st().project, parentId)?.locked) parentId = null;
    st().commit(tr("Befestiger setzen"), (d) => {
      id = addFastener(d, fastenerId, { parentId, at: hit.at, normal: hit.normal })?.id ?? "";
    });
    if (id) st().select([id]);
  },
  changeFastenerType(id: string, fastenerId: string) {
    st().commit(tr("Befestiger tauschen"), (d) => void changeFastener(d, id, fastenerId));
  },
  /** Row of count fasteners at the given spacing (including the selected one) */
  fastenerRow(id: string, count: number, spacing: number, dir: "u" | "v") {
    let ids: string[] = [];
    st().commit(tr("Befestiger-Reihe"), (d) => {
      ids = fastenerRow(d, id, count, spacing, dir);
    });
    if (ids.length) st().toast("success", tr("{0} weitere gesetzt (Abstand {1} mm).", ids.length, spacing));
  },
  addCabinet(params: CabinetParams, name?: string, at?: Vec3) {
    let id = "";
    st().commit(tr("Möbel hinzufügen"), (d) => {
      id = addCabinet(d, params, { ...(name ? { name } : {}), position: at ?? { x: -params.width / 2, y: 800, z: 0 } }).id;
    });
    if (id) st().select([id]);
  },
  /** Moves the selection by dx/dy/dz mm (vehicle coordinates). Locked and generated parts stay put. */
  nudgeSelection(dx: number, dy: number, dz: number) {
    const sel = st().selection.filter((id) => !findNode(st().project, id)?.locked && !isGenerated(id));
    if (!sel.length) return;
    st().commit(tr("Verschieben"), (d) => {
      for (const id of sel) {
        const n = findNode(d, id);
        if (!n) continue;
        n.transform.position = { x: n.transform.position.x + dx, y: n.transform.position.y + dy, z: n.transform.position.z + dz };
      }
    });
  },
  /** Rotates the selection about the vertical axis (Z) around its reference corner. */
  rotateSelection(deg: number) {
    const sel = st().selection.filter((id) => !findNode(st().project, id)?.locked && !isGenerated(id));
    if (!sel.length) return;
    st().commit(tr("Drehen"), (d) => {
      for (const id of sel) {
        const n = findNode(d, id);
        if (!n) continue;
        n.transform.rotation = { ...n.transform.rotation, z: (((n.transform.rotation.z + deg) % 360) + 540) % 360 - 180 };
      }
    });
  },
  /** Applies the sketch (one undo step) */
  addSketch(sk: Omit<Sketch, "id" | "name">) {
    st().commit(tr("Skizze"), (d) => {
      const list = (d.sketches ??= []);
      const label = sk.kind === "free" ? tr("Freihand") : sk.kind === "rect" ? tr("Rechteck") : tr("Linie");
      const n = list.filter((x) => x.kind === sk.kind).length + 1;
      list.push({ ...sk, id: newId("s"), name: `${label} ${n}` });
    });
  },
  deleteSketch(id: string) {
    st().commit(tr("Skizze löschen"), (d) => {
      d.sketches = (d.sketches ?? []).filter((x) => x.id !== id);
    });
  },
  toggleSketch(id: string) {
    st().commit(tr("Skizze ein/aus"), (d) => {
      const s = d.sketches?.find((x) => x.id === id);
      if (s) s.visible = !s.visible;
    });
  },
  /** Applies an axis-parallel rectangle as a wooden panel (lies on/against the drawing plane). */
  sketchToPanel(id: string, thickness = 15) {
    const sk = st().project.sketches?.find((x) => x.id === id);
    if (sk && !rectInfo(sk) && sk.closed && sk.points.length >= 3) {
      // geschlossene Skizze beliebiger Form -> zugeschnittene Platte (Kontur = Skizze)
      let nid = "";
      st().commit(tr("Formplatte aus Skizze"), (d) => {
        const pl = sk.plane;
        const uv = sk.points.map((p) => toUV(pl, p));
        const wall = pl.kind === "wallLeft" || pl.kind === "wallRight";
        const n = wall
          ? addPanel(d, { name: `Formplatte aus ${sk.name}`, size: { x: thickness, y: 1, z: 1 }, position: { x: pl.kind === "wallLeft" ? pl.offset : pl.offset - thickness, y: 0, z: 0 }, thicknessAxis: "x" })
          : addPanel(d, { name: `Formplatte aus ${sk.name}`, size: { x: 1, y: 1, z: thickness }, position: { x: 0, y: 0, z: pl.offset }, thicknessAxis: "z" });
        setPanelCut(n, { outline: uv.map((q) => ({ u: Math.round(q.u * 10) / 10, v: Math.round(q.v * 10) / 10 })) });
        nid = n.id;
      });
      if (nid) st().select([nid]);
      return;
    }
    const r = sk ? rectInfo(sk) : null;
    if (!sk || !r) return;
    let nid = "";
    st().commit(tr("Platte aus Skizze"), (d) => {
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
    // Generated parts cannot be deleted one by one
    const generated = sel.filter((id) => isGenerated(id));
    if (generated.length) {
      st().toast("error", tr("Teile einer parametrischen Baugruppe werden über deren Parameter gesteuert. Bitte die Baugruppe löschen oder auflösen."));
      return;
    }
    st().commit(tr("Löschen"), (d) => deleteNodes(d, sel));
    st().select([]);
  },
  duplicateSelection() {
    const sel = st().selection;
    if (sel.length !== 1) return;
    let nid: string | null = null;
    st().commit(tr("Duplizieren"), (d) => {
      nid = duplicateNode(d, sel[0]!);
    });
    if (nid) st().select([nid]);
  },
  groupSelection() {
    const sel = st().selection;
    if (sel.length < 2) {
      st().toast("info", tr("Zum Gruppieren mindestens zwei Elemente mit Strg+Klick auswählen."));
      return;
    }
    let gid: string | null = null;
    st().commit(tr("Gruppieren"), (d) => {
      gid = groupNodes(d, sel);
    });
    if (gid) st().select([gid]);
  },
  async ungroupSelection() {
    const sel = st().selection;
    const n = sel.length === 1 ? findNode(st().project, sel[0]!) : undefined;
    if (!n || n.type !== "group") return;
    if (n.joint) {
      st().toast("error", tr("Bewegliche Unterbaugruppen (Schubladen) können nicht aufgelöst werden."));
      return;
    }
    if ((n.generator || n.furniture) && !(await askConfirm(tr("Die parametrische Baugruppe wird zu freien Einzelteilen. Parameter (z. B. Plattenstärke) wirken danach nicht mehr. Fortfahren?")))) return;
    let kids: string[] = [];
    st().commit(tr("Auflösen"), (d) => {
      // generierte Kinder erhalten freie IDs, damit sie normal bearbeitbar sind
      kids = ungroup(d, n.id);
    });
    st().select(kids);
  },
  mirrorSelection() {
    const sel = st().selection;
    if (sel.length !== 1) return;
    let ok = false;
    st().commit(tr("Spiegeln"), (d) => {
      ok = mirrorAcrossCenter(d, sel[0]!);
    });
    if (!ok) {
      st().undo();
      st().toast("info", tr("Spiegeln ist für Platten und parametrische Möbel auf oberster Ebene möglich, die nur um Z gedreht sind."));
    }
  },
  toggleVisibility(id: string) {
    st().commit(tr("Sichtbarkeit"), (d) => {
      const n = findNode(d, id);
      if (n) n.visible = !n.visible;
    });
  },
  toggleLock(id: string) {
    st().commit(tr("Sperren"), (d) => {
      const n = findNode(d, id);
      if (n) n.locked = !n.locked;
    });
  },
  /** Opening direction of flaps (fixed fronts become flaps); "fixed" turns them back into fixed fronts. */
  setFlaps(ids: string[], dir: FlapDirection | "fixed"): string[] {
    let geometry: ReturnType<typeof projectGeometry> | undefined;
    try {
      geometry = projectGeometry(st().project);
    } catch {
      /* without a vehicle geometry the flap simply opens fully */
    }
    const out: string[] = [];
    st().commit(
      tr("Klappe"),
      (d) => {
        for (const id of ids) {
          const done = dir === "fixed" ? fixFlap(d, id) : setFlapDirection(d, id, dir, geometry);
          if (done) out.push(done);
        }
      },
      { bothModes: true },
    );
    return out;
  },
  /** Click on the handle of a front that is still fixed: it becomes a flap, hinged opposite its handle, and opens. */
  openFrontOf(handleId: string): boolean {
    const front = frontOfHandle(st().project, handleId);
    if (!front) return false;
    for (const id of actions.setFlaps([front], naturalDirection(st().project, front))) actions.moveFlaps([id], true);
    return true;
  },
  moveFlaps(ids: string[], open: boolean) {
    for (const id of ids) {
      const f = flapInfo(st().project, id);
      if (f) st().animateJoint(id, open ? f.group.joint!.max : f.group.joint!.min);
    }
  },
  setAllJoints(open: boolean) {
    for (const n of st().project.nodes) if (n.type === "group" && n.joint) st().animateJoint(n.id, open ? n.joint.max : n.joint.min, 600);
  },
  async exportBomCsv() {
    const p = st().project;
    const csv = bomToCsv(computeBom(p), p.meta.name);
    const r = await exportFile(tr("{0} – Stückliste.csv", tr(p.meta.name)), csv, tr("CSV (Excel)"), "csv");
    if (r) st().toast("success", tr("Stückliste exportiert: {0}", r));
  },
  /** Switches the UI language: the current state goes to the autosave, which the reloaded app restores. */
  async switchLanguage(lang: Lang) {
    if (lang === getLang()) return;
    await writeAutosave(useStore.getState().project).catch(() => {});
    persistLang(lang);
    useStore.setState({ dirty: false });
    const url = new URL(location.href);
    url.searchParams.delete("lang");
    location.replace(url.toString());
  },
  async exportJson() {
    const p = st().project;
    const r = await exportFile(`${p.meta.name}.json`, serializeProject(p), "JSON", "json");
    if (r) st().toast("success", tr("JSON exportiert: {0}", r));
  },
  async exportGlb() {
    const root = sceneRootRef.current;
    if (!root) return;
    try {
      const exporter = new GLTFExporter();
      const result = await exporter.parseAsync(root, { binary: true, onlyVisible: true });
      const blob = new Blob([result as ArrayBuffer], { type: "model/gltf-binary" });
      const r = await exportFile(`${st().project.meta.name}.glb`, blob, tr("glTF binär"), "glb");
      if (r) st().toast("success", tr("GLB exportiert (Meter, Y-oben): {0}", r));
    } catch (e) {
      st().toast("error", tr("GLB-Export fehlgeschlagen: {0}", (e as Error).message));
    }
  },
};
