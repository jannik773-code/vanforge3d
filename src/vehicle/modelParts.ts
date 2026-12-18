/**
 * Component groups of the vehicle reference model (glTF node extras `component_group`, node names, hierarchy)
 * mapped to the visibility toggles of VanForge. Pure data, shared by the viewport and the tests.
 */

/** Toggle keys (a subset of the store's VehicleZoneToggle) */
export type ModelPartToggle =
  | "floor"
  | "arches"
  | "wallLeft"
  | "wallRight"
  | "roof"
  | "exterior"
  | "rear"
  | "doorSlide"
  | "doorRearLeft"
  | "doorRearRight"
  | "cab"
  | "wiring"
  | "roofRack";

export const COMPONENT_GROUP_TOGGLE: Record<string, ModelPartToggle> = {
  "01_CARGO_FLOOR": "floor",
  "02_LEFT_INNER": "wallLeft",
  "03_RIGHT_INNER": "wallRight",
  "04_ROOF_AND_BOWS": "roof",
  "05_REAR_PORTAL": "rear",
  "06_INNER_WHEEL_HOUSINGS": "arches",
  "07_RIGHT_SLIDING_DOOR": "doorSlide",
  "08_REAR_BARN_DOORS": "rear",
  "09_LEFT_OUTER": "exterior",
  "10_RIGHT_OUTER": "exterior",
  "11_OUTER_FRONT_REAR": "exterior",
  "12_CABIN": "cab",
  "13_WHEELS": "exterior",
  "14_ROOF_RACK": "roofRack",
  "15_SERVICE_SYSTEMS": "wiring",
};

/** Animated door parents: hiding a door hides the parent with all children */
export const DOOR_NODES = {
  DOOR_SLIDE_RIGHT: { toggle: "doorSlide", clip: "DOOR_SLIDE_RIGHT_OpenClose" },
  DOOR_REAR_LEFT: { toggle: "doorRearLeft", clip: "DOOR_REAR_LEFT_OpenClose" },
  DOOR_REAR_RIGHT: { toggle: "doorRearRight", clip: "DOOR_REAR_RIGHT_OpenClose" },
} as const satisfies Record<string, { toggle: ModelPartToggle; clip: string }>;

export type DoorNode = keyof typeof DOOR_NODES;

/**
 * Door clips run from frame 1 (closed) over frame 25 (open) back to frame 49 (closed) at 24 fps. The user control
 * maps 0…1 onto the first half of the clip, so the modelled end positions are used as they are.
 */
export const DOOR_CLIP = { closed: 1 / 24, open: 25 / 24 } as const;

export const doorClipTime = (fraction: number) => DOOR_CLIP.closed + Math.max(0, Math.min(1, fraction)) * (DOOR_CLIP.open - DOOR_CLIP.closed);

/** Painted outer skin and exterior trim: transparent with the body slider, hidden inside the van */
const OUTER = /outer|exterior|Rear_plate|Fuel_filler|header_cap|gutter|Windshield|Mirror|Headlamp|Tail_lamp|Foglight|Foglamp|bumper|fender|grille|Hood|badge|A_pillar_formed_skin|CabSideGlazing|Cab_window|CabDoor/i;

export function isOuterSkin(group: string, name: string): boolean {
  return COMPONENT_GROUP_TOGGLE[group] === "exterior" || COMPONENT_GROUP_TOGGLE[group] === "roofRack" || OUTER.test(name);
}

/** Toggle of one model node: the door parent wins over the component group, so a hidden door hides all of it. */
export function partToggle(group: string | undefined, ancestors: readonly string[]): ModelPartToggle | null {
  for (const a of ancestors) if (a in DOOR_NODES) return DOOR_NODES[a as DoorNode].toggle;
  return group ? (COMPONENT_GROUP_TOGGLE[group] ?? null) : null;
}

/** Floor and wheel housings stay visible in every planning and cutaway view. */
export const ALWAYS_VISIBLE: readonly ModelPartToggle[] = ["floor", "arches"];

/** Toggle list for the vehicle panel, in display order */
export const MODEL_TOGGLES: { key: ModelPartToggle; label: string }[] = [
  { key: "exterior", label: "Außenhaut" },
  { key: "roof", label: "Dach und Querholme" },
  { key: "wallLeft", label: "Innenwand links" },
  { key: "wallRight", label: "Innenwand rechts" },
  { key: "rear", label: "Heckrahmen" },
  { key: "doorSlide", label: "Schiebetür" },
  { key: "doorRearLeft", label: "Hecktür links" },
  { key: "doorRearRight", label: "Hecktür rechts" },
  { key: "cab", label: "Fahrerhaus" },
  { key: "wiring", label: "Kabel und Elektronik" },
  { key: "roofRack", label: "Dachträger" },
];
