import type { ThreeEvent } from "@react-three/fiber";
import { BufferGeometry, CircleGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, LatheGeometry, MeshStandardMaterial, Path, Shape, Vector2 } from "three";
import { fastenerEmbed, fastenerSize, type FastenerFinish, type FastenerSpec } from "../core/fasteners";

/**
 * Maßstäbliche 3D-Darstellung von Schrauben, Nieten, Einnietmuttern, Muttern und Scheiben.
 * Lokales System wie core/fasteners.ts: Achse in +Z, z = embed ist die Oberfläche des Trägers.
 * Geometrien und Materialien werden je Typ einmal erzeugt und von allen gesetzten Teilen geteilt.
 */

interface Piece {
  geo: BufferGeometry;
  /** "metal" = Oberfläche des Befestigers, "dark" = Antrieb/Bohrung */
  tone: "metal" | "dark" | "mandrel";
}

const SEG = 20;

/** Lathe-Profil (r, z) um die Z-Achse */
function lathe(points: [number, number][], seg = SEG): BufferGeometry {
  const g = new LatheGeometry(
    points.map(([r, z]) => new Vector2(Math.max(0, r), z)),
    seg,
  );
  g.rotateX(Math.PI / 2); // Lathe dreht um Y → Achse auf Z legen
  return g;
}

/** Gewinde als Zickzack-Profil (Darstellung), von z0 (unten) bis z1 */
function threadProfile(r: number, pitch: number, z0: number, z1: number, pointed: boolean): [number, number][] {
  const rMin = r * (pitch > 0 ? 0.82 : 1);
  const pts: [number, number][] = [];
  const tip = pointed ? Math.min(r * 2.2, (z1 - z0) * 0.3) : 0.3;
  pts.push([0, z0]);
  pts.push([pointed ? rMin * 0.25 : rMin * 0.9, z0 + (pointed ? 0 : 0)]);
  if (pitch <= 0) {
    pts.push([r, z0 + tip], [r, z1]);
    return pts;
  }
  const n = Math.max(1, Math.floor((z1 - z0 - tip) / pitch));
  for (let i = 0; i <= n; i++) {
    const z = z0 + tip + i * pitch;
    if (z > z1) break;
    const k = pointed ? Math.min(1, (z - z0) / tip) : 1;
    pts.push([rMin * Math.max(0.3, k), z]);
    if (z + pitch / 2 < z1) pts.push([r * Math.max(0.3, k), z + pitch / 2]);
  }
  pts.push([rMin, z1 - 0.01], [r, z1]);
  return pts;
}

/** Bogen eines Linsen-/Rundkopfes vom Rand (R, z0) zur Mitte (0, z0 + h) */
function domeArc(R: number, z0: number, h: number, edge: number, steps = 8): [number, number][] {
  const pts: [number, number][] = [[R, z0], [R, z0 + edge]];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const a = (t * Math.PI) / 2;
    pts.push([R * Math.cos(a), z0 + edge + (h - edge) * Math.sin(a)]);
  }
  return pts;
}

function hexShape(s: number): Shape {
  // s = Schlüsselweite → Umkreisradius
  const R = s / Math.sqrt(3);
  const sh = new Shape();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const x = R * Math.cos(a);
    const y = R * Math.sin(a);
    if (i === 0) sh.moveTo(x, y);
    else sh.lineTo(x, y);
  }
  sh.closePath();
  return sh;
}

function circlePath(r: number): Path {
  const p = new Path();
  p.absarc(0, 0, r, 0, Math.PI * 2, true);
  return p;
}

/** Antrieb (Kreuzschlitz, Torx, Innensechskant) als dunkle Vertiefung auf dem Kopf */
function drivePieces(f: FastenerSpec, top: number): Piece[] {
  const D = f.headD;
  if (f.drive === "pz") {
    const len = D * 0.46;
    const w = Math.max(0.35, D * 0.09);
    const mk = (rot: number) => {
      const sh = new Shape();
      sh.moveTo(-len / 2, -w / 2);
      sh.lineTo(len / 2, -w / 2);
      sh.lineTo(len / 2, w / 2);
      sh.lineTo(-len / 2, w / 2);
      sh.closePath();
      const g = new ExtrudeGeometry(sh, { depth: 0.08, bevelEnabled: false });
      g.rotateZ(rot);
      g.translate(0, 0, top - 0.06);
      return g;
    };
    return [
      { geo: mk(0), tone: "dark" },
      { geo: mk(Math.PI / 2), tone: "dark" },
    ];
  }
  if (f.drive === "tx") {
    const ro = D * 0.21;
    const ri = ro * 0.68;
    const sh = new Shape();
    for (let i = 0; i < 12; i++) {
      const r = i % 2 === 0 ? ro : ri;
      const a = (i * Math.PI) / 6;
      if (i === 0) sh.moveTo(r * Math.cos(a), r * Math.sin(a));
      else sh.lineTo(r * Math.cos(a), r * Math.sin(a));
    }
    sh.closePath();
    const g = new ExtrudeGeometry(sh, { depth: 0.08, bevelEnabled: false });
    g.translate(0, 0, top - 0.06);
    return [{ geo: g, tone: "dark" }];
  }
  if (f.drive === "hex-socket") {
    const s = f.d * 0.66; // Schlüsselweite Innensechskant ≈ 0,66 × d (ISO 7380: M6 → 4 mm)
    const g = new ExtrudeGeometry(hexShape(s), { depth: 0.08, bevelEnabled: false });
    g.translate(0, 0, top - 0.06);
    return [{ geo: g, tone: "dark" }];
  }
  return [];
}

function buildPieces(f: FastenerSpec): Piece[] {
  const r = f.d / 2;
  const R = f.headD / 2;
  const H = f.headH;
  const L = f.length;
  const out: Piece[] = [];
  const pointed = f.kind === "wood-screw" || f.kind === "sheet-screw";
  switch (f.head) {
    case "countersunk": {
      const top = 0.05;
      out.push({ geo: lathe([[0, top], [R - 0.15, top], [R, top - 0.12], [R, -0.2], [r, -H], [r, -H - 0.01]]), tone: "metal" });
      out.push({ geo: lathe(threadProfile(r, f.pitch, -L, -H, pointed), 14), tone: "metal" });
      out.push(...drivePieces(f, top));
      break;
    }
    case "pan":
    case "button":
    case "carriage": {
      const edge = f.head === "pan" ? H * 0.4 : f.head === "button" ? H * 0.12 : H * 0.05;
      out.push({ geo: lathe([[0, 0], ...domeArc(R, 0, H, edge)].reverse() as [number, number][]), tone: "metal" });
      if (f.head === "carriage") {
        // Vierkantansatz unter dem Kopf (steckt im Holz)
        const sq = new CylinderGeometry(r * Math.SQRT2, r * Math.SQRT2, Math.min(5, L * 0.15), 4);
        sq.rotateX(Math.PI / 2);
        sq.rotateZ(Math.PI / 4);
        sq.translate(0, 0, -Math.min(5, L * 0.15) / 2);
        out.push({ geo: sq, tone: "metal" });
      }
      out.push({ geo: lathe(threadProfile(r, f.pitch, -L, 0, pointed), 14), tone: "metal" });
      out.push(...drivePieces(f, H));
      break;
    }
    case "hex": {
      const g = new ExtrudeGeometry(hexShape(f.headD), { depth: H - 0.4, bevelEnabled: true, bevelThickness: 0.4, bevelSize: 0.35, bevelSegments: 1, curveSegments: 6 });
      g.translate(0, 0, 0.4);
      out.push({ geo: g, tone: "metal" });
      out.push({ geo: lathe([[0, 0], [R * 0.98, 0], [R * 0.98, 0.4], [0, 0.4]]), tone: "metal" });
      out.push({ geo: lathe(threadProfile(r, f.pitch, -L, 0, false), 14), tone: "metal" });
      break;
    }
    case "dome-rivet":
    case "flat-rivet": {
      const rh = r * 0.42; // Bohrung der Hülse nach dem Abreißen des Dorns
      const edge = f.head === "dome-rivet" ? H * 0.15 : H * 0.35;
      const arc = domeArc(R, 0, H, edge).filter(([x]) => x >= rh + 0.25);
      out.push({ geo: lathe([[rh, -1.2], [rh, H * 0.75], [rh + 0.25, arc[arc.length - 1]![1]], ...arc.reverse()].reverse() as [number, number][]), tone: "metal" });
      // Hülse hinter dem Blech: Schließkopf gestaucht
      out.push({ geo: lathe([[r * 0.5, -L], [r * 1.25, -L + 0.8], [r * 1.35, -L + 2.2], [r, -L + 3.2], [r, -0.01]], 14), tone: "metal" });
      // im Kopf sichtbarer Dornrest
      out.push({ geo: lathe([[0, -0.4], [rh * 0.92, -0.4], [rh * 0.92, -3], [0, -3]], 12), tone: "mandrel" });
      break;
    }
    case "rivnut": {
      const rb = (f.bodyD ?? f.d * 1.5) / 2;
      const ri = r * 0.85; // Kernloch des Innengewindes
      const threadTop: [number, number][] = [];
      // sichtbares Innengewinde oben (von oben nach unten)
      for (let z = H - 0.4, k = 0; z > H - 5; z -= f.pitch / 2, k++) threadTop.push([k % 2 ? r : ri, z]);
      const prof: [number, number][] = [
        [ri, -L + 0.5],
        [rb * 0.92, -L],
        [rb, -L + 0.8],
        [rb, -0.01],
        [R, 0],
        [R, H - 0.35],
        [R - 0.35, H],
        [ri + 0.35, H],
        ...threadTop,
        [ri, -L + 0.5],
      ];
      // Lathe braucht eine Richtung: Außen → oben → innen; die Innenseite zeigt dadurch nach innen
      out.push({ geo: lathe(prof), tone: "metal" });
      // dunkler Grund der Bohrung, damit das Loch als Loch erkennbar ist
      const disc = new CircleGeometry(ri, 16);
      disc.translate(0, 0, H - 4.5);
      out.push({ geo: disc, tone: "dark" });
      break;
    }
    case "nut": {
      const sh = hexShape(f.headD);
      sh.holes.push(circlePath(r * 0.85));
      const g = new ExtrudeGeometry(sh, { depth: H - 0.6, bevelEnabled: true, bevelThickness: 0.3, bevelSize: 0.3, bevelSegments: 1, curveSegments: 16 });
      g.translate(0, 0, 0.3);
      out.push({ geo: g, tone: "metal" });
      if (f.id.startsWith("din985")) {
        // Klemmteil (Kunststoffring) der Sicherungsmutter
        out.push({ geo: lathe([[r * 0.86, H - 0.2], [R * 0.82, H - 0.2], [R * 0.82, H + 0.05], [r * 0.86, H + 0.05]]), tone: "dark" });
      }
      break;
    }
    case "washer": {
      const sh = new Shape();
      sh.absarc(0, 0, R - 0.15, 0, Math.PI * 2, false);
      sh.holes.push(circlePath(f.d / 2 + 0.15));
      const g = new ExtrudeGeometry(sh, { depth: H - 0.3, bevelEnabled: true, bevelThickness: 0.15, bevelSize: 0.15, bevelSegments: 1, curveSegments: 28 });
      g.translate(0, 0, 0.15);
      out.push({ geo: g, tone: "metal" });
      break;
    }
  }
  return out;
}

const pieceCache = new Map<string, Piece[]>();
function piecesFor(f: FastenerSpec): Piece[] {
  let p = pieceCache.get(f.id);
  if (!p) {
    p = buildPieces(f);
    for (const x of p) x.geo.computeBoundingSphere();
    pieceCache.set(f.id, p);
  }
  return p;
}

const FINISH_LOOK: Record<FastenerFinish, { color: string; metalness: number; roughness: number }> = {
  zinc: { color: "#c3c9cf", metalness: 0.9, roughness: 0.32 },
  "yellow-zinc": { color: "#d6bd73", metalness: 0.85, roughness: 0.34 },
  stainless: { color: "#bcc0c4", metalness: 0.95, roughness: 0.22 },
  black: { color: "#2b2c2e", metalness: 0.45, roughness: 0.5 },
  alu: { color: "#d3d6d9", metalness: 0.8, roughness: 0.38 },
};

const matCache = new Map<string, MeshStandardMaterial>();
function materialFor(tone: Piece["tone"], finish: FastenerFinish, selected: boolean): MeshStandardMaterial {
  const key = `${tone}|${finish}|${selected ? 1 : 0}`;
  let m = matCache.get(key);
  if (!m) {
    const look = FINISH_LOOK[finish];
    m =
      tone === "dark"
        ? new MeshStandardMaterial({ color: "#121314", metalness: 0.2, roughness: 0.85 })
        : tone === "mandrel"
          ? new MeshStandardMaterial({ color: "#8e959c", metalness: 0.9, roughness: 0.3 })
          : new MeshStandardMaterial({ color: look.color, metalness: look.metalness, roughness: look.roughness, envMapIntensity: 1.1, side: DoubleSide });
    if (selected) {
      m.emissive.set("#2f7dff");
      m.emissiveIntensity = tone === "metal" ? 0.55 : 0.3;
    }
    matCache.set(key, m);
  }
  return m;
}

/** Befestiger im lokalen Bauteilsystem (Bezugsecke), d. h. innerhalb der Knotengruppe des Teils. */
export function FastenerModel({
  spec,
  nodeId,
  selected,
  onPointerDown,
  ghost = false,
}: {
  spec: FastenerSpec;
  nodeId?: string;
  selected?: boolean;
  onPointerDown?: (e: ThreeEvent<PointerEvent>) => void;
  /** Vorschau beim Setzen: halbtransparent, nicht anklickbar */
  ghost?: boolean;
}) {
  const size = fastenerSize(spec);
  const pieces = piecesFor(spec);
  return (
    <group position={[size.x / 2, size.y / 2, fastenerEmbed(spec)]}>
      {pieces.map((p, i) => (
        <mesh
          key={i}
          geometry={p.geo}
          material={ghost ? ghostMaterial(p.tone) : materialFor(p.tone, spec.finish, !!selected)}
          receiveShadow={!ghost}
          {...(ghost ? { raycast: () => {} } : { onPointerDown, userData: { nodeId, fastener: true } })}
        />
      ))}
    </group>
  );
}

const ghostCache = new Map<string, MeshStandardMaterial>();
function ghostMaterial(tone: Piece["tone"]): MeshStandardMaterial {
  let m = ghostCache.get(tone);
  if (!m) {
    m = new MeshStandardMaterial({ color: tone === "metal" ? "#3f8cff" : "#0b2a5c", emissive: "#2f7dff", emissiveIntensity: 0.6, transparent: true, opacity: 0.75, depthTest: true });
    ghostCache.set(tone, m);
  }
  return m;
}
