import type { VerificationStatus } from "./model";
import { numberLocale, tr } from "./i18n";

/**
 * Befestiger (Normteile): Schrauben, Nieten, Einnietmuttern, Muttern, Scheiben.
 * Maße nach Norm (DIN/ISO-Nennmaße, gerundet) – Status ABGELEITET; Preise sind Richtwerte je Stück
 * bei Kauf in üblichen Packungsgrößen (Baumarkt/Onlinehandel) und daher GESCHÄTZT.
 *
 * Geometrie im lokalen Teilesystem (Bezugsecke wie alle Bauteile):
 *   - Achse senkrecht durch die Mitte von X/Y, zeigt nach +Z (aus der Fläche heraus)
 *   - z = 0: Spitze bzw. Ende des Schafts (steckt im Material)
 *   - z = embed: Oberfläche des Bauteils, auf dem der Befestiger sitzt
 *   - z = size.z: Oberkante des Kopfes
 */
export type FastenerKind = "wood-screw" | "sheet-screw" | "machine-screw" | "bolt" | "rivet" | "rivnut" | "nut" | "washer";
export type FastenerHead = "countersunk" | "pan" | "button" | "hex" | "carriage" | "dome-rivet" | "flat-rivet" | "rivnut" | "nut" | "washer";
export type FastenerDrive = "pz" | "tx" | "hex-socket" | "none";
export type FastenerFinish = "zinc" | "yellow-zinc" | "stainless" | "black" | "alu";

export interface FastenerSpec {
  id: string;
  kind: FastenerKind;
  /** Kurzname, z. B. „Spanplattenschraube 4 × 30“ */
  label: string;
  /** Norm bzw. Bauform */
  norm: string;
  /** Nenndurchmesser (Gewinde/Schaft) in mm; bei Scheiben/Muttern das Loch bzw. Gewinde */
  d: number;
  /** Schaftlänge in mm (bei Senkkopf inkl. Kopf, wie genormt); 0 bei Mutter/Scheibe */
  length: number;
  /** Außendurchmesser des Kopfes (bei Sechskant: Schlüsselweite) */
  headD: number;
  /** Kopfhöhe in mm (bei Senkkopf: Höhe des Kegels) */
  headH: number;
  head: FastenerHead;
  drive: FastenerDrive;
  finish: FastenerFinish;
  /** Gewindesteigung in mm (nur Darstellung) */
  pitch: number;
  /** Außendurchmesser des Nietmutter-Schafts bzw. Bohrung für Niete/Nietmutter */
  bodyD?: number;
  /** Bohrung in mm */
  drill?: number;
  /** Klemmbereich bzw. Materialstärke, wofür das Teil gedacht ist */
  grip?: string;
  /** Typische Verwendung im Van */
  use: string;
  /** Richtpreis je Stück in € (GESCHÄTZT) */
  priceEach: number;
  /** Übliche Packungsgröße (Stück) */
  pack: number;
  status: VerificationStatus;
}

const DENSITY: Record<FastenerFinish, number> = { zinc: 7.85, "yellow-zinc": 7.85, stainless: 7.9, black: 7.85, alu: 2.7 };

export const FINISH_LABEL: Record<FastenerFinish, string> = {
  zinc: "verzinkt",
  "yellow-zinc": tr("gelb verzinkt"),
  stainless: tr("Edelstahl A2"),
  black: "schwarz",
  alu: tr("Aluminium"),
};

export const FASTENER_KIND_LABEL: Record<FastenerKind, string> = {
  "wood-screw": tr("Holzschrauben"),
  "sheet-screw": tr("Blechschrauben"),
  "machine-screw": tr("Maschinenschrauben"),
  bolt: tr("Bolzen & Schlossschrauben"),
  rivet: tr("Blindnieten"),
  rivnut: tr("Einnietmuttern"),
  nut: tr("Muttern"),
  washer: tr("Unterlegscheiben"),
};

const S = "ABGELEITET" as const;

export const FASTENERS: FastenerSpec[] = [
  // ---- Holzschrauben (Möbelbau, Platten auf Latten) ----
  { id: "spax-3.5x16", kind: "wood-screw", label: tr("Spanplattenschraube 3,5 × 16"), norm: tr("Senkkopf, Pozidriv PZ2"), d: 3.5, length: 16, headD: 7, headH: 2.2, head: "countersunk", drive: "pz", finish: "yellow-zinc", pitch: 1.6, use: tr("Rückwände, Böden 6–9 mm, Scharniere, Schienen"), priceEach: 0.02, pack: 200, status: S },
  { id: "spax-4x16", kind: "wood-screw", label: tr("Spanplattenschraube 4 × 16"), norm: tr("Senkkopf, Pozidriv PZ2"), d: 4, length: 16, headD: 8, headH: 2.5, head: "countersunk", drive: "pz", finish: "yellow-zinc", pitch: 1.8, use: tr("Auszugsschienen, Beschläge auf 15–18 mm"), priceEach: 0.03, pack: 200, status: S },
  { id: "spax-4x30", kind: "wood-screw", label: tr("Spanplattenschraube 4 × 30"), norm: tr("Senkkopf, Pozidriv PZ2"), d: 4, length: 30, headD: 8, headH: 2.5, head: "countersunk", drive: "pz", finish: "yellow-zinc", pitch: 1.8, use: tr("Platte 12–15 mm auf Latte/Kante"), priceEach: 0.03, pack: 200, status: S },
  { id: "spax-4x35", kind: "wood-screw", label: tr("Spanplattenschraube 4 × 35"), norm: tr("Senkkopf, Pozidriv PZ2"), d: 4, length: 35, headD: 8, headH: 2.5, head: "countersunk", drive: "pz", finish: "yellow-zinc", pitch: 1.8, use: tr("Korpusverbindung 15–18 mm"), priceEach: 0.04, pack: 200, status: S },
  { id: "spax-4x40-a2", kind: "wood-screw", label: tr("Spanplattenschraube 4 × 40"), norm: tr("Senkkopf, Torx TX20"), d: 4, length: 40, headD: 8, headH: 2.5, head: "countersunk", drive: "tx", finish: "stainless", pitch: 1.8, use: tr("Bodenplatte auf Latten, feuchte Bereiche"), priceEach: 0.09, pack: 100, status: S },
  { id: "spax-5x50", kind: "wood-screw", label: tr("Spanplattenschraube 5 × 50"), norm: tr("Senkkopf, Torx TX25"), d: 5, length: 50, headD: 10, headH: 3.1, head: "countersunk", drive: "tx", finish: "yellow-zinc", pitch: 2.2, use: tr("Latten, Bettrahmen, Kanthölzer"), priceEach: 0.06, pack: 100, status: S },
  { id: "pan-4x20", kind: "wood-screw", label: tr("Linsenkopf-Holzschraube 4 × 20"), norm: tr("Linsenkopf, Pozidriv PZ2"), d: 4, length: 20, headD: 8, headH: 3, head: "pan", drive: "pz", finish: "zinc", pitch: 1.8, use: tr("Winkel, Lochbleche, Kabelschellen auf Holz"), priceEach: 0.03, pack: 200, status: S },
  // ---- Blechschrauben ----
  { id: "sheet-4.2x16", kind: "sheet-screw", label: tr("Bohrschraube 4,2 × 16"), norm: tr("DIN 7504-N Linsenkopf, PH2"), d: 4.2, length: 16, headD: 8.2, headH: 3.1, head: "pan", drive: "pz", finish: "zinc", pitch: 1.4, grip: tr("Blech bis 1,75 mm"), use: tr("Latten/Halter direkt ins Karosserieblech (Rostschutz!)"), priceEach: 0.05, pack: 100, status: S },
  { id: "sheet-4.8x19-a2", kind: "sheet-screw", label: tr("Blechschraube 4,8 × 19"), norm: tr("DIN 7981 Linsenkopf, PH2"), d: 4.8, length: 19, headD: 9.5, headH: 3.5, head: "pan", drive: "pz", finish: "stainless", pitch: 1.6, use: tr("Lüftungsgitter, Abdeckungen außen"), priceEach: 0.1, pack: 100, status: S },
  { id: "sheet-cs-4.2x32-black", kind: "sheet-screw", label: tr("Senkkopf-Blechschraube 4,2 × 32 schwarz"), norm: tr("DIN 7982 Senkkopf, PH2"), d: 4.2, length: 32, headD: 8, headH: 2.6, head: "countersunk", drive: "pz", finish: "black", pitch: 1.4, use: tr("Verkleidungsplatten in U-Clips (durch Platte und Dämmung)"), priceEach: 0.08, pack: 100, status: S },
  // ---- Maschinenschrauben (in Einnietmuttern) ----
  { id: "iso10642-m4x30-black", kind: "machine-screw", label: tr("Senkschraube M4 × 30 schwarz"), norm: tr("ISO 10642, Innensechskant"), d: 4, length: 30, headD: 8, headH: 2.3, head: "countersunk", drive: "hex-socket", finish: "black", pitch: 0.7, use: tr("Verkleidungsplatten in M4-Einnietmuttern (durch Platte und Dämmung)"), priceEach: 0.1, pack: 100, status: S },
  { id: "iso7380-m5x16", kind: "machine-screw", label: tr("Linsenkopfschraube M5 × 16"), norm: tr("ISO 7380, Innensechskant"), d: 5, length: 16, headD: 9.5, headH: 2.75, head: "button", drive: "hex-socket", finish: "stainless", pitch: 0.8, use: tr("Halter, Kabelkanäle an M5-Nietmuttern"), priceEach: 0.12, pack: 50, status: S },
  { id: "iso7380-m6x20", kind: "machine-screw", label: tr("Linsenkopfschraube M6 × 20"), norm: tr("ISO 7380, Innensechskant"), d: 6, length: 20, headD: 10.5, headH: 3.3, head: "button", drive: "hex-socket", finish: "stainless", pitch: 1, use: tr("Möbel/Latten an M6-Nietmuttern in der Karosserie"), priceEach: 0.15, pack: 50, status: S },
  { id: "iso7380-m6x30", kind: "machine-screw", label: tr("Linsenkopfschraube M6 × 30"), norm: tr("ISO 7380, Innensechskant"), d: 6, length: 30, headD: 10.5, headH: 3.3, head: "button", drive: "hex-socket", finish: "black", pitch: 1, use: tr("Möbelbefestigung durch 18-mm-Platte in Nietmutter"), priceEach: 0.18, pack: 50, status: S },
  { id: "iso10642-m6x25", kind: "machine-screw", label: tr("Senkschraube M6 × 25"), norm: tr("ISO 10642, Innensechskant"), d: 6, length: 25, headD: 12, headH: 3.3, head: "countersunk", drive: "hex-socket", finish: "stainless", pitch: 1, use: tr("bündig versenkt, z. B. Bodenplatte in Nietmutter"), priceEach: 0.16, pack: 50, status: S },
  { id: "iso7380-m8x25", kind: "machine-screw", label: tr("Linsenkopfschraube M8 × 25"), norm: tr("ISO 7380, Innensechskant"), d: 8, length: 25, headD: 14, headH: 4.4, head: "button", drive: "hex-socket", finish: "stainless", pitch: 1.25, use: tr("schwere Möbel, Bettgestell an M8-Nietmuttern"), priceEach: 0.3, pack: 25, status: S },
  { id: "din933-m8x40", kind: "bolt", label: tr("Sechskantschraube M8 × 40"), norm: tr("DIN 933 / ISO 4017, SW 13"), d: 8, length: 40, headD: 13, headH: 5.3, head: "hex", drive: "none", finish: "zinc", pitch: 1.25, use: tr("Durchgangsverschraubung mit Karosseriescheibe + Mutter"), priceEach: 0.18, pack: 50, status: S },
  { id: "din603-m8x60", kind: "bolt", label: tr("Schlossschraube M8 × 60"), norm: tr("DIN 603, Flachrundkopf mit Vierkant"), d: 8, length: 60, headD: 20.5, headH: 4.4, head: "carriage", drive: "none", finish: "zinc", pitch: 1.25, use: tr("Sitzkonsole/Gurtpunkt durch den Boden (mit großer Gegenplatte!)"), priceEach: 0.35, pack: 25, status: S },
  // ---- Blindnieten ----
  { id: "rivet-4x10-alu", kind: "rivet", label: tr("Blindniete 4,0 × 10"), norm: tr("DIN 7337 Flachrundkopf, Alu/Stahl"), d: 4, length: 10, headD: 8, headH: 1.3, head: "dome-rivet", drive: "none", finish: "alu", pitch: 0, drill: 4.1, grip: tr("Klemmbereich 4,5–6 mm"), use: tr("Lochbleche, Halter, Kabelbinder-Sockel"), priceEach: 0.03, pack: 200, status: S },
  { id: "rivet-4.8x12-alu", kind: "rivet", label: tr("Blindniete 4,8 × 12"), norm: tr("DIN 7337 Flachrundkopf, Alu/Stahl"), d: 4.8, length: 12, headD: 9.5, headH: 1.6, head: "dome-rivet", drive: "none", finish: "alu", pitch: 0, drill: 4.9, grip: tr("Klemmbereich 5–8 mm"), use: tr("Winkel/Schienen an Blech"), priceEach: 0.04, pack: 200, status: S },
  { id: "rivet-4.8x12-black", kind: "rivet", label: tr("Blindniete 4,8 × 12 schwarz"), norm: tr("DIN 7337 Flachrundkopf, Alu lackiert"), d: 4.8, length: 12, headD: 9.5, headH: 1.6, head: "dome-rivet", drive: "none", finish: "black", pitch: 0, drill: 4.9, grip: tr("Klemmbereich 5–8 mm"), use: tr("sichtbar auf dunklen Flächen"), priceEach: 0.06, pack: 100, status: S },
  { id: "rivet-4x8-a2-flat", kind: "rivet", label: tr("Blindniete 4,0 × 8 Edelstahl"), norm: tr("ISO 15983 Flachrundkopf, A2/A2"), d: 4, length: 8, headD: 8, headH: 1.0, head: "flat-rivet", drive: "none", finish: "stainless", pitch: 0, drill: 4.1, grip: tr("Klemmbereich 3–4,5 mm"), use: tr("außen: Dachträger-Abdeckungen, Lüfterblenden"), priceEach: 0.08, pack: 100, status: S },
  // ---- Einnietmuttern ----
  { id: "rivnut-m4", kind: "rivnut", label: tr("Einnietmutter M4"), norm: tr("Flachrundkopf, Stahl verzinkt, glatter Schaft"), d: 4, length: 11, headD: 9, headH: 0.8, head: "rivnut", drive: "none", finish: "zinc", pitch: 0.7, bodyD: 6, drill: 6.1, grip: tr("Klemmbereich 0,5–3 mm"), use: tr("Verkleidungsplatten in vorhandene Löcher der Karosserie"), priceEach: 0.1, pack: 50, status: S },
  { id: "rivnut-m5", kind: "rivnut", label: tr("Einnietmutter M5"), norm: tr("Flachrundkopf, Stahl verzinkt, glatter Schaft"), d: 5, length: 13.5, headD: 10, headH: 1.0, head: "rivnut", drive: "none", finish: "zinc", pitch: 0.8, bodyD: 7, drill: 7.1, grip: tr("Klemmbereich 0,5–3 mm"), use: tr("Halter, Kabelkanal, Verkleidung"), priceEach: 0.12, pack: 50, status: S },
  { id: "rivnut-m6", kind: "rivnut", label: tr("Einnietmutter M6"), norm: tr("Flachrundkopf, Stahl verzinkt, gerändelt"), d: 6, length: 15.5, headD: 13, headH: 1.5, head: "rivnut", drive: "none", finish: "zinc", pitch: 1, bodyD: 9, drill: 9.1, grip: tr("Klemmbereich 0,5–3 mm"), use: tr("Möbel- und Lattenbefestigung in Karosseriestreben"), priceEach: 0.15, pack: 50, status: S },
  { id: "rivnut-m8", kind: "rivnut", label: tr("Einnietmutter M8"), norm: tr("Flachrundkopf, Stahl verzinkt, gerändelt"), d: 8, length: 18, headD: 15, headH: 1.5, head: "rivnut", drive: "none", finish: "zinc", pitch: 1.25, bodyD: 11, drill: 11.1, grip: tr("Klemmbereich 0,5–3,5 mm"), use: tr("schwere Möbel, Bettgestell, Tischfuß"), priceEach: 0.25, pack: 25, status: S },
  { id: "rivnut-m6-a2", kind: "rivnut", label: tr("Einnietmutter M6 Edelstahl"), norm: tr("Flachrundkopf, A2, gerändelt"), d: 6, length: 15.5, headD: 13, headH: 1.5, head: "rivnut", drive: "none", finish: "stainless", pitch: 1, bodyD: 9, drill: 9.1, grip: tr("Klemmbereich 0,5–3 mm"), use: tr("Dach/außen (Solarhalter, Dachträger)"), priceEach: 0.4, pack: 25, status: S },
  // ---- Muttern & Scheiben ----
  { id: "din985-m6", kind: "nut", label: tr("Sicherungsmutter M6"), norm: tr("DIN 985 mit Klemmteil, SW 10"), d: 6, length: 0, headD: 10, headH: 6, head: "nut", drive: "none", finish: "zinc", pitch: 1, use: tr("Durchgangsverschraubung, rüttelsicher"), priceEach: 0.05, pack: 100, status: S },
  { id: "din985-m8", kind: "nut", label: tr("Sicherungsmutter M8"), norm: tr("DIN 985 mit Klemmteil, SW 13"), d: 8, length: 0, headD: 13, headH: 8, head: "nut", drive: "none", finish: "zinc", pitch: 1.25, use: tr("Durchgangsverschraubung, rüttelsicher"), priceEach: 0.08, pack: 100, status: S },
  { id: "uclip-4.2-black", kind: "nut", label: tr("U-Clip Blechmutter 4,2"), norm: tr("Federstahl, für Lochrand 0,8–2,5 mm"), d: 4.2, length: 0, headD: 12, headH: 4, head: "nut", drive: "none", finish: "black", pitch: 1.4, grip: tr("Blech 0,8–2,5 mm"), use: tr("in vorhandene Langlöcher stecken, Platte ohne Bohren ins Blech"), priceEach: 0.12, pack: 50, status: S },
  { id: "finish-washer-4-black", kind: "washer", label: tr("Rosettenscheibe 4 mm schwarz"), norm: tr("Senkscheibe (Finish-Unterlegscheibe) für Senkkopf 4 mm"), d: 4.3, length: 0, headD: 12, headH: 2.5, head: "washer", drive: "none", finish: "black", pitch: 0, use: tr("sichtbare Senkschrauben auf dünnen Sichtplatten"), priceEach: 0.08, pack: 100, status: S },
  { id: "din125-m6", kind: "washer", label: tr("Unterlegscheibe M6"), norm: tr("DIN 125 / ISO 7089, 6,4 × 12 × 1,6"), d: 6.4, length: 0, headD: 12, headH: 1.6, head: "washer", drive: "none", finish: "stainless", pitch: 0, use: tr("unter Schraubenkopf/Mutter"), priceEach: 0.02, pack: 200, status: S },
  { id: "din9021-m6", kind: "washer", label: tr("Karosseriescheibe M6"), norm: tr("DIN 9021 / ISO 7093, 6,4 × 18 × 1,6"), d: 6.4, length: 0, headD: 18, headH: 1.6, head: "washer", drive: "none", finish: "zinc", pitch: 0, use: tr("Holz verschrauben, große Auflage"), priceEach: 0.03, pack: 100, status: S },
  { id: "din9021-m8", kind: "washer", label: tr("Karosseriescheibe M8"), norm: tr("DIN 9021 / ISO 7093, 8,4 × 24 × 2"), d: 8.4, length: 0, headD: 24, headH: 2, head: "washer", drive: "none", finish: "zinc", pitch: 0, use: tr("Durchgangsverschraubung durch Blech/Holz"), priceEach: 0.05, pack: 100, status: S },
];

export function findFastener(id: string | undefined): FastenerSpec | undefined {
  return id ? FASTENERS.find((f) => f.id === id) : undefined;
}

/** Höhe des Teils, das unter der Oberfläche steckt (z = embed ist die Oberfläche). */
export function fastenerEmbed(f: FastenerSpec): number {
  switch (f.head) {
    case "countersunk":
      return f.length; // Senkkopf schließt bündig ab, Länge inkl. Kopf
    case "nut":
    case "washer":
      return 0; // liegt auf
    default:
      return f.length;
  }
}

/** Bauteilmaße (Hüllquader) des Befestigers im lokalen System. */
export function fastenerSize(f: FastenerSpec): { x: number; y: number; z: number } {
  const w = f.head === "hex" || f.head === "nut" ? f.headD / Math.cos(Math.PI / 6) : f.headD;
  const top = f.head === "countersunk" ? 0.05 : f.headH;
  return { x: round2(w), y: round2(w), z: round2(fastenerEmbed(f) + top) };
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Gewicht je Stück in Gramm aus Volumen × Dichte (GESCHÄTZT). */
export function fastenerGrams(f: FastenerSpec): number {
  const r = f.d / 2;
  const R = f.headD / 2;
  const rho = DENSITY[f.finish];
  let mm3 = 0;
  switch (f.head) {
    case "countersunk":
      mm3 = Math.PI * r * r * 0.8 * (f.length - f.headH) + (Math.PI * f.headH * (R * R + R * r + r * r)) / 3;
      break;
    case "washer":
      mm3 = Math.PI * (R * R - (f.d / 2) ** 2) * f.headH;
      break;
    case "nut": {
      const hexA = (Math.sqrt(3) / 2) * f.headD * f.headD;
      mm3 = (hexA - Math.PI * r * r * 0.85) * f.headH;
      break;
    }
    case "rivnut": {
      const rb = (f.bodyD ?? f.d * 1.5) / 2;
      mm3 = Math.PI * (rb * rb - r * r) * f.length + Math.PI * (R * R - r * r) * f.headH;
      break;
    }
    case "dome-rivet":
    case "flat-rivet":
      // Hülse + Kopf + Dornrest
      mm3 = Math.PI * (r * r - (r * 0.55) ** 2) * f.length + Math.PI * R * R * f.headH * 0.6 + Math.PI * (r * 0.5) ** 2 * f.length * 0.5 * (7.85 / rho);
      break;
    case "hex": {
      const hexA = (Math.sqrt(3) / 2) * f.headD * f.headD;
      mm3 = Math.PI * r * r * 0.85 * f.length + hexA * f.headH;
      break;
    }
    default:
      mm3 = Math.PI * r * r * 0.85 * f.length + Math.PI * R * R * f.headH * 0.6;
  }
  return Math.round(((mm3 / 1000) * rho) * 100) / 100;
}

/** Kurzbeschreibung für Bibliothek und Eigenschaften */
export function fastenerHint(f: FastenerSpec): string {
  const parts = [f.norm, FINISH_LABEL[f.finish]];
  if (f.drill) parts.push(tr("Bohrung Ø {0} mm", String(f.drill).replace(".", ",")));
  if (f.grip) parts.push(f.grip);
  parts.push(tr("ca. {0} €/Stk.", f.priceEach.toLocaleString(numberLocale(), { minimumFractionDigits: 2 })));
  return parts.join(" · ");
}

/** Empfohlene Kaufmenge: Bedarf + 10 % Reserve (mind. 2), auf volle Packungen gerundet. */
export function packsFor(f: FastenerSpec, count: number): { packs: number; pieces: number } {
  const need = Math.ceil(count * 1.1) + 2;
  const packs = Math.max(1, Math.ceil(need / f.pack));
  return { packs, pieces: packs * f.pack };
}
