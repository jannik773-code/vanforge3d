import type { Material, Project } from "./model";
import { tr } from "./i18n";

/** Rubriken der Materialauswahl in Anzeigereihenfolge. */
export const MATERIAL_CATEGORIES = [
  "Holz hell",
  "Holz dunkel",
  "Plattenwerkstoffe",
  "Wand- & Deckenverkleidung",
  "Akustik (Decke & Wand)",
  "Filz & Teppich (Wand)",
  "Bodenbelag",
  "Polster & Stoffe",
  "Leder & Kunstleder",
  "Arbeitsplatte & Stein",
  "Fliesen & Spritzschutz",
  "Metall",
  "Kunststoff & Glas",
  "Dämmung",
] as const;
export type MaterialCategory = (typeof MATERIAL_CATEGORIES)[number];

/** Für welche Ausbauschicht ein Material typischerweise passt (Material-Reiter). */
export const ZONE_CATEGORIES: Record<"wall" | "ceiling" | "floor" | "wheelarch", MaterialCategory[]> = {
  wall: ["Filz & Teppich (Wand)", "Wand- & Deckenverkleidung", "Akustik (Decke & Wand)", "Holz hell", "Holz dunkel", "Plattenwerkstoffe", "Leder & Kunstleder", "Polster & Stoffe"],
  ceiling: ["Akustik (Decke & Wand)", "Wand- & Deckenverkleidung", "Holz hell", "Holz dunkel", "Filz & Teppich (Wand)", "Plattenwerkstoffe"],
  floor: ["Bodenbelag", "Holz hell", "Holz dunkel", "Filz & Teppich (Wand)", "Plattenwerkstoffe"],
  wheelarch: ["Filz & Teppich (Wand)", "Leder & Kunstleder", "Polster & Stoffe", "Bodenbelag"],
};

/**
 * Standard-Materialbibliothek. Dichten sind typische Richtwerte aus Herstellerdatenblättern
 * gängiger Produkte und dienen ausschließlich einer GESCHÄTZTEN Gewichtsangabe.
 * Preise sind bewusst leer (null) – bitte eigene Einkaufspreise eintragen.
 * Optik: "finish" wählt das prozedurale Oberflächenbild (siehe viewport/materialLook.ts).
 */
export function defaultMaterials(): Material[] {
  const SHEET = { length: 2500, width: 1250 };
  const m = (
    id: string,
    name: string,
    density: number,
    color: string,
    kind: Material["kind"],
    category: MaterialCategory,
    finish: string,
    defaultThickness?: number,
    sheetFormat: Material["sheetFormat"] = null,
  ): Material => ({ id, name, density, color, kind, pricePerM2: null, builtin: true, sheetFormat, category, finish, ...(defaultThickness ? { defaultThickness } : {}) });
  return [
    // ---- bisherige Materialien (Kennungen bleiben unverändert, Projekte verweisen darauf)
    m("birch", tr("Birke Multiplex"), 680, "#e2c79c", "wood", "Plattenwerkstoffe", "plywood", 15, SHEET),
    m("poplar", tr("Pappelsperrholz"), 450, "#ead8b2", "wood", "Plattenwerkstoffe", "plywood", 15, SHEET),
    m("mdf", "MDF", 750, "#b99a76", "wood", "Plattenwerkstoffe", "mdf", 18, { length: 2800, width: 2070 }),
    m("alu", tr("Aluminiumprofil"), 2700, "#c8cdd3", "metal", "Metall", "metal"),
    m("steel", tr("Stahl (verzinkt)"), 7850, "#a4aab1", "metal", "Metall", "galvanized"),
    m("plastic", tr("Kunststoff (PP)"), 910, "#33373e", "plastic", "Kunststoff & Glas", "plastic"),
    m("felt", tr("Filz / Dämmvlies"), 100, "#8d9198", "textile", "Dämmung", "felt"),
    m("vinyl", tr("Vinyl"), 1300, "#8a8178", "plastic", "Bodenbelag", "plastic"),
    m("foam", tr("Schaumstoff / XPS"), 35, "#a8c3dc", "foam", "Dämmung", "foam"),
    m("upholstery", tr("Polster"), 60, "#56606c", "textile", "Polster & Stoffe", "textile"),
    m("alubutyl", tr("Alubutyl 2 mm (Entdröhnung)"), 1700, "#9aa0a6", "metal", "Dämmung", "foil", 2),
    m("armaflex", tr("Armaflex AF (Kautschuk-Dämmung)"), 60, "#2d3035", "foam", "Dämmung", "foam-rubber", 19),
    // Selbstklebende Platten zum Zuschneiden einzelner Stücke (Zuschnitt auf Platten 2.000 × 1.000 mm)
    m("armaflex-sk", tr("Armaflex AF selbstklebend (Platte 2000 × 1000)"), 60, "#2d3035", "foam", "Dämmung", "foam-rubber", 19, { length: 2000, width: 1000 }),
    m("felt-light", tr("Filz hell (Nadelfilz/Akustikfilz)"), 220, "#ddd6ca", "textile", "Filz & Teppich (Wand)", "felt", 3),
    m("oak", tr("Eiche massiv (Deckenlamellen)"), 690, "#d2ae7c", "wood", "Holz hell", "wood", 12),
    m("cushion-sand", tr("Polster Kaltschaum, Bezug Sand"), 45, "#b9ab95", "textile", "Polster & Stoffe", "linen", 100),
    m("cushion-olive", tr("Polster Kaltschaum, Bezug Oliv"), 45, "#7d8466", "textile", "Polster & Stoffe", "linen", 100),
    m("glass", tr("Acrylglas getönt (Fenster)"), 1190, "#30363d", "plastic", "Kunststoff & Glas", "glass"),
    m("stainless", tr("Edelstahl"), 7900, "#c9ced3", "metal", "Metall", "metal"),

    // ---- Holz hell
    m("maple", tr("Ahorn (fein, fast ohne Zeichnung)"), 650, "#ead5b0", "wood", "Holz hell", "wood-fine", 18),
    m("beech", tr("Buche gedämpft"), 720, "#dcab80", "wood", "Holz hell", "wood-fine", 18),
    m("ash", tr("Esche (kräftige Fladerung)"), 690, "#ddc59f", "wood", "Holz hell", "wood-cathedral", 18),
    m("oak-cathedral", tr("Eiche Furnier, gefladert"), 690, "#cfa772", "wood", "Holz hell", "wood-cathedral", 18),
    m("oak-wild", tr("Wildeiche geölt (mit Ästen)"), 690, "#c69a64", "wood", "Holz hell", "wood-knotty", 18),
    m("oak-white", tr("Eiche weiß geölt"), 690, "#e3d3bb", "wood", "Holz hell", "wood", 18),
    m("pine", tr("Kiefer (astig)"), 520, "#e5c48d", "wood", "Holz hell", "wood-knotty", 18),
    m("spruce", "Fichte/Tanne", 470, "#ecd4a6", "wood", "Holz hell", "wood", 18),
    m("larch", tr("Lärche (lebhafte Jahresringe)"), 600, "#d69c63", "wood", "Holz hell", "wood-cathedral", 18),
    m("cherry", tr("Kirschbaum"), 600, "#c98a5e", "wood", "Holz hell", "wood-fine", 18),
    m("bamboo", tr("Bambus natur (Mehrschicht)"), 700, "#dcbd7e", "wood", "Holz hell", "bamboo", 19),
    m("birch-solid", tr("Birke massiv"), 650, "#e8d2a8", "wood", "Holz hell", "wood-fine", 18),

    // ---- Holz dunkel
    m("walnut", tr("Nussbaum amerikanisch"), 640, "#6b4a33", "wood", "Holz dunkel", "wood-rift", 18),
    m("walnut-cathedral", tr("Nussbaum Furnier, gefladert"), 640, "#5e402b", "wood", "Holz dunkel", "wood-cathedral", 18),
    m("oak-smoked", tr("Eiche geräuchert"), 690, "#6e5139", "wood", "Holz dunkel", "wood-cathedral", 18),
    m("oak-dark", tr("Eiche dunkel gebeizt"), 690, "#5a4030", "wood", "Holz dunkel", "wood", 18),
    m("teak", tr("Teak"), 650, "#9b6b3f", "wood", "Holz dunkel", "wood-rift", 18),
    m("wenge", tr("Wenge (sehr dunkel, streifig)"), 870, "#3e2c21", "wood", "Holz dunkel", "wood-rift", 18),
    m("mahogany", tr("Mahagoni / Sapeli"), 640, "#7b412b", "wood", "Holz dunkel", "wood-rift", 18),
    m("thermo-ash", tr("Thermo-Esche"), 600, "#8a5f3c", "wood", "Holz dunkel", "wood-cathedral", 18),
    m("bamboo-dark", tr("Bambus karbonisiert"), 700, "#8c6038", "wood", "Holz dunkel", "bamboo", 19),
    m("reclaimed", tr("Altholz (gebürstet, Risse)"), 500, "#8a7256", "wood", "Holz dunkel", "wood-rustic", 20),
    m("reclaimed-grey", tr("Altholz sonnenvergraut"), 480, "#8e877c", "wood", "Holz dunkel", "wood-rustic", 20),
    m("charred", tr("Geflammtes Holz (Shou Sugi Ban)"), 450, "#2b2522", "wood", "Holz dunkel", "charred", 20),

    // ---- Plattenwerkstoffe
    m("birch-white", tr("Birke Multiplex weiß lasiert"), 680, "#efe8dc", "wood", "Plattenwerkstoffe", "plywood", 15, SHEET),
    m("poplar-light", tr("Pappel Leichtbausperrholz 12 mm"), 400, "#e8dbbd", "wood", "Plattenwerkstoffe", "plywood", 12, SHEET),
    m("plywood-hpl-white", tr("Multiplex mit HPL weiß"), 720, "#f2f1ec", "wood", "Plattenwerkstoffe", "hpl", 15, SHEET),
    m("plywood-hpl-anthracite", tr("Multiplex mit HPL anthrazit"), 720, "#3a3d41", "wood", "Plattenwerkstoffe", "hpl", 15, SHEET),
    m("plywood-hpl-sage", tr("Multiplex mit HPL salbeigrün"), 720, "#9aa68c", "wood", "Plattenwerkstoffe", "hpl", 15, SHEET),
    m("mdf-white", tr("MDF lackiert weiß"), 750, "#f3f1ec", "wood", "Plattenwerkstoffe", "painted", 16, { length: 2800, width: 2070 }),
    m("mdf-sage", tr("MDF lackiert salbei"), 750, "#a1ab92", "wood", "Plattenwerkstoffe", "painted", 16, { length: 2800, width: 2070 }),
    m("mdf-navy", tr("MDF lackiert nachtblau"), 750, "#2e3b52", "wood", "Plattenwerkstoffe", "painted", 16, { length: 2800, width: 2070 }),
    m("mdf-terracotta", tr("MDF lackiert terrakotta"), 750, "#b26b4e", "wood", "Plattenwerkstoffe", "painted", 16, { length: 2800, width: 2070 }),
    m("mdf-black", tr("MDF lackiert schwarz matt"), 750, "#232325", "wood", "Plattenwerkstoffe", "painted", 16, { length: 2800, width: 2070 }),
    m("osb", "OSB-Platte", 620, "#c9a46a", "wood", "Plattenwerkstoffe", "osb", 15, SHEET),
    m("screenprint", tr("Siebdruckplatte braun (Boden)"), 700, "#4b3527", "wood", "Plattenwerkstoffe", "screenprint", 12, SHEET),
    m("cork-board", tr("Korkplatte"), 250, "#b98a5a", "wood", "Plattenwerkstoffe", "cork", 10),

    // ---- Wand- & Deckenverkleidung
    m("tg-spruce", tr("Profilholz Fichte (Nut & Feder)"), 470, "#e7c995", "wood", "Wand- & Deckenverkleidung", "planks-knotty", 12),
    m("tg-pine-white", tr("Profilholz weiß lasiert"), 470, "#ece5d8", "wood", "Wand- & Deckenverkleidung", "planks-knotty", 12),
    m("tg-oak", tr("Profilholz Eiche"), 690, "#c9a171", "wood", "Wand- & Deckenverkleidung", "planks", 12),
    m("tg-walnut", tr("Profilholz Nussbaum dunkel"), 640, "#5e4230", "wood", "Wand- & Deckenverkleidung", "planks", 12),
    m("tg-grey", tr("Profilholz grau lasiert"), 470, "#a7a49c", "wood", "Wand- & Deckenverkleidung", "planks", 12),
    m("tg-cedar", tr("Profilholz Zeder (rötlich)"), 380, "#b9784f", "wood", "Wand- & Deckenverkleidung", "planks-knotty", 12),
    m("cane", tr("Wiener Geflecht / Rattan (Fronten, Paneele)"), 400, "#d9b67d", "other", "Wand- & Deckenverkleidung", "cane", 3),
    m("cane-dark", tr("Wiener Geflecht dunkel"), 400, "#7d5a3a", "other", "Wand- & Deckenverkleidung", "cane", 3),

    // ---- Akustik
    m("slats-oak", tr("Akustik-Lamellen Eiche auf Filz schwarz"), 420, "#c9a170", "wood", "Akustik (Decke & Wand)", "slats", 21),
    m("slats-oak-white", tr("Akustik-Lamellen Eiche weiß auf Filz grau"), 420, "#e6d6bb", "wood", "Akustik (Decke & Wand)", "slats-grey", 21),
    m("slats-walnut", tr("Akustik-Lamellen Nussbaum auf Filz schwarz"), 420, "#614330", "wood", "Akustik (Decke & Wand)", "slats", 21),
    m("slats-smoked", tr("Akustik-Lamellen Räuchereiche auf Filz schwarz"), 420, "#6f523a", "wood", "Akustik (Decke & Wand)", "slats", 21),
    m("slats-black", tr("Akustik-Lamellen schwarz auf Filz schwarz"), 420, "#2a2a2c", "wood", "Akustik (Decke & Wand)", "slats", 21),
    m("slats-narrow-oak", tr("Akustik-Lamellen schmal, Eiche"), 420, "#cda775", "wood", "Akustik (Decke & Wand)", "slats-narrow", 21),
    m("pet-grooves-light", tr("PET-Akustikplatte gerillt, hellgrau"), 200, "#c9c7c2", "textile", "Akustik (Decke & Wand)", "acoustic-grooves", 12),
    m("pet-grooves-anthracite", tr("PET-Akustikplatte gerillt, anthrazit"), 200, "#4a4c50", "textile", "Akustik (Decke & Wand)", "acoustic-grooves", 12),
    m("hex-sand", tr("Akustik-Sechsecke Filz, Sand/Wollweiß"), 200, "#cdbfa5", "textile", "Akustik (Decke & Wand)", "acoustic-hex-mix", 9),
    m("hex-grey", tr("Akustik-Sechsecke Filz, Grau"), 200, "#8b8e93", "textile", "Akustik (Decke & Wand)", "acoustic-hex", 9),
    m("hex-sage", tr("Akustik-Sechsecke Filz, Salbei"), 200, "#97a38b", "textile", "Akustik (Decke & Wand)", "acoustic-hex-mix", 9),
    m("hex-petrol", tr("Akustik-Sechsecke Filz, Petrol"), 200, "#2f5a61", "textile", "Akustik (Decke & Wand)", "acoustic-hex", 9),
    m("squares-anthracite", tr("3D-Filzkacheln gepolstert, anthrazit"), 180, "#4a4d52", "textile", "Akustik (Decke & Wand)", "acoustic-squares", 25),
    m("squares-beige", tr("3D-Filzkacheln gepolstert, beige"), 180, "#cbbba0", "textile", "Akustik (Decke & Wand)", "acoustic-squares", 25),
    m("foam-pyramid", tr("Akustikschaum Pyramiden, anthrazit"), 30, "#3b3d41", "foam", "Akustik (Decke & Wand)", "acoustic-pyramid", 30),
    m("foam-wave", tr("Akustikschaum Noppen, grau"), 30, "#6d7075", "foam", "Akustik (Decke & Wand)", "acoustic-wave", 30),
    m("perforated-birch", tr("Akustik-Lochplatte Birke"), 600, "#e0c79c", "wood", "Akustik (Decke & Wand)", "perforated-wood", 16),

    // ---- Filz & Teppich (Wand)
    m("felt-anthracite", tr("Nadelfilz anthrazit"), 220, "#3f4246", "textile", "Filz & Teppich (Wand)", "felt", 3),
    m("felt-grey-melange", tr("Nadelfilz hellgrau meliert"), 220, "#b4b4b1", "textile", "Filz & Teppich (Wand)", "felt-melange", 3),
    m("felt-darkgrey-melange", tr("Nadelfilz dunkelgrau meliert"), 220, "#696b6e", "textile", "Filz & Teppich (Wand)", "felt-melange", 3),
    m("felt-sand", tr("Nadelfilz sand"), 220, "#cbb994", "textile", "Filz & Teppich (Wand)", "felt", 3),
    m("felt-mocha", tr("Nadelfilz mokka"), 220, "#6b5747", "textile", "Filz & Teppich (Wand)", "felt", 3),
    m("felt-petrol", tr("Nadelfilz petrol"), 220, "#2f5960", "textile", "Filz & Teppich (Wand)", "felt", 3),
    m("felt-navy", tr("Nadelfilz marine"), 220, "#2b3448", "textile", "Filz & Teppich (Wand)", "felt", 3),
    m("felt-sage", tr("Nadelfilz salbeigrün"), 220, "#8d9a80", "textile", "Filz & Teppich (Wand)", "felt", 3),
    m("felt-olive", tr("Nadelfilz oliv"), 220, "#66694a", "textile", "Filz & Teppich (Wand)", "felt", 3),
    m("felt-bordeaux", tr("Nadelfilz bordeaux"), 220, "#6a2c34", "textile", "Filz & Teppich (Wand)", "felt", 3),
    m("felt-mustard", tr("Nadelfilz senfgelb"), 220, "#c49a3c", "textile", "Filz & Teppich (Wand)", "felt", 3),
    m("felt-terracotta", tr("Nadelfilz terrakotta"), 220, "#a95e44", "textile", "Filz & Teppich (Wand)", "felt", 3),
    m("felt-stretch-grey", tr("4-Wege-Stretchfilz grau meliert"), 250, "#8f9195", "textile", "Filz & Teppich (Wand)", "felt-melange", 3),
    m("felt-wool", tr("Wollfilz natur meliert"), 300, "#d8cfbf", "textile", "Filz & Teppich (Wand)", "felt-melange", 5),
    m("vanliner-grey", tr("Van-Liner Teppich (dehnbar), grau"), 250, "#5b5e63", "textile", "Filz & Teppich (Wand)", "velour", 3),
    m("vanliner-black", tr("Van-Liner Teppich (dehnbar), schwarz"), 250, "#2c2d30", "textile", "Filz & Teppich (Wand)", "velour", 3),
    m("vanliner-beige", tr("Van-Liner Teppich (dehnbar), beige"), 250, "#a69a86", "textile", "Filz & Teppich (Wand)", "velour", 3),
    m("carpet-loop", tr("Schlingenteppich grau-beige"), 400, "#968d7e", "textile", "Filz & Teppich (Wand)", "carpet-loop", 6),

    // ---- Bodenbelag
    m("vinyl-oak", tr("Vinyldiele Eiche natur"), 1300, "#c3a079", "plastic", "Bodenbelag", "floor-planks", 4),
    m("vinyl-oak-grey", tr("Vinyldiele Eiche grau (Treibholz)"), 1300, "#a59b8e", "plastic", "Bodenbelag", "floor-planks", 4),
    m("vinyl-oak-white", tr("Vinyldiele Eiche weiß"), 1300, "#ddd3c2", "plastic", "Bodenbelag", "floor-planks", 4),
    m("vinyl-walnut", tr("Vinyldiele Nussbaum dunkel"), 1300, "#5f4533", "plastic", "Bodenbelag", "floor-planks", 4),
    m("vinyl-concrete", tr("Vinyl Betonoptik"), 1300, "#9d9b96", "plastic", "Bodenbelag", "concrete", 3),
    m("vinyl-terrazzo", tr("Vinyl Terrazzo-Optik"), 1300, "#dcd6cc", "plastic", "Bodenbelag", "terrazzo", 3),
    m("laminate-oak", tr("Klick-Laminat Eiche hell"), 900, "#d0b185", "wood", "Bodenbelag", "floor-planks", 8),
    m("parquet-oak", tr("Fertigparkett Eiche geölt"), 690, "#bf935f", "wood", "Bodenbelag", "floor-planks", 10),
    m("cork-floor", tr("Korkboden natur"), 450, "#b4865a", "wood", "Bodenbelag", "cork", 6),
    m("rubber-coin", tr("Gummi-Noppenboden schwarz"), 1400, "#2a2b2e", "plastic", "Bodenbelag", "rubber-coin", 3),
    m("tread-alu", tr("Riffelblech Aluminium"), 2700, "#c3c8cd", "metal", "Bodenbelag", "tread", 3),

    // ---- Polster & Stoffe
    m("linen-natural", tr("Polster Leinen natur"), 45, "#cfc3ae", "textile", "Polster & Stoffe", "linen", 100),
    m("linen-anthracite", tr("Polster Leinen anthrazit"), 45, "#4a4b4e", "textile", "Polster & Stoffe", "linen", 100),
    m("linen-sage", tr("Polster Leinen salbei"), 45, "#9aa58c", "textile", "Polster & Stoffe", "linen", 100),
    m("cord-rust", tr("Polster Cord rost"), 45, "#a25a36", "textile", "Polster & Stoffe", "cord", 100),
    m("cord-mustard", tr("Polster Cord senf"), 45, "#bf8e36", "textile", "Polster & Stoffe", "cord", 100),
    m("cord-sage", tr("Polster Cord salbei"), 45, "#8b9a81", "textile", "Polster & Stoffe", "cord", 100),
    m("cord-brown", tr("Polster Cord schokobraun"), 45, "#5a3f2e", "textile", "Polster & Stoffe", "cord", 100),
    m("boucle-white", tr("Polster Bouclé wollweiß"), 45, "#e6e0d3", "textile", "Polster & Stoffe", "boucle", 100),
    m("boucle-grey", tr("Polster Bouclé grau"), 45, "#8f8c87", "textile", "Polster & Stoffe", "boucle", 100),
    m("velvet-petrol", tr("Polster Samt petrol"), 45, "#2f5b63", "textile", "Polster & Stoffe", "velour", 100),
    m("velvet-green", tr("Polster Samt flaschengrün"), 45, "#2f4a3a", "textile", "Polster & Stoffe", "velour", 100),
    m("velvet-rose", tr("Polster Samt altrosa"), 45, "#b88a86", "textile", "Polster & Stoffe", "velour", 100),
    m("canvas-navy", tr("Polster Canvas marine"), 45, "#2d3a52", "textile", "Polster & Stoffe", "canvas", 100),
    m("canvas-sand", tr("Polster Canvas sand (outdoor)"), 45, "#c2b291", "textile", "Polster & Stoffe", "canvas", 100),
    m("weave-terracotta", tr("Polster Webstoff terrakotta"), 45, "#b0644a", "textile", "Polster & Stoffe", "textile", 100),
    m("weave-grey", tr("Polster Webstoff grau meliert"), 45, "#7a7c80", "textile", "Polster & Stoffe", "textile", 100),
    m("mattress-foam", tr("Matratze Kaltschaum (ohne Bezug)"), 45, "#efe7cf", "foam", "Polster & Stoffe", "foam", 100),
    m("curtain-blackout", tr("Vorhang Verdunkelung grau"), 300, "#6e7074", "textile", "Polster & Stoffe", "canvas", 1),
    m("curtain-linen", tr("Vorhang Leinen natur"), 250, "#d8ccb6", "textile", "Polster & Stoffe", "linen", 1),

    // ---- Leder & Kunstleder
    m("leather-cognac", tr("Kunstleder cognac"), 50, "#8b5530", "textile", "Leder & Kunstleder", "leather", 100),
    m("leather-black", tr("Kunstleder schwarz"), 50, "#262628", "textile", "Leder & Kunstleder", "leather", 100),
    m("leather-sand", tr("Kunstleder sand"), 50, "#bfa98a", "textile", "Leder & Kunstleder", "leather", 100),
    m("leather-darkbrown", tr("Kunstleder dunkelbraun"), 50, "#4e3426", "textile", "Leder & Kunstleder", "leather", 100),
    m("leather-olive", tr("Kunstleder oliv"), 50, "#5f6247", "textile", "Leder & Kunstleder", "leather", 100),
    m("nubuk-taupe", tr("Wildleder-Optik taupe"), 50, "#8a7b6c", "textile", "Leder & Kunstleder", "velour", 100),

    // ---- Arbeitsplatte & Stein
    m("block-oak", tr("Leimholz Eiche (Arbeitsplatte)"), 690, "#c99f6c", "wood", "Arbeitsplatte & Stein", "butcherblock", 27),
    m("block-beech", tr("Leimholz Buche (Arbeitsplatte)"), 720, "#d8a576", "wood", "Arbeitsplatte & Stein", "butcherblock", 27),
    m("block-walnut", tr("Leimholz Nussbaum (Arbeitsplatte)"), 640, "#6a4a33", "wood", "Arbeitsplatte & Stein", "butcherblock", 27),
    m("block-acacia", tr("Leimholz Akazie (Arbeitsplatte)"), 750, "#9b6a3e", "wood", "Arbeitsplatte & Stein", "butcherblock", 27),
    m("block-bamboo", tr("Bambus-Arbeitsplatte"), 700, "#d6b57a", "wood", "Arbeitsplatte & Stein", "bamboo", 26),
    m("marble-carrara", tr("Marmoroptik Carrara (HPL-Kompakt)"), 1400, "#edece8", "other", "Arbeitsplatte & Stein", "marble", 12),
    m("marble-nero", tr("Marmoroptik Nero (HPL-Kompakt)"), 1400, "#232427", "other", "Arbeitsplatte & Stein", "marble", 12),
    m("terrazzo-light", tr("Terrazzo hell"), 2300, "#e3ddd2", "other", "Arbeitsplatte & Stein", "terrazzo", 12),
    m("terrazzo-dark", tr("Terrazzo dunkel"), 2300, "#4a4b4d", "other", "Arbeitsplatte & Stein", "terrazzo", 12),
    m("concrete", tr("Beton / Mikrozement-Optik"), 1400, "#a7a39c", "other", "Arbeitsplatte & Stein", "concrete", 12),
    m("granite-black", tr("Granitoptik schwarz"), 1400, "#2b2b2d", "other", "Arbeitsplatte & Stein", "granite", 12),
    m("quartz-white", tr("Quarzoptik weiß"), 1400, "#efede9", "other", "Arbeitsplatte & Stein", "quartz", 12),
    m("hpl-compact-black", tr("HPL-Kompaktplatte schwarz"), 1400, "#1f2022", "other", "Arbeitsplatte & Stein", "hpl", 12),
    m("hpl-compact-white", tr("HPL-Kompaktplatte weiß"), 1400, "#f1f0ec", "other", "Arbeitsplatte & Stein", "hpl", 12),

    // ---- Fliesen & Spritzschutz
    m("tiles-white", tr("Metro-Fliesen weiß"), 2000, "#f3f2ee", "other", "Fliesen & Spritzschutz", "tiles-subway", 6),
    m("tiles-sage", tr("Metro-Fliesen salbeigrün"), 2000, "#9db09a", "other", "Fliesen & Spritzschutz", "tiles-subway", 6),
    m("tiles-navy", tr("Metro-Fliesen nachtblau"), 2000, "#2f4058", "other", "Fliesen & Spritzschutz", "tiles-subway", 6),
    m("tiles-terracotta", tr("Metro-Fliesen terrakotta"), 2000, "#b46c4f", "other", "Fliesen & Spritzschutz", "tiles-subway", 6),
    m("mosaic-white", tr("Mosaik weiß"), 2000, "#eeeeea", "other", "Fliesen & Spritzschutz", "tiles-mosaic", 5),
    m("mosaic-black", tr("Mosaik schwarz"), 2000, "#28292b", "other", "Fliesen & Spritzschutz", "tiles-mosaic", 5),
    m("hex-tiles-white", tr("Sechseckfliesen weiß"), 2000, "#f0efea", "other", "Fliesen & Spritzschutz", "tiles-hex", 6),
    m("hex-tiles-terracotta", tr("Sechseckfliesen terrakotta"), 2000, "#b56a4a", "other", "Fliesen & Spritzschutz", "tiles-hex", 6),
    m("splash-steel", tr("Spritzschutz Edelstahl gebürstet"), 7900, "#c9ced3", "metal", "Fliesen & Spritzschutz", "metal", 1),

    // ---- Metall
    m("alu-black", tr("Aluminium schwarz eloxiert"), 2700, "#2d2f33", "metal", "Metall", "metal", 3),
    m("alu-champagne", tr("Aluminium champagner eloxiert"), 2700, "#c9b896", "metal", "Metall", "metal", 3),
    m("steel-black", tr("Stahl pulverbeschichtet schwarz matt"), 7850, "#232427", "metal", "Metall", "powder", 2),
    m("steel-white", tr("Stahl pulverbeschichtet weiß"), 7850, "#ecebe7", "metal", "Metall", "powder", 2),
    m("steel-olive", tr("Stahl pulverbeschichtet oliv"), 7850, "#55583f", "metal", "Metall", "powder", 2),
    m("copper", tr("Kupfer gebürstet"), 8900, "#b8734a", "metal", "Metall", "metal", 1),
    m("copper-hammered", tr("Kupfer gehämmert"), 8900, "#b06a42", "metal", "Metall", "hammered", 1),
    m("brass", tr("Messing gebürstet"), 8500, "#c4a45c", "metal", "Metall", "metal", 1),
    m("perforated-alu", tr("Lochblech Aluminium"), 2700, "#c8ccd1", "metal", "Metall", "perforated-metal", 2),
    m("corten", tr("Cortenstahl (Rost-Optik)"), 7850, "#8a4a2a", "metal", "Metall", "rust", 2),

    // ---- Kunststoff & Glas
    m("abs-white", tr("Kunststoff ABS weiß"), 1050, "#efeeea", "plastic", "Kunststoff & Glas", "plastic", 3),
    m("abs-grey", tr("Kunststoff ABS grau"), 1050, "#8d9095", "plastic", "Kunststoff & Glas", "plastic", 3),
    m("abs-black-grain", tr("Kunststoff schwarz genarbt"), 1050, "#262729", "plastic", "Kunststoff & Glas", "plastic-grain", 3),
    m("acrylic-white", tr("Acrylglas opal (Leuchte)"), 1190, "#f4f4f2", "plastic", "Kunststoff & Glas", "hpl", 3),
    m("glass-clear", tr("Glas klar (Darstellung getönt)"), 2500, "#566169", "other", "Kunststoff & Glas", "glass", 4),

    // ---- Dämmung
    m("xtrem", tr("X-Trem Isolator (PE-Vlies)"), 30, "#e8e7e2", "foam", "Dämmung", "felt", 10),
    m("sheep-wool", tr("Schafwolle-Dämmung"), 25, "#e2dac8", "textile", "Dämmung", "wool", 50),
    m("rock-wool", tr("Mineralwolle"), 30, "#d7c27e", "other", "Dämmung", "wool", 50),
    m("pir-foil", tr("PIR-Platte alukaschiert"), 32, "#d9dcdf", "foam", "Dämmung", "foil", 20),
    m("xps-blue", tr("XPS-Platte (blau)"), 35, "#8eb3d6", "foam", "Dämmung", "foam", 20),
  ];
}

/**
 * Ergänzt fehlende Standardmaterialien (neue Versionen bringen neue mit) und frischt bei vorhandenen
 * Standardmaterialien Optik, Rubrik und Name auf. Eigene Preise bleiben erhalten. Eigene Materialien bleiben unverändert.
 */
export function withBuiltinMaterials(p: Project): Project {
  const defs = defaultMaterials();
  const byId = new Map(p.materials.map((x) => [x.id, x]));
  let changed = false;
  const merged = p.materials.map((x) => {
    const d = defs.find((y) => y.id === x.id);
    if (!d || !x.builtin) return x;
    if (x.finish === d.finish && x.category === d.category) return x;
    changed = true;
    return { ...x, finish: d.finish, category: d.category } as Material;
  });
  for (const d of defs)
    if (!byId.has(d.id)) {
      merged.push(d);
      changed = true;
    }
  return changed ? { ...p, materials: merged } : p;
}

export const PANEL_THICKNESS_PRESETS = [9, 12, 15, 18] as const;
/** Lieferbare Stärken Armaflex AF (selbstklebend) in mm */
export const ARMAFLEX_THICKNESSES = [3, 6, 12, 19] as const;
