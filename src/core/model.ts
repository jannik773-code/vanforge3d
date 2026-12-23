import type { Sketch } from "./sketch";
import type { FurnitureParams } from "./furnitureKit";
/** Datenmodell eines VanForge-Projekts. Alle Längen in mm, Winkel in Grad. */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Transform {
  /** Lage des lokalen Ursprungs im Koordinatensystem des Elternknotens (mm). */
  position: Vec3;
  /** Euler-Winkel in Grad, Reihenfolge XYZ (intrinsisch, wie Three.js "XYZ"). */
  rotation: Vec3;
}

export type Axis = "x" | "y" | "z";

export type JointType = "prismatic" | "revolute";

/** Gelenk eines Gruppenknotens. Der Gelenkwert wirkt NACH der Knotentransformation. */
export interface Joint {
  type: JointType;
  /** Bewegungs- bzw. Drehachse im lokalen System des Knotens (wird normiert). */
  axis: Vec3;
  /** Drehpunkt (nur revolute), lokal in mm. */
  pivot: Vec3;
  /** Untere/obere mechanische Grenze: mm (prismatic) bzw. Grad (revolute). */
  min: number;
  max: number;
  /** Aktueller Wert, immer innerhalb [min, max]. */
  value: number;
  label?: string;
  /** Gelenkwerte für Tag-/Nachtmodus (Umbau Sofa ↔ Bett); ohne Angabe bleibt das Gelenk beim Umschalten unverändert */
  modes?: { day: number; night: number };
}

export type LivingMode = "day" | "night";

export interface EdgeBanding {
  /** Kanten entlang der Länge (vorne/hinten) und Breite (links/rechts) der Platte. */
  front: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
}

export type Grain = "length" | "width" | "none";

export interface CabinetParams {
  kind: "cabinet";
  /** Außenmaße (fixiert): Breite X, Tiefe Y, Höhe Z. */
  width: number;
  depth: number;
  height: number;
  /** Korpusplattenstärke. */
  thickness: number;
  backThickness: number;
  materialId: string;
  drawerCount: number;
  /** Schubladenkasten */
  drawerSideThickness: number;
  drawerBottomThickness: number;
  drawerMaterialId: string;
  /** gewünschte Kastentiefe (Y), wird gegen die verfügbare Innentiefe geprüft */
  drawerDepth: number;
  /** Höhe der Schubladenzarge; 0 = automatisch aus Fronthöhe */
  drawerBoxHeight: number;
  /** Auszugslänge (max. Gelenkwert) */
  extension: number;
  /** seitlicher Einbauraum je Seite für die Führung (Teleskopauszug typ. 12,5 mm) */
  runnerClearance: number;
  /** Fugenmaß Front umlaufend */
  frontGap: number;
  frontThickness: number;
  /**
   * Führung: seitlicher Teleskopauszug (Standard), Schwerlast-Teleskopauszug (seitlich, höher, oft mit Verriegelung)
   * oder Unterflurführung (verdeckt unter dem Kasten).
   */
  slideType: SlideType;
  // ---- Optionale Erweiterungen (Auszug-Editor). Fehlen sie, entspricht das Ergebnis exakt dem bisherigen Generator. ----
  /** Schubladen nebeneinander (1–3, Standard 1). Bei > 1 werden Mittelwände eingesetzt. */
  drawerColumns?: number;
  /** Höhenaufteilung der Reihen von OBEN nach unten als Verhältnis, z. B. [1, 1, 2]. Fehlt/ungültig = gleich hoch. */
  drawerRatios?: number[];
  /** Front eingelegt (bündig im Korpus, Standard) oder aufliegend (deckt die Korpuskanten ab). */
  frontStyle?: FrontStyle;
  /** Griff: Stangengriff (Standard), Knopf, Push-Lock (Druckknopfschloss), Griffloch/-mulde (kein Teil), ohne (Push-to-open). */
  handleStyle?: HandleStyle;
  /** Schienenlänge in mm; fehlt/0 = Kastentiefe */
  slideLength?: number;
  /** Deckel (Standard true). false z. B. unter einer Bettplatte, die selbst den Deckel bildet. */
  topPanel?: boolean;
  /** Cabinet without drawers: one flap as front, opening upwards or downwards; missing = open front. */
  flap?: "up" | "down";
  /** Eigenes Material für Fronten (Standard = Korpusmaterial). */
  frontMaterialId?: string;
}

export type SlideType = "telescopic-side" | "heavy-duty" | "undermount";
export type FrontStyle = "inset" | "overlay";
export type HandleStyle = "bar" | "knob" | "pushlock" | "recess" | "none";

export type GeneratorParams = CabinetParams;

interface NodeBase {
  id: string;
  name: string;
  parentId: string | null;
  transform: Transform;
  visible: boolean;
  locked: boolean;
  /** Nur in diesem Modus vorhanden (z. B. Polster als Sofa bzw. als Matratze). Im anderen Modus ausgeblendet und nicht geprüft. */
  modeOnly?: LivingMode;
  /** Eigene Lage je Wohnmodus (z. B. Tisch tagsüber unten, nachts verstaut). Beim Umschalten wird die gespeicherte Lage übernommen. */
  modeTransforms?: { day?: Transform; night?: Transform };
}

export type PartCategory = "panel" | "solid" | "hardware";

export interface PartNode extends NodeBase {
  type: "part";
  /** Eindeutige, für den Benutzer sichtbare Bauteilnummer, z. B. "P-0007". */
  partNo: string;
  category: PartCategory;
  /** Ausdehnung entlang der lokalen Achsen ab dem lokalen Ursprung (Bezugsecke) in mm. */
  size: Vec3;
  /** Achse der Materialstärke (nur für Platten relevant). */
  thicknessAxis: Axis;
  materialId: string;
  grain: Grain;
  edges: EdgeBanding;
  /** Rolle innerhalb einer generierten Baugruppe, z. B. "side-left". */
  role?: string;
  /** Griff, der per Klick das nächstgelegene Gelenk öffnet/schließt. */
  isHandle?: boolean;
  /** Fertiges Kaufteil (core/products.ts): Gewicht und Quelle laut Hersteller. */
  productId?: string;
  /** Freier Zuschnitt (nur Platten): Kontur + Ausschnitte in der Plattenebene (core/panelCut.ts). Fehlt = Rechteck. */
  cut?: PanelCut;
  /** Liegt an der Karosserie an (z. B. Wandverkleidung im Blechfeld): kein Mindestabstand zur Karosserie verlangt. */
  mount?: "body";
  /** Befestiger (core/fasteners.ts): Schraube, Niete, Einnietmutter … – sitzt auf dem Elternteil bzw. der Karosserie */
  fastenerId?: string;
}

/** Eckpunkt der Zuschnittkontur (mm in der Plattenebene); r = Eckradius (0/fehlt = scharfe Ecke) */
export interface PanelCutPoint {
  u: number;
  v: number;
  r?: number;
}

/** Ausschnitt in der Platte: Rechteck (optional mit Eckradius) oder Kreis (Durchmesser = w); u, v = Mittelpunkt */
export interface PanelCutHole {
  id: string;
  kind: "rect" | "circle";
  u: number;
  v: number;
  w: number;
  h: number;
  r?: number;
}

export interface PanelCut {
  /** Kontur, liegt im Hüllrechteck [0, Breite] × [0, Höhe] der Plattenebene */
  outline: PanelCutPoint[];
  holes?: PanelCutHole[];
}

export interface GroupNode extends NodeBase {
  type: "group";
  /** Parametrischer Generator; Kinder mit role werden aus den Parametern erzeugt. */
  generator?: GeneratorParams;
  /** Furniture kit type (core/furnitureKit.ts); children with role are generated from it. Optional, schema v1. */
  furniture?: FurnitureParams;
  joint?: Joint;
  role?: string;
}

export type SceneNode = PartNode | GroupNode;

export type VerificationStatus = "BESTAETIGT" | "GEMESSEN" | "ABGELEITET" | "GESCHAETZT" | "UNBEKANNT";

export interface MeasurementOverride {
  value: number;
  status: VerificationStatus;
  note?: string;
  verifiedAt: string;
  tolerance: number;
}

export interface BuildLayer {
  id: string;
  label: string;
  /** Wirkungsort der Schicht */
  zone: "floor" | "wall" | "ceiling" | "wheelarch";
  thickness: number;
  materialId: string;
  enabled: boolean;
  visible: boolean;
  /** Verlegerichtung von Dielen/Lamellen bei Boden und Decke: längs (Fahrtrichtung) oder quer; Standard quer */
  direction?: "length" | "cross";
  /** Wände: zweites Material oberhalb der Trennhöhe (z. B. unten Holz, oben Filz); optional */
  upperMaterialId?: string;
  /** Wände: Trennhöhe in mm über fertigem Boden (nur mit upperMaterialId) */
  splitHeight?: number;
  /**
   * Floor and ceiling: substructure of single battens; materialId is then the insulation between them (e.g. Armaflex).
   * Batten direction = direction (default: across on the floor, lengthwise on the ceiling). null = deliberately none.
   */
  battens?: BattenSpec | null;
  /** Ceiling: false = flat lining under the lowest roof bow; default follows the curve of the roof */
  curved?: boolean;
}

/** Battens of a floor or ceiling substructure (height = layer thickness). */
export interface BattenSpec {
  /** Lattenbreite in mm */
  width: number;
  /** größter Achsabstand in mm */
  spacing: number;
  /** Holz der Latten */
  materialId: string;
}

export interface Material {
  id: string;
  name: string;
  /** kg/m³ – Richtwert, Gewichte daraus sind GESCHÄTZT */
  density: number;
  color: string;
  kind: "wood" | "metal" | "plastic" | "textile" | "foam" | "other";
  /** Preis je m² (Platten) bzw. kg (sonstige); null = unbekannt */
  pricePerM2: number | null;
  defaultThickness?: number;
  sheetFormat?: { length: number; width: number } | null;
  builtin: boolean;
  /** Oberflächenbild (prozedurale Textur), z. B. "wood-cathedral", "felt", "slats"; optional */
  finish?: string;
  /** Rubrik in der Materialauswahl, z. B. "Holz dunkel"; optional */
  category?: string;
}

export interface ProjectSettings {
  /** Mindestabstand Möbel ↔ Karosserie/Verkleidung */
  minClearanceBody: number;
  /** Mindestabstand zwischen beweglichen Bauteilen und Umgebung */
  minClearanceMoving: number;
  gridMm: number;
  snapEnabled: boolean;
  rotationSnapDeg: number;
  /** Schrittweite der Bewegungsprüfung (mm bzw. Grad) */
  motionStep: number;
  /** Fertigungstoleranz, nur informativ in Stücklisten */
  manufacturingTolerance: number;
}

/** Ein Schritt der Umbau-Animation: out = ausblenden, in = einblenden, move = Lage je Modus, joint = Gelenk. Zeiten in ms. */
export interface ModeAnimStep {
  nodeId: string;
  kind: "out" | "in" | "move" | "joint";
  start: number;
  duration: number;
  /** Anheben in mm, um über feste Teile hinweg zu fahren (nur move) */
  lift?: number;
}

export interface ModeAnimation {
  dayToNight: ModeAnimStep[];
  nightToDay: ModeAnimStep[];
  generatedAt?: string;
}

export interface Project {
  schemaVersion: number;
  meta: { name: string; createdAt: string; modifiedAt: string; appVersion: string; notes: string };
  vehicle: {
    definitionId: string;
    definitionVersion: string;
    /** Variant id of the vehicle definition (body length, size class …) */
    variant: string;
    /** The owner's own name for the vehicle (optional) */
    name?: string;
    overrides: Record<string, MeasurementOverride>;
    /**
     * Collision model of the body (optional, schema v1): "contour" follows the reference vehicle model (variants with a contour),
     * missing or "nominal" uses boxes from the published dimensions as before.
     */
    bodyModel?: "nominal" | "contour";
  };
  layers: BuildLayer[];
  materials: Material[];
  settings: ProjectSettings;
  nodes: SceneNode[];
  /** Skizzen (Zeichenwerkzeug); optional, ältere Dateien haben keine */
  sketches?: Sketch[];
  /** Aktueller Wohnmodus (Tag = Sofa, Nacht = Bett); optional, Standard Tag */
  mode?: LivingMode;
  /** Umbau-Animation Tag ↔ Nacht (core/modeAnimation.ts); ohne Angabe springen Teile ohne Gelenk sofort um */
  modeAnimation?: ModeAnimation;
  /** Planungsdaten (Gewicht, Strom, Zuschnitt, Zulassung); optional, ältere Dateien haben keine */
  planning?: PlanningData;
  counters: { part: number };
  /** Saved alternatives of this build (core/versions.ts); optional, older files have none */
  versions?: ProjectVersion[];
}

/** The parts of a project a version captures. */
export type VersionContent = Pick<Project, "vehicle" | "layers" | "materials" | "nodes" | "sketches" | "mode" | "modeAnimation" | "planning" | "counters"> & {
  /** Project notes (concept description) at the time of the version. */
  notes?: string;
};

export interface ProjectVersion {
  id: string;
  name: string;
  /** ISO timestamp */
  createdAt: string;
  note?: string;
  content: VersionContent;
}

export function v3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function identityTransform(): Transform {
  return { position: v3(), rotation: v3() };
}

/* ---------- Planung (alle Felder optional, fehlende Werte = Standardwerte aus core/planning) ---------- */

export interface LoadItem {
  id: string;
  label: string;
  kg: number;
  /** Schwerpunkt längs (Y, mm, Fahrzeugsystem) */
  y: number;
  enabled: boolean;
}

export interface WeightSettings {
  /** zulässige Achslast vorne/hinten (Zulassungsbescheinigung Feld 8.1/8.2) */
  axleFrontMaxKg?: number;
  axleRearMaxKg?: number;
  /** Achslasten des leeren Fahrzeugs (gewogen); fehlt = Schätzung */
  emptyFrontKg?: number;
  /** Sitzplätze laut Fahrzeugschein (Feld S.1) */
  seats?: number;
  loads?: LoadItem[];
}

export interface PowerConsumer {
  id: string;
  label: string;
  /** Leistung in Watt während des Betriebs */
  watts: number;
  /** Betriebsstunden pro Tag */
  hoursPerDay: number;
  /** Einschaltdauer während des Betriebs (Kompressor-Kühlbox ca. 0,3–0,5), 1 = dauernd */
  duty: number;
  voltage: 12 | 230;
  /** einfache Leitungslänge Verteiler → Verbraucher in m (nur 12 V) */
  cableM: number;
  enabled: boolean;
  /** When the device usually runs (battery simulation); missing = derived from the hours */
  time?: ConsumerTime;
}

export type ConsumerTime = "always" | "day" | "evening" | "night" | "meals";

export type BatteryChemistry = "lifepo4" | "agm" | "gel";

/** Manual choice for one circuit of the fixed installation; missing values are calculated. */
export interface CircuitOverride {
  lengthM?: number;
  areaMm2?: number;
  fuseA?: number;
}

/** Fixed electrical installation (core/electrics.ts). Every part is optional equipment except the battery. */
export interface ElectricSystem {
  systemVoltage: 12 | 24;
  battery: {
    chemistry: BatteryChemistry;
    /** Capacity of one battery (at system voltage) */
    ah: number;
    /** Equal batteries in parallel */
    count: number;
    /** Continuous discharge limit of one battery (BMS); missing = guide value of the chemistry */
    maxDischargeA?: number;
    /** Charge limit of one battery; missing = guide value of the chemistry */
    maxChargeA?: number;
  };
  /** 230 V inverter; `combi` = inverter/charger with built-in transfer switch */
  inverter?: { watts: number; combi: boolean; idleW: number; hoursOn: number };
  /** Solar array and MPPT controller; module data from the label on its back */
  solar?: { moduleWp: number; vocV: number; iscA: number; series: number; parallel: number; mpptMaxV: number; mpptMaxA: number };
  /** DC-DC charger from the starter battery */
  booster?: { amps: number; hoursPerDay: number };
  /** Shore power inlet with charger */
  shore?: { chargerA: number; hoursPerDay: number };
  /** Summer heat behind the lining: ambient temperature for the ampacity */
  ambientC?: number;
  /** Several loaded circuits in one loom or conduit */
  bundled?: boolean;
  /** Chosen library products by role, tells apart devices with the same values */
  devices?: { [role in "battery" | "inverter" | "solar" | "mppt" | "booster" | "charger"]?: string };
  /** Overrides by circuit id */
  circuits?: Record<string, CircuitOverride>;
}

/** Moved symbols of the circuit diagram, by symbol id */
export type SchematicLayout = Record<string, { x: number; y: number }>;

export interface PowerSettings {
  /** "station" (default) = portable power station, "fixed" = built-in battery system */
  kind?: "station" | "fixed";
  system?: ElectricSystem;
  layout?: { station?: SchematicLayout; fixed?: SchematicLayout };
  /** Days the battery should last without the vehicle being charged by shore power (recommendation) */
  targetDays?: number;
  /** Solar losses by partial shade in % (awning, trees, roof rack) */
  shadePct?: number;
  batteryWh?: number;
  inverterW?: number;
  /** nutzbarer Anteil der Batterie in % */
  usablePct?: number;
  solarW?: number;
  /** Volllaststunden Solar pro Tag */
  sunHours?: number;
  /** Laden während der Fahrt in Wh/Tag */
  driveWhPerDay?: number;
  /** maximaler Strom des 12-V-Ausgangs der Powerstation */
  dc12MaxA?: number;
  consumers?: PowerConsumer[];
}

export interface CutSettings {
  /** Schnittfuge (Sägeblattstärke) */
  kerf?: number;
  /** Besäumung umlaufend */
  trim?: number;
  respectGrain?: boolean;
}

export type CostCategory = "panels" | "materials" | "products" | "hardware" | "layers" | "electrics" | "other";

/** A manual target item or a real expense (cost planner, core/costs.ts). */
export interface CostEntry {
  id: string;
  label: string;
  category: CostCategory;
  /** Amount in € incl. VAT. */
  eur: number;
  /** ISO date (expenses). */
  date?: string;
  note?: string;
}

export interface CostSettings {
  budgetEur?: number;
  /** Target items the model does not contain (electrics, vehicle work, tools). */
  planned?: CostEntry[];
  /** What was really spent. */
  expenses?: CostEntry[];
}

export interface PlanningData {
  weight?: WeightSettings;
  power?: PowerSettings;
  cut?: CutSettings;
  /** Manuell bestätigte Prüfpunkte des Zulassungs-Checks */
  registration?: Record<string, boolean>;
  /** Cost planner: budget, manual target items, expenses */
  costs?: CostSettings;
  /** Things to take along (core/inventory.ts); missing = the default list */
  inventory?: InventoryItem[];
}

/** How often an item is needed on a trip. */
export type ItemFrequency = "daily" | "often" | "rare";

/** One thing to take along, as a box (packed or folded size). */
export interface InventoryItem {
  id: string;
  /** Display name (German default names are translated with tr()) */
  name: string;
  /** Outer size in mm: width, depth, height (height = upright position) */
  w: number;
  d: number;
  h: number;
  /** Weight per piece in kg */
  kg: number;
  /** Number of pieces (default 1) */
  count?: number;
  frequency: ItemFrequency;
  /** Needed at night (head torch, bedding): should stay reachable with the bed made */
  night?: boolean;
  /** Must stay upright (cooler, water canister, gas cooker) */
  upright?: boolean;
  /** Soft and squeezable (clothes, bedding): fits any space with enough volume */
  soft?: boolean;
  /** Counts as built in when the project contains a product of this kind (core/products.ts) */
  productKind?: "fridge" | "power" | "water";
  enabled?: boolean;
}
