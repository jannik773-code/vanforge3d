// Shape corrections applied to the runtime copies of the vehicle reference model.
//
// The source package in assets/vehicles/<id>/<version>/ stays untouched; scripts/build-vehicle-asset.mjs runs these
// corrections after loading it and before compressing. They fix visible flaws of the reconstruction, not
// dimensions: nothing here moves a surface that the collision contour (scripts/extract-vehicle-contour.mjs reads
// the unchanged source file) or the datum markers depend on.
//
// 1. Rear corners: the side skins ended 130 mm in front of the closed rear doors, so the doors looked open from
//    the side and the portal frame sliced through the tail lamps. A rounded D-pillar cap now joins the side skins
//    and the roof to the door plane with a 4 mm gap; the portal frame stays inside the tail lamps.
// 2. Rear doors: the flat top edge stood above the curved roof at the outer corners and is trimmed to the roof
//    line; inner pressing and outer skin were two loose sheets, a closing strip now forms the door edge.
// 3. Sliding door: 18-46 mm gaps to the rear quarter and the B pillar become 4-5 mm panel gaps (outer panel
//    stretched lengthwise, B-pillar outer skin added above the waist line on both sides).
// 4. Cab overhead shelf: the flat box crossed the curved headliner. It is replaced by a moulded tray that follows
//    the headliner and blends into it at the sides, with a front lip and a dark lining.
//
// Geometry is written in the Blender frame of build_model.py (X right, Y forward, Z up, metres) and converted to
// glTF (X right, Y up, -Z forward) once, in toGl().

const sm = (x) => {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
};
const interp = (z, pts) => {
  if (z <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (z <= pts[i][0]) {
      const [z0, v0] = pts[i - 1];
      const [z1, v1] = pts[i];
      return v0 + ((v1 - v0) * (z - z0)) / (z1 - z0);
    }
  }
  return pts[pts.length - 1][1];
};
const roundedField = (y, z, cy, cz, ry, rz, power, edge) => {
  const d = (Math.abs((y - cy) / ry) ** power + Math.abs((z - cz) / rz) ** power) ** (1 / power);
  return sm((1 - d) / edge);
};

// Shapes of build_model.py (same names and constants)
const outx = (y, z) => {
  let bx = interp(z, [[-0.33, 0.81], [-0.24, 0.875], [0.03, 0.905], [0.32, 0.924], [0.56, 0.903], [0.81, 0.875], [1.03, 0.843], [1.18, 0.77], [1.268, 0.6]]);
  bx -= 0.035 * sm((0.17 - y) / 0.17);
  bx -= 0.018 * sm((y - 3.1) / 0.85);
  return bx;
};
const roofZ = (x) => 1.267 - 0.14 * Math.abs(x / 0.79) ** 3;
const headliner = (x, y) => 1.119 - 0.068 * Math.abs(x / 0.708) ** 3 - 0.045 * ((y - 2.18) / 0.68);
const HEADLINER_THICKNESS = 0.018;

/** Rear door leaves of build_model.py: x0/x1 at the bottom, upper part tapered toward the hinge side */
const DOORS = [
  { node: "DOOR_REAR_LEFT", side: -1, x0: -0.705, x1: 0.105 },
  { node: "DOOR_REAR_RIGHT", side: 1, x0: 0.111, x1: 0.705 },
];
const DOOR_Z = [-0.205, 1.245];
const doorX = (d, u, z) => {
  let x = d.x0 + (d.x1 - d.x0) * u;
  if (d.side < 0) x += 0.075 * sm((z - 0.63) / 0.55) * (1 - u);
  else x -= 0.075 * sm((z - 0.63) / 0.55) * u;
  return x;
};
const doorInnerY = (d, x, z) => {
  const cx = (d.x0 + d.x1) / 2;
  const rw = (d.x1 - d.x0) / 2;
  const rim = roundedField(x, z, cx, 0.82, rw * 0.79, 0.35, 5, 0.19);
  return -0.065 - 0.035 * rim - 0.012 * roundedField(x, z, cx, 0.27, rw * 0.83, 0.23, 5, 0.22);
};
const doorOuterY = (d, x, z) => {
  const cx = (d.x0 + d.x1) / 2;
  const rw = (d.x1 - d.x0) / 2;
  return -0.116 - 0.02 * (1 - (Math.abs(x) / 0.85) ** 2) + 0.012 * roundedField(x, z, cx, 0.86, rw * 0.83, 0.35, 6, 0.25);
};
/** Door top line: the source leaves end flat at 1.245 m and stood 50 mm above the roof edge at their outer corners */
const doorTop = (x) => Math.min(DOOR_Z[1], roofZ(x) - 0.03);
/** Hinge-side edge of the closed doors (|x|) and the plane of their outer skin at the edges */
const hingeEdge = (z) => 0.705 - 0.075 * sm((z - 0.63) / 0.55);
const doorFaceY = (x) => -0.116 - 0.02 * (1 - (Math.abs(x) / 0.85) ** 2);

const GAP = 0.004;
const toGl = ([x, y, z]) => [x, z, -y];

/** Grid surface: fn(i, j) returns a Blender-frame point for column i (0..nu) and row j (0..nv) */
function grid(nu, nv, fn) {
  const pos = [];
  const uv = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      pos.push(toGl(fn(i, j)));
      uv.push([i / nu, j / nv]);
    }
  }
  const idx = [];
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const n = j * (nu + 1) + i;
      idx.push(n, n + 1, n + nu + 2, n, n + nu + 2, n + nu + 1);
    }
  }
  return { pos, uv, idx };
}

function vertexNormals(pos, idx) {
  const n = pos.map(() => [0, 0, 0]);
  for (let k = 0; k < idx.length; k += 3) {
    const [a, b, c] = [pos[idx[k]], pos[idx[k + 1]], pos[idx[k + 2]]];
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const f = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    for (const v of [idx[k], idx[k + 1], idx[k + 2]]) for (let q = 0; q < 3; q++) n[v][q] += f[q];
  }
  return n.map(([x, y, z]) => {
    const l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l];
  });
}

function addMesh(doc, ctx, { name, group, material, surface, parent = null, parentOffset = [0, 0, 0] }) {
  const mat = ctx.materials.get(material);
  if (!mat) return null;
  const { pos, uv, idx } = surface;
  // Vertices are written in the parent's frame (parents are translated only, never rotated at rest)
  const local = pos.map((p) => [p[0] - parentOffset[0], p[1] - parentOffset[1], p[2] - parentOffset[2]]);
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(new Float32Array(arr.flat())).setBuffer(ctx.buffer);
  const prim = doc
    .createPrimitive()
    .setAttribute("POSITION", acc("VEC3", local))
    .setAttribute("NORMAL", acc("VEC3", vertexNormals(pos, idx)))
    .setAttribute("TEXCOORD_0", acc("VEC2", uv))
    .setIndices(doc.createAccessor().setType("SCALAR").setArray(new Uint32Array(idx)).setBuffer(ctx.buffer))
    .setMaterial(mat);
  const node = doc
    .createNode(name)
    .setMesh(doc.createMesh(`${name}_mesh`).addPrimitive(prim))
    .setExtras({ component_group: group, reference: "VanForge shape correction (scripts/vehicle-model-fixes.mjs); visual estimate" });
  if (parent) parent.addChild(node);
  else ctx.scene.addChild(node);
  ctx.added.push(name);
  return node;
}

/** Applies fn to every vertex of the named mesh node in world (glTF) coordinates. Translation-only frames. */
function editVertices(doc, name, fn) {
  const node = doc.getRoot().listNodes().find((n) => n.getName() === name);
  if (!node?.getMesh()) return false;
  const m = node.getWorldMatrix();
  const t = [m[12], m[13], m[14]];
  for (const prim of node.getMesh().listPrimitives()) {
    const a = prim.getAttribute("POSITION");
    const p = [0, 0, 0];
    for (let i = 0; i < a.getCount(); i++) {
      a.getElement(i, p);
      const w = fn([p[0] + t[0], p[1] + t[1], p[2] + t[2]]);
      a.setElement(i, [w[0] - t[0], w[1] - t[1], w[2] - t[2]]);
    }
  }
  return true;
}

function removeNode(doc, name) {
  const node = doc.getRoot().listNodes().find((n) => n.getName() === name);
  if (!node) return false;
  const mesh = node.getMesh();
  node.dispose();
  if (mesh && mesh.listParents().every((p) => p === doc.getRoot())) {
    for (const prim of mesh.listPrimitives()) for (const a of [...prim.listAttributes(), prim.getIndices()]) a?.dispose();
    mesh.dispose();
  }
  return true;
}

/** 1. Rounded D-pillar caps between side skin, roof and the closed rear doors */
function rearCornerCaps(doc, ctx) {
  const P = 0.42; // superellipse exponent of the corner rounding
  const NT = 9;
  const NS = 36; // rows along the pillar
  const NR = 16; // rows across the roof edge (half width)
  const zBottom = -0.12; // bumper top
  const zSideTop = 1.12; // outer side skin turns into the roof
  const yOverlap = 0.03; // tucked 20 mm under the side skins and the roof
  for (const s of [-1, 1]) {
    const innerTop = hingeEdge(DOOR_Z[1]) + GAP;
    const zInnerTop = doorTop(innerTop) + GAP;
    // Boundary pairs (inner = door gap line on the rear face, outer = skin end), from the bottom up and across
    const rows = [];
    for (let j = 0; j <= NS; j++) {
      const f = j / NS;
      const zi = zBottom + f * (zInnerTop - zBottom);
      const zo = zBottom + f * (zSideTop - zBottom);
      const xi = j === NS ? innerTop : hingeEdge(zi) + GAP;
      const xo = outx(yOverlap, zo) - 0.004;
      rows.push({ inner: [s * xi, doorFaceY(xi), zi], outer: [s * xo, yOverlap, zo], lateral: "x" });
    }
    const xoTop = outx(yOverlap, zSideTop) - 0.004;
    for (let j = 1; j <= NR; j++) {
      const f = j / NR;
      const xi = innerTop * (1 - f);
      const xo = xoTop * (1 - f);
      rows.push({ inner: [s * xi, doorFaceY(xi), doorTop(xi) + GAP], outer: [s * xo, yOverlap, roofZ(xo) - 0.004], lateral: "xz" });
    }
    const surface = grid(NT, rows.length - 1, (i, j) => {
      const { inner, outer } = rows[j];
      const a = (i / NT) * (Math.PI / 2);
      const l = Math.sin(a) ** P;
      const yy = Math.cos(a) ** P;
      return [inner[0] + (outer[0] - inner[0]) * l, outer[1] + (inner[1] - outer[1]) * yy, inner[2] + (outer[2] - inner[2]) * l];
    });
    addMesh(doc, ctx, { name: `Rear_corner_outer_pillar_cap_${s < 0 ? "left" : "right"}`, group: "11_OUTER_FRONT_REAR", material: "02 | OEM gloss white", surface });
  }
  // Roof shell and gutters ended in a tab beside the tapered rear end of the side skins: follow the taper
  const taper = ([x, y, z]) => [x - Math.sign(x) * 0.035 * sm((0.17 + z) / 0.17) * Math.min(1, Math.abs(x) / 0.79) ** 4, y, z];
  for (const name of ["OuterRoof_curved_vehicle_shell", "Roof_outer_gutter_-1", "Roof_outer_gutter_1"]) if (editVertices(doc, name, taper)) ctx.edited.push(name);
  // The flat portal frame reached 860 mm out and cut through the tail lamps: keep it inside the lamp housings
  if (editVertices(doc, "RearPortal_contoured_pressed_frame", ([x, y, z]) => [Math.sign(x) * Math.min(Math.abs(x), 0.83), y, z])) ctx.edited.push("RearPortal_contoured_pressed_frame");
}

/** 2a. Door leaves trimmed to the roof curve (top rows of the pressings collapse onto the new top line) */
function rearDoorTops(doc, ctx) {
  for (const side of ["LEFT", "RIGHT"]) {
    for (const part of ["rear_door_outer_white_skin", "rear_door_inner_pressed_steel"]) {
      const name = `${side}_${part}`;
      if (editVertices(doc, name, ([x, y, z]) => [x, Math.min(y, doorTop(x)), z])) ctx.edited.push(name);
    }
  }
}

/** 2b. Closing strip around each rear door leaf between inner pressing and outer skin */
function rearDoorEdges(doc, ctx) {
  for (const d of DOORS) {
    const parent = doc.getRoot().listNodes().find((n) => n.getName() === d.node);
    const hasSkin = doc.getRoot().listNodes().some((n) => n.getName() === `${d.side < 0 ? "LEFT" : "RIGHT"}_rear_door_outer_white_skin`);
    if (!parent || !hasSkin) continue;
    const perim = [];
    const NU = 16;
    const NZ = 30;
    for (let i = 0; i < NU; i++) perim.push([i / NU, DOOR_Z[0]]);
    for (let j = 0; j < NZ; j++) perim.push([1, DOOR_Z[0] + (j / NZ) * (DOOR_Z[1] - DOOR_Z[0])]);
    for (let i = 0; i < NU; i++) perim.push([1 - i / NU, DOOR_Z[1]]);
    for (let j = 0; j <= NZ; j++) perim.push([0, DOOR_Z[1] - (j / NZ) * (DOOR_Z[1] - DOOR_Z[0])]);
    const surface = grid(1, perim.length - 1, (i, j) => {
      const [u, zz] = perim[j];
      const x = doorX(d, u, zz);
      const z = Math.min(zz, doorTop(x));
      // Slightly past both sheets so their thickness (solidify) is covered
      return [x, i === 0 ? doorInnerY(d, x, z) + 0.004 : doorOuterY(d, x, z) - 0.003, z];
    });
    const t = parent.getWorldTranslation();
    addMesh(doc, ctx, { name: `${d.side < 0 ? "LEFT" : "RIGHT"}_rear_door_edge_closing`, group: "08_REAR_BARN_DOORS", material: "01 | OEM white painted steel", surface, parent, parentOffset: t });
  }
}

/** 3. Sliding door panel gaps */
function slidingDoorGaps(doc, ctx) {
  // Outer panel 1.345-2.165 -> 1.330-2.179 (rear quarter ends at 1.325, cab door starts at 2.183)
  const [a0, a1, b0, b1] = [1.345, 2.165, 1.33, 2.179];
  const ok = editVertices(doc, "Slider_outer_pressed_panel", ([x, y, z]) => {
    const yb = -z;
    return [x, y, -(b0 + ((yb - a0) * (b1 - b0)) / (a1 - a0))];
  });
  if (ok) ctx.edited.push("Slider_outer_pressed_panel");
  // B-pillar outer skin above the waist line, between sliding door / side skin and the cab window upright
  for (const s of [-1, 1]) {
    const y0 = s > 0 ? 2.183 : 2.17;
    const surface = grid(2, 16, (i, j) => {
      const y = y0 + (i / 6) * (2.224 - y0);
      const z = 0.55 + (j / 40) * (1.17 - 0.55);
      return [s * (outx(y, z) - 0.002), y, z];
    });
    addMesh(doc, ctx, { name: `B_pillar_outer_skin_${s < 0 ? "left" : "right"}`, group: s < 0 ? "09_LEFT_OUTER" : "10_RIGHT_OUTER", material: "02 | OEM gloss white", surface });
  }
}

/** 4. Moulded overhead shelf following the cab headliner */
function overheadShelf(doc, ctx) {
  if (!removeNode(doc, "Cab_overhead_package_shelf")) return;
  removeNode(doc, "Overhead_shelf_dark_recess");
  ctx.removed.push("Cab_overhead_package_shelf", "Overhead_shelf_dark_recess");
  const yr = 2.232; // cargo-side fascia
  const yf = 2.6; // front lip toward the windscreen
  const half = 0.7;
  const depth = (x) => 0.095 * (1 - sm((Math.abs(x) - 0.5) / 0.19));
  const under = (x, y) => headliner(x, y) - HEADLINER_THICKNESS + 0.002;
  const NX = 40;
  // Cross-section: fascia down, rounded bottom edge, slightly rising floor, rounded front lip, lip top
  const profile = (x) => {
    const d = depth(x);
    const zb = under(x, yr) - d;
    const r = Math.min(0.035, d * 0.45);
    const lip = Math.min(0.04, d * 0.45);
    const pts = [];
    for (let k = 0; k <= 3; k++) pts.push([yr, under(x, yr) + (k / 3) * (zb + r - under(x, yr))]);
    for (let k = 1; k <= 6; k++) {
      const a = Math.PI + (k / 6) * (Math.PI / 2);
      pts.push([yr + r + r * Math.cos(a), zb + r + r * Math.sin(a)]);
    }
    const zf = zb + 0.008;
    for (let k = 1; k <= 6; k++) pts.push([yr + r + (k / 7) * (yf - r - yr - r), zb + (k / 7) * (zf - zb)]);
    for (let k = 0; k <= 6; k++) {
      const a = -Math.PI / 2 + (k / 6) * (Math.PI / 2);
      pts.push([yf - r + r * Math.cos(a), zf + r + r * Math.sin(a)]);
    }
    pts.push([yf, Math.max(zf + r, zf + lip)]);
    pts.push([yf - 0.006, Math.max(zf + r, zf + lip) + 0.004]);
    pts.push([yf - 0.012, Math.max(zf + r, zf + lip)]);
    return { pts, zf };
  };
  const NP = profile(0).pts.length - 1;
  const xs = (i) => -half + (2 * half * i) / NX;
  const shell = grid(NP, NX, (k, i) => {
    const x = xs(i);
    const [y, z] = profile(x).pts[k];
    return [x, y, z];
  });
  addMesh(doc, ctx, { name: "Cab_overhead_shelf_moulded_tray", group: "12_CABIN", material: "15 | cabin headlining", surface: shell });
  // Dark lining of the tray floor, seen through the opening toward the cab
  const lining = grid(3, NX, (k, i) => {
    const x = xs(i) * 0.985;
    const y = yr + 0.014 + (k / 8) * (yf - 0.026 - yr - 0.014);
    const { zf } = profile(x);
    const zb = under(x, yr) - depth(x);
    const z = Math.min(zb + (zf - zb) * ((y - yr) / (yf - yr)) + 0.009, under(x, y) - 0.002);
    return [x, y, z];
  });
  addMesh(doc, ctx, { name: "Cab_overhead_shelf_lining", group: "12_CABIN", material: "06 | graphite woven fabric", surface: lining });
}

/** Runs all corrections on a loaded glTF-Transform document; returns a summary for the build manifest. */
export function applyVehicleModelFixes(doc) {
  const root = doc.getRoot();
  const ctx = {
    scene: root.getDefaultScene() ?? root.listScenes()[0],
    buffer: root.listBuffers()[0],
    materials: new Map(root.listMaterials().map((m) => [m.getName(), m])),
    added: [],
    edited: [],
    removed: [],
  };
  rearCornerCaps(doc, ctx);
  rearDoorTops(doc, ctx);
  rearDoorEdges(doc, ctx);
  slidingDoorGaps(doc, ctx);
  overheadShelf(doc, ctx);
  return { added: ctx.added, edited: ctx.edited, removed: ctx.removed };
}
