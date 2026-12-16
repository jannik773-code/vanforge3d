/**
 * Photographed PBR surface scans (CC0, ambientCG – see src/assets/textures/README.md).
 *
 * Every asset ships three maps, reduced for the app: colour (512 px), OpenGL normal map (512 px) and roughness
 * (256 px). They are embedded in the build (also in the single-file browser version) and decoded lazily the first
 * time a look needs them.
 *
 * A look uses a scan in one of two ways:
 * - "replace": the scan is the surface. It is tinted to the material colour (luminance and fine colour detail stay
 *   from the photo) and its own normal and roughness maps are used. The texture tile becomes the scan's real size.
 * - "detail": the procedural pattern stays (slats with felt gaps, acoustic hexagons, tiles, perforation) and the
 *   scan adds real fibre, grain or pore detail on top of it.
 */

export interface PhotoAsset {
  color: string;
  normal: string;
  rough: string;
}

export interface PhotoUse {
  asset: string;
  /** Real size of the scan (mm) */
  tileMm: number;
  mode: "replace" | "detail";
  /** How far the photo colour is pulled to the material colour (1 = fully, 0 = original photo colour) */
  tint: number;
  /** Detail mode: strength of the photo's light/dark variation over the pattern */
  detail?: number;
}

const files = import.meta.glob("../assets/textures/*/*.jpg", { eager: true, query: "?url", import: "default" }) as Record<string, string>;

const assets = new Map<string, PhotoAsset>();
for (const [path, url] of Object.entries(files)) {
  const m = /textures\/([^/]+)\/(color|normal|rough)\.jpg$/.exec(path);
  if (!m) continue;
  const a = assets.get(m[1]!) ?? ({ color: "", normal: "", rough: "" } as PhotoAsset);
  a[m[2] as keyof PhotoAsset] = url;
  assets.set(m[1]!, a);
}

/** Which scan each look uses. Looks without an entry stay purely procedural. */
const USE: Record<string, PhotoUse> = {
  // wood: tinted to the chosen wood tone, grain and pores from the scan
  wood: { asset: "Wood049", tileMm: 1000, mode: "replace", tint: 0.85 },
  "wood-fine": { asset: "Wood090A", tileMm: 900, mode: "replace", tint: 0.85 },
  "wood-cathedral": { asset: "Wood049", tileMm: 1000, mode: "replace", tint: 0.85 },
  "wood-rift": { asset: "Wood090A", tileMm: 900, mode: "replace", tint: 0.85 },
  "wood-knotty": { asset: "Planks037A", tileMm: 1100, mode: "replace", tint: 0.8 },
  "wood-rustic": { asset: "Planks037A", tileMm: 1100, mode: "replace", tint: 0.75 },
  plywood: { asset: "Wood090A", tileMm: 900, mode: "replace", tint: 0.85 },
  planks: { asset: "Wood049", tileMm: 900, mode: "detail", tint: 1, detail: 0.9 },
  "planks-knotty": { asset: "Planks037A", tileMm: 900, mode: "detail", tint: 1, detail: 0.9 },
  "floor-planks": { asset: "WoodFloor051", tileMm: 1300, mode: "replace", tint: 0.8 },
  butcherblock: { asset: "Wood090A", tileMm: 700, mode: "detail", tint: 1, detail: 0.8 },
  slats: { asset: "Wood049", tileMm: 600, mode: "detail", tint: 1, detail: 0.9 },
  "slats-grey": { asset: "Wood090A", tileMm: 600, mode: "detail", tint: 1, detail: 0.9 },
  "slats-narrow": { asset: "Wood090A", tileMm: 600, mode: "detail", tint: 1, detail: 0.9 },
  bamboo: { asset: "Bamboo001A", tileMm: 700, mode: "replace", tint: 0.8 },
  osb: { asset: "Chipboard004", tileMm: 700, mode: "replace", tint: 0.7 },
  cork: { asset: "Cork002", tileMm: 300, mode: "replace", tint: 0.85 },
  "perforated-wood": { asset: "Wood090A", tileMm: 256, mode: "detail", tint: 1, detail: 0.8 },
  cane: { asset: "Wicker010A", tileMm: 300, mode: "replace", tint: 0.8 },
  // boards and coatings
  mdf: { asset: "Plastic010", tileMm: 400, mode: "replace", tint: 1 },
  painted: { asset: "PaintedMetal004", tileMm: 400, mode: "detail", tint: 1, detail: 0.25 },
  // textiles: fully in the material colour, structure from the scan
  felt: { asset: "Fabric034", tileMm: 220, mode: "replace", tint: 1 },
  "felt-melange": { asset: "Fabric034", tileMm: 220, mode: "replace", tint: 0.92 },
  "carpet-loop": { asset: "Carpet016", tileMm: 320, mode: "replace", tint: 1 },
  wool: { asset: "Carpet016", tileMm: 250, mode: "replace", tint: 1 },
  velour: { asset: "Fabric087", tileMm: 300, mode: "replace", tint: 1 },
  textile: { asset: "Fabric087", tileMm: 200, mode: "replace", tint: 1 },
  linen: { asset: "Fabric087", tileMm: 220, mode: "replace", tint: 1 },
  canvas: { asset: "Fabric087", tileMm: 160, mode: "replace", tint: 1 },
  boucle: { asset: "Carpet016", tileMm: 200, mode: "replace", tint: 1 },
  cord: { asset: "Fabric087", tileMm: 120, mode: "detail", tint: 1, detail: 0.6 },
  leather: { asset: "Leather037", tileMm: 300, mode: "replace", tint: 1 },
  "acoustic-hex": { asset: "Fabric034", tileMm: 173, mode: "detail", tint: 1, detail: 0.8 },
  "acoustic-hex-mix": { asset: "Fabric034", tileMm: 173, mode: "detail", tint: 1, detail: 0.8 },
  "acoustic-squares": { asset: "Fabric034", tileMm: 200, mode: "detail", tint: 1, detail: 0.8 },
  "acoustic-grooves": { asset: "Fabric034", tileMm: 200, mode: "detail", tint: 1, detail: 0.8 },
  // stone
  marble: { asset: "Marble012", tileMm: 1200, mode: "replace", tint: 0.7 },
  terrazzo: { asset: "Terrazzo013", tileMm: 600, mode: "replace", tint: 0.6 },
  concrete: { asset: "Concrete034", tileMm: 1200, mode: "replace", tint: 0.9 },
  granite: { asset: "Granite002A", tileMm: 600, mode: "replace", tint: 0.7 },
  quartz: { asset: "Granite002A", tileMm: 500, mode: "replace", tint: 0.85 },
  // metal
  metal: { asset: "Metal011", tileMm: 500, mode: "replace", tint: 1 },
  powder: { asset: "PaintedMetal004", tileMm: 400, mode: "replace", tint: 1 },
  tread: { asset: "DiamondPlate008A", tileMm: 400, mode: "replace", tint: 1 },
  "perforated-metal": { asset: "Metal011", tileMm: 150, mode: "detail", tint: 1, detail: 0.5 },
  galvanized: { asset: "Metal011", tileMm: 500, mode: "detail", tint: 1, detail: 0.5 },
  foil: { asset: "Foil002", tileMm: 500, mode: "replace", tint: 1 },
  rust: { asset: "Rust009", tileMm: 800, mode: "replace", tint: 0.4 },
  // plastics, foam, insulation (Armaflex is closed-cell rubber foam)
  plastic: { asset: "Plastic010", tileMm: 400, mode: "replace", tint: 1 },
  "plastic-grain": { asset: "Leather037", tileMm: 160, mode: "detail", tint: 1, detail: 0.5 },
  "rubber-coin": { asset: "Rubber004", tileMm: 200, mode: "detail", tint: 1, detail: 0.6 },
  foam: { asset: "Rubber004", tileMm: 300, mode: "replace", tint: 1 },
  "foam-rubber": { asset: "Rubber004", tileMm: 300, mode: "replace", tint: 1 },
};

/** Scan used by a look, if its files are in the build. */
export function photoUse(look: string): (PhotoUse & { files: PhotoAsset }) | null {
  const u = USE[look];
  if (!u) return null;
  const f = assets.get(u.asset);
  if (!f || !f.color || !f.normal || !f.rough) return null;
  return { ...u, files: f };
}

export interface Pixels {
  w: number;
  h: number;
  data: Uint8ClampedArray;
  /** Mean colour (sRGB 0..1) */
  mean: [number, number, number];
}
export interface PhotoPixels {
  color: Pixels;
  normal: Pixels;
  rough: Pixels;
}

const pixelCache = new Map<string, Promise<PhotoPixels>>();

function decode(url: string): Promise<Pixels> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      if (!ctx) return reject(new Error("no 2d context"));
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let i = 0; i < data.length; i += 4) {
        r += data[i]!;
        g += data[i + 1]!;
        b += data[i + 2]!;
      }
      const n = (data.length / 4) * 255;
      resolve({ w: c.width, h: c.height, data, mean: [r / n, g / n, b / n] });
    };
    img.onerror = () => reject(new Error(`texture ${url} failed to load`));
    img.src = url;
  });
}

/** Decoded pixels of a scan (cached; decoded once per asset). */
export function loadPhoto(u: PhotoUse & { files: PhotoAsset }): Promise<PhotoPixels> {
  let p = pixelCache.get(u.asset);
  if (!p) {
    p = Promise.all([decode(u.files.color), decode(u.files.normal), decode(u.files.rough)]).then(([color, normal, rough]) => ({ color, normal, rough }));
    pixelCache.set(u.asset, p);
  }
  return p;
}

/** Bilinear-free nearest sample with wrap-around (the scans are tileable). */
export function sample(px: Pixels, u: number, v: number, out: number[]) {
  const x = ((Math.floor(u * px.w) % px.w) + px.w) % px.w;
  // image rows go down, v goes up
  const y = ((Math.floor((1 - v) * px.h) % px.h) + px.h) % px.h;
  const i = (y * px.w + x) * 4;
  out[0] = px.data[i]! / 255;
  out[1] = px.data[i + 1]! / 255;
  out[2] = px.data[i + 2]! / 255;
}
