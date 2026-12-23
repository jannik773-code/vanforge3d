import { useEffect, useMemo } from "react";
import { DoubleSide, Matrix4 } from "three";
import { Edges, Html, Line } from "@react-three/drei";
import type { VehicleGeometry, VehicleSolid } from "../vehicle/geometry";
import { isUnconfirmed, STATUS_LABEL } from "../vehicle/types";
import { useStore, type VehicleZoneToggle } from "../state/store";
import type { Material } from "../core/model";
import type { ResolvedMeasurement } from "../vehicle/types";
import { partPointer } from "./registry";
import { windowHolePatch } from "./windowModel";
import { CargoInterior } from "./CargoInterior";
import { CabInterior, VanExterior, vanDims } from "./VanModel";
import { lookOf, makeBoxGeometry, makeSweepGeometry, surfaceOf, texturesFor, tileOf, type Look } from "./materialLook";
import { FELT_INLAY_ROLE } from "../core/claddingPresets";
import { tr } from "../core/i18n";
import { useVehicleAsset, VehicleModel } from "./VehicleModel";
import { DatumMarkers, SpaceSlice } from "./BodyOverlays";
import { referenceContour } from "../vehicle/contour";
import { variantOf } from "../vehicle/resolve";

/** Ruhige, helle Fahrzeugdarstellung: Karosserie hellgrau, unbestätigte Teile warm getönt. */
const COLORS = {
  confirmed: "#e6e9ed",
  derived: "#dde1e6",
  estimated: "#ece5da",
  opening: "#2fa56a",
  service: "#e8a33d",
  seat: "#4a4f57",
  floor: "#c4c9cf",
};

function zoneToggle(s: VehicleSolid): VehicleZoneToggle {
  if (s.kind === "opening" || s.kind === "service") return "openings";
  if (s.kind === "layer") return "layers";
  if (s.kind === "wheelarch") return "arches";
  switch (s.zone) {
    case "roof":
      return "roof";
    case "wallLeft":
      return "wallLeft";
    case "wallRight":
      return "wallRight";
    case "rear":
      return "rear";
    case "cab":
      return "cab";
    case "floor":
      return "floor";
    default:
      return "layers";
  }
}

function SolidMesh({ s, xray, layerColor, layerLook, layerGrain = 0, exterior, ghost = false }: { s: VehicleSolid; xray: boolean; layerColor?: string | undefined; layerLook?: Look | undefined; layerGrain?: 0 | 1; exterior: boolean; ghost?: boolean }) {
  const select = useStore((st) => st.select);
  const unconfirmed = isUnconfirmed(s.status);
  let color = s.status === "BESTAETIGT" || s.status === "GEMESSEN" ? COLORS.confirmed : unconfirmed ? COLORS.estimated : COLORS.derived;
  if (s.kind === "seat") color = unconfirmed ? COLORS.estimated : COLORS.seat;
  if (s.kind === "opening") color = COLORS.opening;
  if (s.kind === "service") color = COLORS.service;
  if (s.zone === "floor" && s.kind === "body") color = COLORS.floor;
  if (s.kind === "layer") {
    color = layerColor ?? "#c9a86b";
  }
  // Karosserie standardmäßig halbtransparent, damit Möbel sichtbar bleiben; Röntgen nochmals deutlich transparenter
  // Sitze und Armaturentafel werden als Modell gezeichnet; der Quader bleibt als dezente Freihaltehülle sichtbar.
  const envelope = s.kind === "seat" || s.id === "dashboard";
  const bodyShell = s.kind === "body" && s.zone !== "floor" && !envelope;
  const opacity = envelope ? 0.035 : s.kind === "opening" ? 0.05 : s.kind === "service" ? 0.14 : xray ? 0.12 : s.kind === "layer" ? (s.layerPart || s.support ? 1 : 0.9) : s.zone === "floor" ? 1 : exterior && bodyShell ? 0.1 : unconfirmed ? 0.22 : 0.28;
  const tex = useMemo(() => (s.kind === "layer" && layerLook && layerColor ? texturesFor(layerLook, layerColor) : null), [s.kind, layerLook, layerColor]);
  const map = tex?.map ?? null;
  const surf = layerLook ? surfaceOf(layerLook) : null;
  if (map) color = "#ffffff";
  const solidLook: Look | undefined = s.kind === "layer" ? layerLook : undefined;
  const geo = useMemo(() => {
    const tile = solidLook ? tileOf(solidLook) : 1000;
    return s.sweep ? makeSweepGeometry(s.sweep, s.size, tile, layerGrain, s.id) : makeBoxGeometry(s.size, tile, layerGrain, s.id);
  }, [s.size, s.sweep, s.id, solidLook, layerGrain]);
  useEffect(() => () => geo.dispose(), [geo]);
  const matrix = useMemo(() => new Matrix4().copy(s.matrix).multiply(new Matrix4().makeTranslation(s.size.x / 2, s.size.y / 2, s.size.z / 2)), [s]);
  // Fensterausschnitte auch in Wand, Dämmung und Verkleidung (Durchblick von innen und außen)
  const holePatch = useMemo(() => windowHolePatch(matrix), [matrix]);
  return (
    <mesh
      matrixAutoUpdate={false}
      matrix={matrix}
      geometry={geo}
      receiveShadow
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const st = useStore.getState();
        if (st.ui.sketchTool || st.ui.fastenerTool || st.ui.measureMode) return;
        // Halbtransparente Karosserie darf Klicks auf dahinterliegende Möbel nicht abfangen:
        // Ereignis weiterreichen; nur wenn kein Bauteil getroffen wurde, Auswahl aufheben.
        const stamp = e.nativeEvent.timeStamp;
        setTimeout(() => {
          if (partPointer.lastTimeStamp !== stamp) select([]);
        }, 0);
      }}
      userData={{ vehicleSolid: s.id, label: s.label, surfaceProxy: ghost && s.kind !== "opening" && s.kind !== "service" && !envelope }}
    >
      {ghost ? (
        // Realistischer Laderaum sichtbar: Planungsquader nur noch als unsichtbare Klickfläche (Messen, Auswahl)
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      ) : (
      <meshStandardMaterial key={map ? "tex" : "plain"} onBeforeCompile={holePatch} customProgramCacheKey={() => "vf-wh"} color={color} map={map} normalMap={tex?.normal ?? null} roughnessMap={tex?.roughness ?? null} transparent={opacity < 1} opacity={opacity} depthWrite={opacity > 0.6} side={DoubleSide} roughness={s.kind === "seat" ? 0.95 : map && surf ? surf.roughness : 0.55} metalness={map && surf ? surf.metalness : 0} envMapIntensity={0.5} />
      )}
      {!ghost && s.kind !== "opening" && s.kind !== "service" && !envelope && <Edges color={unconfirmed ? "#b9a68a" : "#9aa1aa"} threshold={15} transparent opacity={exterior && bodyShell ? 0.35 : 1} />}
      {!ghost && envelope && <Edges color="#c3b59f" threshold={15} transparent opacity={0.45} />}
      {!ghost && s.kind === "opening" && <Edges color="#86cfa6" />}
      {!ghost && s.kind === "service" && <Edges color="#d08a1f" />}
    </mesh>
  );
}

export function VehicleView({ geometry, measurements, night = false }: { geometry: VehicleGeometry; measurements: Map<string, ResolvedMeasurement>; night?: boolean }) {
  const hiddenRaw = useStore((s) => s.ui.hidden);
  const xray = useStore((s) => s.ui.xray);
  const view = useStore((s) => s.ui.view);
  const transparency = useStore((s) => s.ui.bodyTransparency);
  // Blech (nahezu) deckend: geschlossenes Auto – Planungshilfen im Innenraum und Maßbeschriftungen ausblenden
  const showDims = useStore((s) => s.ui.showDimensions);
  // Laderaum wie im Original (Sicken, Verkleidungen …), sobald das Blech deckend ist oder man innen steht
  const realistic = !xray && (view === "eye" || transparency <= 10);
  // Deckendes Auto: das Außendach ist ohnehin zu sehen – „Dach aus“ darf dann nicht die Decke innen
  // (Deckenverkleidung, Dachblech mit Spriegeln) verschwinden lassen.
  const hidden = useMemo(() => (realistic && hiddenRaw.roof ? { ...hiddenRaw, roof: false } : hiddenRaw), [realistic, hiddenRaw]);
  const closedCar = !hidden.exterior && !xray && view !== "eye" && transparency <= 10;
  // Beschriftungen beim geschlossenen Auto nur per CSS ausblenden (Html-Labels nicht aushängen)
  useEffect(() => {
    document.body.classList.toggle("vf-closed-car", closedCar);
    return () => document.body.classList.remove("vf-closed-car");
  }, [closedCar]);
  // Maße aus: Beschriftungen ebenfalls nur ausblenden (Aushängen der Html-Labels führt in drei zu DOM-Fehlern)
  useEffect(() => {
    document.body.classList.toggle("vf-no-dims", !showDims);
    return () => document.body.classList.remove("vf-no-dims");
  }, [showDims]);
  const layers = useStore((s) => s.project.layers);
  // The felt + inlay cladding preset covers pillars and wall details with felt pieces (not a layer)
  const feltLined = useStore((s) => s.project.nodes.some((n) => n.type === "group" && n.role === FELT_INLAY_ROLE && n.visible));
  const materials = useStore((s) => s.project.materials);
  const layerMat = (s: VehicleSolid): Material | undefined => {
    const l = layers.find((x) => x.id === s.layerId);
    const id = s.layerPart === "batten" && l?.battens ? l.battens.materialId : s.layerUpper && l?.upperMaterialId ? l.upperMaterialId : l?.materialId;
    return materials.find((m: Material) => m.id === id);
  };
  const layerColor = (s: VehicleSolid): string | undefined => layerMat(s)?.color;
  const visible = geometry.solids.filter((s) => {
    if (s.proxy) return false;
    if (hidden[zoneToggle(s)]) return false;
    // geschlossenes Auto: nur Boden und Ausbauschichten (durch die offene Schiebetür sichtbar)
    if (closedCar && s.zone !== "floor" && s.kind !== "layer") return false;
    if (s.kind === "layer" && s.layerId) {
      const l = layers.find((x) => x.id === s.layerId);
      // Ausgeblendete Wand/Dach blendet auch die zugehörige Verkleidung aus (Blick ins Innere)
      if (l?.zone === "wall" && ((s.id.endsWith("-R") && hidden.wallRight) || (s.id.endsWith("-L") && hidden.wallLeft))) return false;
      if (l?.zone === "ceiling" && hidden.roof) return false;
      return l?.visible !== false;
    }
    return true;
  });
  // Vehicle reference model (variants that ship one): reduced planning file by default, detailed file as quality option
  const modelPref = useStore((s) => s.ui.vehicleModel);
  const vehicle = useStore((s) => s.project.vehicle);
  const hasModel = !!variantOf(vehicle).model;
  const asset = useVehicleAsset(modelPref !== "simple" && hasModel ? modelPref : null);
  const showDatums = useStore((s) => s.ui.showDatums);
  const sliceZ = useStore((s) => s.ui.spaceSliceZ);
  const contour = useMemo(() => geometry.contour ?? (showDatums || sliceZ !== null ? referenceContour(vehicle, measurements) : null), [geometry.contour, vehicle, showDatums, sliceZ, measurements]);
  const archSolid = geometry.solids.find((s) => s.id === "arch-right");
  const { W, Wa, H, L } = geometry.dims;
  const van = useMemo(() => vanDims(measurements), [measurements]);
  const ext = {
    len: measurements.get("ext.length")?.value ?? null,
    width: measurements.get("ext.width")?.value ?? null,
    height: measurements.get("ext.height")?.value ?? null,
    overhang: measurements.get("ext.overhangRear")?.value ?? null,
    arch: measurements.get("arch.centerY")?.value ?? null,
    sill: measurements.get("door.rearSillHeight")?.value ?? null,
  };
  // Außenhülle (vereinfachter Hüllquader) aus bestätigten Außenmaßen; Lage in Y/Z abgeleitet
  const hull = ext.len && ext.width && ext.height && ext.overhang && ext.arch && ext.sill ? { y0: ext.arch - ext.overhang, z0: -ext.sill } : null;
  return (
    <group>
      {visible.map((s) => (
        <SolidMesh key={s.id} s={s} xray={xray} exterior={!hidden.exterior} ghost={asset ? !xray && (s.kind === "body" || s.kind === "wheelarch" || s.kind === "seat") : realistic && (s.kind === "body" || s.kind === "wheelarch")} layerColor={layerColor(s)} layerLook={layerMat(s) ? lookOf(layerMat(s)) : undefined} layerGrain={s.grain ?? (layers.find((x) => x.id === s.layerId)?.direction === "length" ? 1 : 0)} />
      ))}
      {asset && <VehicleModel asset={asset} hidden={hidden} xray={xray} exteriorOff={view === "eye"} transparency={transparency} />}
      {contour && showDatums && <DatumMarkers contour={contour} />}
      {contour && sliceZ !== null && archSolid && (
        <SpaceSlice contour={contour} z={sliceZ} wallBuildUp={geometry.usable.wallBuildUp} arch={{ y0: archSolid.matrix.elements[13]!, y1: archSolid.matrix.elements[13]! + archSolid.size.y, height: archSolid.size.z, half: Wa / 2 }} />
      )}
      {!asset && realistic && (
        <CargoInterior
          geometry={geometry}
          measurements={measurements}
          // Deckenverkleidung vorhanden: Dachblech mit Spriegeln liegt dahinter und würde durchragen
          hidden={layers.some((l) => l.zone === "ceiling" && l.enabled && l.visible !== false) ? { ...hidden, roof: true } : hidden}
          // Wandverkleidung vorhanden: Säulen und Original-Verkleidung liegen dahinter
          wallLined={feltLined || layers.some((l) => l.zone === "wall" && l.enabled && l.visible !== false)}
        />
      )}
      {!asset && van && !hidden.exterior && view !== "eye" && <VanExterior d={van} xray={xray} night={night} />}
      {!asset && !hidden.cab && <CabInterior geometry={geometry} d={van} />}
      {/* Trennwandebene (entfernt) als gestrichelte Markierung */}
      <Line points={[[-W / 2, L, 0], [W / 2, L, 0], [W / 2, L, H], [-W / 2, L, H], [-W / 2, L, 0]]} color="#2f6fe0" dashed dashSize={40} gapSize={30} lineWidth={1} />
      {hidden.exterior && hull && ext.len && ext.width && ext.height && (
        <group>
          <Line
            points={boxLines(-ext.width / 2, hull.y0, hull.z0, ext.width / 2, hull.y0 + ext.len, hull.z0 + ext.height)}
            segments
            color="#9aa1aa"
            lineWidth={1}
            dashed
            dashSize={60}
            gapSize={40}
          />
        </group>
      )}
      {(
        <group visible={showDims && !closedCar}>
          <DimLine a={[-W / 2, -150, 2]} b={[W / 2, -150, 2]} text={tr("{0} mm max. Breite", W)} />
          <DimLine a={[-Wa / 2, -60, 2]} b={[Wa / 2, -60, 2]} text={tr("{0} mm zw. Radkästen", Wa)} />
          <DimLine a={[-W / 2 - 120, 0, 2]} b={[-W / 2 - 120, L, 2]} text={tr("{0} mm Bodenlänge bis Trennwandebene", L)} />
          <DimLine a={[-W / 2 - 60, -40, 0]} b={[-W / 2 - 60, -40, H]} text={tr("{0} mm Höhe", H)} />
          <Html position={[0, L, H + 60]} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
            <div className="scene-label veh info">{tr("Trennwand entfernt – freier Durchgang")}</div>
          </Html>
          {geometry.solids
            .filter((s) => (s.kind === "wheelarch" && !hidden.arches) || (s.id === "opening-side" && !hidden.openings))
            .map((s) => (
              <Html key={s.id} position={[s.matrix.elements[12]! + s.size.x / 2, s.matrix.elements[13]! + s.size.y / 2, s.size.z + s.matrix.elements[14]! + 40]} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
                <div className={`scene-label veh ${isUnconfirmed(s.status) ? "warn" : ""}`}>
                  {tr(s.label)}
                  <br />
                  {STATUS_LABEL[s.status]}
                  {isUnconfirmed(s.status) ? ` ±${s.tolerance} mm` : ""}
                </div>
              </Html>
            ))}
        </group>
      )}
    </group>
  );
}

function boxLines(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): [number, number, number][] {
  const c = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ] as [number, number, number][];
  const e = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
  return e.flatMap(([a, b]) => [c[a!]!, c[b!]!]);
}

export function DimLine({ a, b, text, color = "#2f6fe0" }: { a: [number, number, number]; b: [number, number, number]; text: string; color?: string }) {
  const mid: [number, number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  return (
    <group>
      <Line points={[a, b]} color={color} lineWidth={1.5} />
      <Html position={mid} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
        <div className="scene-label veh dim">{text}</div>
      </Html>
    </group>
  );
}
