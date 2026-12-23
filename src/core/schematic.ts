import type { PowerConsumer } from "./model";
import { CHEMISTRY, consumerCircuitId, solarWp, type ElectricsResult } from "./electrics";
import type { PowerResult } from "./power";
import type { CableResult } from "./wiring";
import { numberLocale, tr } from "./i18n";

/**
 * Circuit diagram of the installation. The drawing is derived from the calculated circuits, so it can never contradict
 * the cable list: sources sit above two busbars, the battery and the loads below. Symbols can be moved (positions in
 * `planning.power.layout`), the wires follow. Units are drawing units (1 = 1 px at 100 %).
 *
 * 230 V is drawn as a single line (phase, neutral and protective conductor together), as usual in overview diagrams.
 */

export type SymbolType =
  | "battery" | "starter" | "station" | "solar" | "mppt" | "booster" | "inlet" | "rcd" | "charger" | "converter" | "inverter" | "transfer"
  | "fusebox" | "load" | "acload" | "ground" | "plusbar" | "minusbar" | "acbar";

export interface SchematicSymbol {
  id: string;
  type: SymbolType;
  /** Centre */
  x: number;
  y: number;
  w: number;
  h: number;
  lines: string[];
  sub?: string;
  movable: boolean;
  /** Circuit the symbol belongs to (selection) */
  circuit?: string;
}

export type WireKind = "plus" | "minus" | "pv" | "ac";
export type InlineType = "fuse" | "switch" | "shunt";

export interface SchematicWire {
  kind: WireKind;
  points: [number, number][];
  circuit?: string;
  /** Junction dots */
  dots?: [number, number][];
}

/** A fuse, switch or shunt sitting on a vertical piece of wire */
export interface SchematicInline {
  type: InlineType;
  x: number;
  y: number;
  text: string;
  /** Side of the wire the text stands on */
  side: "left" | "right";
  circuit?: string;
}

export interface SchematicText {
  x: number;
  y: number;
  text: string;
  circuit?: string;
  anchor?: "start" | "middle" | "end";
}

export interface Schematic {
  width: number;
  height: number;
  symbols: SchematicSymbol[];
  wires: SchematicWire[];
  inlines: SchematicInline[];
  texts: SchematicText[];
}

export type Layout = Record<string, { x: number; y: number }>;

const n1 = (v: number) => v.toLocaleString(numberLocale(), { maximumFractionDigits: 1 });
const PLUS_Y = 300;
const MINUS_Y = 330;
/** Symbols above the busbars stay above, the others below, so the vertical wires always make sense */
const UPPER_MAX = PLUS_Y - 100;
const LOWER_MIN = MINUS_Y + 120;
const COL = 108;

/** Drops the remark in brackets and breaks a name into at most `max` lines of about `chars` characters. */
export function wrapLabel(label: string, chars = 15, max = 3): string[] {
  const words = label.replace(/\s*\([^)]*\)/g, "").replace(/(\d) (?=(?:V|W|A|l)\b)/g, "$1\u00a0").trim().split(/(?<=[-/])| +/).filter(Boolean);
  const lines: string[] = [];
  for (const w of words) {
    const last = lines[lines.length - 1];
    const glue = last && /[-/]$/.test(last) ? "" : " ";
    if (last !== undefined && last.length + glue.length + w.length <= chars) lines[lines.length - 1] = last + glue + w;
    else lines.push(w);
  }
  const cut = lines.length > max;
  return lines.slice(0, max).map((l, i) => (l.length > chars + 2 || (cut && i === max - 1) ? `${l.slice(0, chars)}…` : l));
}

export const cableText = (c: CableResult) => `${c.parallel > 1 ? `${c.parallel} × ` : ""}${c.areaMm2.toLocaleString(numberLocale(), { maximumFractionDigits: 2 })} mm²`;
export const fuseText = (c: CableResult) => (c.fuseA ? `${c.parallel > 1 ? `${c.parallel} × ` : ""}${n1(c.fuseA)} A` : "–");

class Sheet {
  symbols: SchematicSymbol[] = [];
  wires: SchematicWire[] = [];
  inlines: SchematicInline[] = [];
  texts: SchematicText[] = [];

  constructor(private readonly layout: Layout) {}

  add(s: Omit<SchematicSymbol, "movable"> & { movable?: boolean }, zone?: "upper" | "lower"): SchematicSymbol {
    const o = s.movable === false ? undefined : this.layout[s.id];
    const sym: SchematicSymbol = { ...s, movable: s.movable ?? true };
    if (o) {
      sym.x = Math.max(s.w / 2 + 10, o.x);
      sym.y = zone === "upper" ? Math.min(UPPER_MAX, Math.max(s.h / 2 + 10, o.y)) : zone === "lower" ? Math.max(LOWER_MIN, o.y) : Math.max(s.h / 2 + 10, o.y);
    }
    this.symbols.push(sym);
    return sym;
  }

  wire(kind: WireKind, points: [number, number][], circuit?: string, dots?: [number, number][]) {
    this.wires.push({ kind, points, circuit, dots });
  }

  /** Down, across, down; straight when both ends are aligned */
  link(kind: WireKind, a: [number, number], b: [number, number], circuit?: string, shift = 0) {
    if (Math.abs(a[0] - b[0]) < 0.5) return this.wire(kind, [a, b], circuit);
    const my = (a[1] + b[1]) / 2 + shift;
    this.wire(kind, [a, [a[0], my], [b[0], my], b], circuit);
  }

  inline(type: InlineType, x: number, y: number, text: string, circuit?: string, side: "left" | "right" = "right") {
    this.inlines.push({ type, x, y, text, side, circuit });
  }

  text(x: number, y: number, text: string, circuit?: string, anchor: SchematicText["anchor"] = "start") {
    this.texts.push({ x, y, text, circuit, anchor });
  }

  finish(): Schematic {
    let w = 0;
    let h = 0;
    for (const s of this.symbols) {
      w = Math.max(w, s.x + s.w / 2 + (s.type === "acbar" ? 110 : 0));
      h = Math.max(h, s.y + s.h / 2);
    }
    for (const x of this.wires) for (const [px, py] of x.points) {
      w = Math.max(w, px);
      h = Math.max(h, py);
    }
    return { width: Math.ceil(w + 40), height: Math.ceil(h + 30), symbols: this.symbols, wires: this.wires, inlines: this.inlines, texts: this.texts };
  }
}

/** 12 V fuse box with one fused outlet per consumer and the common return below. Returns the box and the return bar. */
function dcLoads(sh: Sheet, dc: PowerConsumer[], circuit: (c: PowerConsumer) => CableResult | undefined, x0: number, y: number) {
  const w = Math.max(150, dc.length * COL);
  const box = sh.add({ id: "fusebox", type: "fusebox", x: x0 + w / 2, y, w, h: 76, lines: [tr("12-V-Sicherungsverteiler")], circuit: "dist" });
  const left = box.x - box.w / 2;
  const loads = dc.map((c, i) => {
    const cx = left + (box.w / dc.length) * (i + 0.5);
    const cr = circuit(c);
    const load = sh.add({ id: `load:${c.id}`, type: "load", x: cx, y: box.y + 158, w: 98, h: 66, lines: wrapLabel(tr(c.label)), sub: `${n1(c.watts)} W`, circuit: cr?.id }, "lower");
    if (cr) sh.inline("fuse", cx, box.y + 12, fuseText(cr), cr.id);
    // Moved loads must not slide above their outlet
    load.y = Math.max(load.y, box.y + 110);
    sh.link("plus", [cx, box.y + 26], [load.x, load.y - load.h / 2], cr?.id);
    if (cr) sh.text(cx + 6, box.y + 58, cableText(cr), cr.id);
    return load;
  });
  const returnY = Math.max(...loads.map((l) => l.y + l.h / 2)) + 30;
  for (const l of loads) sh.wire("minus", [[l.x, l.y + l.h / 2], [l.x, returnY]], l.circuit, [[l.x, returnY]]);
  return { box, loads, returnY };
}

/** 230 V distribution: one bar with the appliances (sockets) hanging below. */
function acLoads(sh: Sheet, ac: PowerConsumer[], x: number, y: number): [number, number] {
  const n = Math.max(1, ac.length);
  const bar = sh.add({ id: "acbar", type: "acbar", x: x + ((n - 1) * COL) / 2, y, w: n * COL, h: 8, lines: [tr("230-V-Steckdosen")], movable: false });
  ac.forEach((c, i) => {
    const cx = bar.x - bar.w / 2 + COL * (i + 0.5);
    const l = sh.add({ id: `load:${c.id}`, type: "acload", x: cx, y: y + 78, w: 98, h: 66, lines: wrapLabel(tr(c.label)), sub: `${n1(c.watts)} W` });
    l.y = Math.max(l.y, y + 60);
    sh.link("ac", [cx, y], [l.x, l.y - l.h / 2]);
  });
  return [x, y];
}

function fixedSchematic(r: ElectricsResult, consumers: PowerConsumer[], layout: Layout): Schematic {
  const sh = new Sheet(layout);
  const s = r.system;
  const cir = (id: string) => r.circuits.find((c) => c.id === id);
  const dc = consumers.filter((c) => c.enabled && c.voltage === 12);
  const ac = consumers.filter((c) => c.enabled && c.voltage === 230);
  const attach: number[] = [];

  /** Wires from a device to both busbars, with the fuse next to the bar */
  const toBars = (sym: SchematicSymbol, id: string, dx = 26) => {
    const c = cir(id);
    const upper = sym.y < PLUS_Y;
    const edge = sym.y + (upper ? sym.h / 2 : -sym.h / 2);
    const fuseY = upper ? PLUS_Y - 34 : MINUS_Y + 40;
    sh.wire("plus", [[sym.x - dx, edge], [sym.x - dx, PLUS_Y]], id, [[sym.x - dx, PLUS_Y]]);
    sh.wire("minus", [[sym.x + dx, edge], [sym.x + dx, MINUS_Y]], id, [[sym.x + dx, MINUS_Y]]);
    if (c?.fuseA) sh.inline("fuse", sym.x - dx, fuseY, fuseText(c), id, "left");
    if (c) sh.text(sym.x - dx - 6, upper ? edge + 14 : edge - 8, cableText(c), id, "end");
    attach.push(sym.x - dx, sym.x + dx);
  };

  /* ---------- sources ---------- */
  let col = 130;
  if (s.solar && solarWp(s) > 0) {
    const pv = cir("pv");
    const mods = s.solar.series * s.solar.parallel;
    const arr = sh.add({ id: "solar", type: "solar", x: col, y: 50, w: 140, h: 64, lines: [`${mods} × ${n1(s.solar.moduleWp)} Wp`], sub: s.solar.series > 1 ? tr("{0} in Reihe, {1} parallel", s.solar.series, s.solar.parallel) : s.solar.parallel > 1 ? tr("parallel") : tr("Solarmodul"), circuit: "pv" }, "upper");
    const mppt = sh.add({ id: "mppt", type: "mppt", x: col, y: 184, w: 124, h: 52, lines: [tr("MPPT-Laderegler")], sub: `${n1(s.solar.mpptMaxV)} V / ${n1(s.solar.mpptMaxA)} A`, circuit: "mppt" }, "upper");
    sh.link("pv", [arr.x - 26, arr.y + arr.h / 2], [mppt.x - 26, mppt.y - mppt.h / 2], "pv", 7);
    sh.link("pv", [arr.x + 26, arr.y + arr.h / 2], [mppt.x + 26, mppt.y - mppt.h / 2], "pv", -7);
    if (Math.abs(arr.x - mppt.x) < 0.5) sh.inline("switch", arr.x - 26, (arr.y + arr.h / 2 + mppt.y - mppt.h / 2) / 2, tr("Trenner"), "pv", "left");
    if (pv) sh.text(mppt.x + 32, mppt.y - mppt.h / 2 - 10, cableText(pv), "pv");
    toBars(mppt, "mppt");
    col += 220;
  }
  const shoreX = Math.max(col, 350);
  let shoreLine: { x: number; y: number } | null = null;
  if (s.shore) {
    const inlet = sh.add({ id: "inlet", type: "inlet", x: shoreX, y: 34, w: 140, h: 40, lines: [tr("Landstrom 230 V")], sub: "CEE · 3G2,5 mm²" }, "upper");
    const rcd = sh.add({ id: "rcdShore", type: "rcd", x: shoreX, y: 104, w: 100, h: 40, lines: [tr("FI/LS")], sub: tr("30 mA, 2-polig") }, "upper");
    sh.link("ac", [inlet.x, inlet.y + inlet.h / 2], [rcd.x, rcd.y - rcd.h / 2]);
    shoreLine = { x: rcd.x + rcd.w / 2, y: rcd.y };
    if (!s.inverter?.combi && s.shore.chargerA > 0) {
      const ch = sh.add({ id: "charger", type: "charger", x: shoreX, y: 184, w: 124, h: 52, lines: [tr("Ladegerät")], sub: `${s.systemVoltage} V / ${n1(s.shore.chargerA)} A`, circuit: "charger" }, "upper");
      sh.link("ac", [rcd.x, rcd.y + rcd.h / 2], [ch.x, ch.y - ch.h / 2]);
      toBars(ch, "charger");
    }
    col = shoreX + 230;
  }
  if (s.booster && s.booster.amps > 0) {
    const c = cir("start");
    const st = sh.add({ id: "starter", type: "starter", x: col, y: 50, w: 140, h: 56, lines: [tr("Starterbatterie")], sub: tr("12 V, Lichtmaschine"), circuit: "start" }, "upper");
    const bo = sh.add({ id: "booster", type: "booster", x: col, y: 184, w: 124, h: 52, lines: [tr("Ladebooster")], sub: `12 → ${s.systemVoltage} V / ${n1(s.booster.amps)} A`, circuit: "booster" }, "upper");
    sh.link("plus", [st.x - 26, st.y + st.h / 2], [bo.x - 26, bo.y - bo.h / 2], "start", 7);
    sh.link("minus", [st.x + 26, st.y + st.h / 2], [bo.x + 26, bo.y - bo.h / 2], "start", -7);
    if (c) {
      sh.inline("fuse", st.x - 26, st.y + st.h / 2 + 22, fuseText(c), "start", "left");
      sh.text(bo.x - 32, bo.y - bo.h / 2 - 8, cableText(c), "start", "end");
    }
    toBars(bo, "booster");
    col += 220;
  }

  /* ---------- battery ---------- */
  const chem = CHEMISTRY[s.battery.chemistry];
  const bat = sh.add({ id: "battery", type: "battery", x: 180, y: 575, w: 150, h: 84, lines: [`${s.battery.count} × ${n1(s.battery.ah)} Ah, ${s.systemVoltage} V`], sub: chem.label, circuit: "battery" }, "lower");
  bat.y = Math.max(bat.y, MINUS_Y + 200);
  const bc = cir("battery")!;
  const top = bat.y - bat.h / 2;
  sh.wire("plus", [[bat.x - 36, top], [bat.x - 36, PLUS_Y]], "battery", [[bat.x - 36, PLUS_Y]]);
  sh.wire("minus", [[bat.x + 36, top], [bat.x + 36, MINUS_Y]], "battery", [[bat.x + 36, MINUS_Y]]);
  sh.inline("fuse", bat.x - 36, top - 26, fuseText(bc), "battery", "left");
  sh.inline("switch", bat.x - 36, MINUS_Y + 50, tr("Hauptschalter"), "battery", "left");
  sh.inline("shunt", bat.x + 36, MINUS_Y + 50, tr("Shunt"), "battery");
  sh.text(bat.x - 30, top - 58, cableText(bc), "battery");
  attach.push(bat.x - 36, bat.x + 36);

  /* ---------- 230 V ---------- */
  let acY = 640;
  const invX = 350;
  let feed: [number, number] | null = null;
  if (s.inverter) {
    const inv = sh.add({ id: "inverter", type: "inverter", x: invX, y: 480, w: 132, h: 60, lines: s.inverter.combi ? [tr("Wechselrichter/"), tr("Ladegerät")] : [tr("Wechselrichter")], sub: `${n1(s.inverter.watts)} W`, circuit: "inverter" }, "lower");
    toBars(inv, "inverter");
    const rcd = sh.add({ id: "rcdInverter", type: "rcd", x: invX, y: 575, w: 100, h: 40, lines: [tr("FI/LS")], sub: tr("30 mA, 2-polig") }, "lower");
    rcd.y = Math.max(rcd.y, inv.y + 75);
    sh.link("ac", [inv.x, inv.y + inv.h / 2], [rcd.x, rcd.y - rcd.h / 2]);
    let out: [number, number] = [rcd.x, rcd.y + rcd.h / 2];
    if (shoreLine) {
      const lane = Math.max(inv.x + inv.w / 2, shoreLine.x) + 26;
      if (s.inverter.combi) sh.wire("ac", [[shoreLine.x, shoreLine.y], [lane, shoreLine.y], [lane, inv.y], [inv.x + inv.w / 2, inv.y]]);
      else {
        const t = sh.add({ id: "transfer", type: "transfer", x: invX, y: 655, w: 132, h: 44, lines: [tr("Netzvorrang-"), tr("schaltung")] }, "lower");
        t.y = Math.max(t.y, rcd.y + 66);
        sh.link("ac", out, [t.x, t.y - t.h / 2]);
        sh.wire("ac", [[shoreLine.x, shoreLine.y], [lane, shoreLine.y], [lane, t.y], [t.x + t.w / 2, t.y]]);
        out = [t.x, t.y + t.h / 2];
      }
    }
    feed = out;
    acY = out[1] + 50;
  } else if (shoreLine && ac.length) {
    const lane = shoreLine.x + 26;
    feed = [lane, shoreLine.y];
  }

  /* ---------- 12 V ---------- */
  let right = Math.max(col - 100, 480);
  if (dc.length) {
    const x0 = 510;
    const conv = s.systemVoltage === 24;
    const dist = cir("dist");
    const loadsY = conv ? 610 : 480;
    const { box, returnY } = dcLoads(sh, dc, (c) => cir(consumerCircuitId(c.id)), x0, loadsY);
    if (conv) {
      const cv = sh.add({ id: "converter", type: "converter", x: box.x, y: 455, w: 124, h: 52, lines: [tr("Wandler")], sub: "24 → 12 V", circuit: "converter" }, "lower");
      cv.y = Math.min(cv.y, box.y - box.h / 2 - 60);
      toBars(cv, "converter");
      sh.link("plus", [cv.x - 26, cv.y + cv.h / 2], [box.x - 26, box.y - box.h / 2], "dist");
      if (dist) {
        sh.inline("fuse", cv.x - 26, cv.y + cv.h / 2 + 22, fuseText(dist), "dist", "left");
        sh.text(cv.x - 20, cv.y + cv.h / 2 + 54, cableText(dist), "dist");
      }
    } else {
      const px = box.x;
      sh.wire("plus", [[px, box.y - box.h / 2], [px, PLUS_Y]], "dist", [[px, PLUS_Y]]);
      if (dist) {
        sh.inline("fuse", px, MINUS_Y + 40, fuseText(dist), "dist", "left");
        sh.text(px - 6, box.y - box.h / 2 - 10, cableText(dist), "dist", "end");
      }
      attach.push(px);
    }
    // Common return on the right-hand side, up to the minus busbar
    const loadsX = sh.symbols.filter((q) => q.type === "load").map((q) => q.x);
    const rx = Math.max(box.x + box.w / 2, ...loadsX.map((q) => q + 49)) + 24;
    sh.wire("minus", [[Math.min(...loadsX), returnY], [rx, returnY], [rx, MINUS_Y]], "dist", [[rx, MINUS_Y]]);
    attach.push(rx);
    right = Math.max(right, rx);
    // The 230 V bar must stay clear of the 12 V loads above it
    if (ac.length) acY = Math.max(acY, returnY + 34);
  }
  if (feed && (ac.length || s.inverter)) {
    const [bx, by] = acLoads(sh, ac, feed[0], acY);
    sh.wire("ac", [feed, [bx, by]], undefined, [[bx, by]]);
  }

  /* ---------- busbars ---------- */
  // The bars run on past the last wire, which leaves room for their names
  const x1 = Math.min(14, ...attach.map((x) => x - 20));
  const x2 = Math.max(right, ...attach) + 140;
  const bar = (id: string, type: "plusbar" | "minusbar", y: number, line: string) => sh.add({ id, type, x: (x1 + x2) / 2, y, w: x2 - x1, h: 8, lines: [line], movable: false });
  bar("plusbar", "plusbar", PLUS_Y, tr("Plus-Sammelschiene"));
  bar("minusbar", "minusbar", MINUS_Y, tr("Minus-Sammelschiene"));
  sh.wire("minus", [[x1 + 14, MINUS_Y], [x1 + 14, MINUS_Y + 40]], undefined, [[x1 + 14, MINUS_Y]]);
  sh.add({ id: "ground", type: "ground", x: x1 + 14, y: MINUS_Y + 50, w: 28, h: 20, lines: [], movable: false });
  return sh.finish();
}

function stationSchematic(p: PowerResult, layout: Layout): Schematic {
  const sh = new Sheet(layout);
  const cir = (id: string) => p.cables.find((c) => c.id === id);
  const on = p.settings.consumers.filter((c) => c.enabled);
  const dc = on.filter((c) => c.voltage === 12);
  const ac = on.filter((c) => c.voltage === 230);
  const st = sh.add({ id: "station", type: "station", x: 160, y: 270, w: 190, h: 100, lines: [tr("Powerstation")], sub: `${n1(p.settings.batteryWh)} Wh / ${n1(p.settings.inverterW)} W`, circuit: "haupt" });
  const solar = cir("solar");
  if (solar) {
    const arr = sh.add({ id: "solar", type: "solar", x: 160, y: 60, w: 140, h: 64, lines: [`${n1(p.settings.solarW)} Wp`], sub: tr("Solarmodul"), circuit: "solar" });
    st.y = Math.max(st.y, arr.y + 150);
    sh.link("pv", [arr.x - 26, arr.y + arr.h / 2], [st.x - 26, st.y - st.h / 2], "solar", 7);
    sh.link("pv", [arr.x + 26, arr.y + arr.h / 2], [st.x + 26, st.y - st.h / 2], "solar", -7);
    sh.text(st.x + 32, st.y - st.h / 2 - 10, cableText(solar), "solar");
  }
  const bottom = st.y + st.h / 2;
  let acY = bottom + 80;
  if (dc.length) {
    const main = cir("haupt");
    const { box, returnY, loads } = dcLoads(sh, dc, (c) => cir(c.id), 360, bottom + 100);
    const y = st.y - 16;
    sh.wire("plus", [[st.x + st.w / 2, y], [box.x, y], [box.x, box.y - box.h / 2]], "haupt");
    if (main) {
      sh.inline("fuse", box.x, y + 40, fuseText(main), "haupt");
      sh.text(box.x + 6, box.y - box.h / 2 - 10, cableText(main), "haupt");
    }
    const lane = Math.max(st.x + st.w / 2 + 24, 0);
    sh.wire("minus", [[Math.max(...loads.map((l) => l.x)), returnY], [lane, returnY], [lane, st.y + 20], [st.x + st.w / 2, st.y + 20]], "haupt");
    if (ac.length) acY = returnY + 34;
  }
  if (ac.length) {
    const [bx, by] = acLoads(sh, ac, st.x - 40, acY);
    sh.wire("ac", [[bx, bottom], [bx, by]], undefined, [[bx, by]]);
  }
  return sh.finish();
}

export function buildSchematic(p: PowerResult, layout: Layout = p.settings.layout): Schematic {
  return p.electrics ? fixedSchematic(p.electrics, p.settings.consumers, layout) : stationSchematic(p, layout);
}

/* ---------- SVG ---------- */

export const WIRE_COLOR: Record<WireKind, string> = { plus: "#c62828", minus: "#22262d", pv: "#c77700", ac: "#1565c0" };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const INK = "#1d232c";
const FILL: Partial<Record<SymbolType, string>> = { battery: "#e9f5ec", starter: "#eef1f4", station: "#e9f5ec", solar: "#fff6df", inverter: "#e8f0fd", rcd: "#e8f0fd", transfer: "#e8f0fd", inlet: "#e8f0fd", acload: "#f3f7fe", charger: "#eef1f4", mppt: "#eef1f4", booster: "#eef1f4", converter: "#eef1f4", fusebox: "#fdf1f0", load: "#ffffff" };

function text(x: number, y: number, t: string, o: { size?: number; bold?: boolean; color?: string; anchor?: string } = {}): string {
  return `<text x="${x}" y="${y}" font-size="${o.size ?? 11}" text-anchor="${o.anchor ?? "middle"}"${o.bold ? ' font-weight="600"' : ""} fill="${o.color ?? INK}">${esc(t)}</text>`;
}

function symbolSvg(s: SchematicSymbol): string {
  const l = s.x - s.w / 2;
  const t = s.y - s.h / 2;
  if (s.type === "acbar") return `<rect x="${l}" y="${t}" width="${s.w}" height="${s.h}" rx="2" fill="${WIRE_COLOR.ac}"/>${text(l + s.w + 8, s.y + 4, s.lines[0] ?? "", { size: 10.5, bold: true, color: WIRE_COLOR.ac, anchor: "start" })}`;
  if (s.type === "plusbar" || s.type === "minusbar") {
    const color = s.type === "plusbar" ? WIRE_COLOR.plus : WIRE_COLOR.minus;
    // The label stands outside the wires: above the plus bar and below the minus bar at the right-hand end
    const y = s.type === "minusbar" ? s.y + 18 : s.y - 9;
    return `<rect x="${l}" y="${t}" width="${s.w}" height="${s.h}" rx="2" fill="${color}"/>${text(l + s.w, y, s.lines[0] ?? "", { size: 10.5, bold: true, color, anchor: "end" })}`;
  }
  if (s.type === "ground") {
    const bars = [14, 9, 4].map((w, i) => `<line x1="${s.x - w}" x2="${s.x + w}" y1="${s.y - 10 + i * 5}" y2="${s.y - 10 + i * 5}" stroke="${INK}" stroke-width="2"/>`).join("");
    return bars + text(s.x, s.y + 18, tr("Karosserie"), { size: 9.5 });
  }
  const box = `<rect x="${l}" y="${t}" width="${s.w}" height="${s.h}" rx="${s.type === "load" || s.type === "acload" ? 10 : 5}" fill="${FILL[s.type] ?? "#fff"}" stroke="${INK}" stroke-width="1.4"/>`;
  if (s.type === "fusebox") return box + text(l + 8, t + 15, s.lines[0] ?? "", { size: 10.5, bold: true, anchor: "start" });
  let extra = "";
  let shift = 0;
  if (s.type === "battery" || s.type === "starter") {
    // Battery symbol: long line = plus, short line = minus
    const y = t + (s.type === "battery" ? 20 : 12);
    const cell = (x: number) => `<line x1="${x}" x2="${x}" y1="${y - 9}" y2="${y + 9}" stroke="${INK}" stroke-width="1.6"/><line x1="${x + 6}" x2="${x + 6}" y1="${y - 5}" y2="${y + 5}" stroke="${INK}" stroke-width="3.2"/>`;
    extra = `<line x1="${s.x - 36}" x2="${s.x - 12}" y1="${y}" y2="${y}" stroke="${INK}" stroke-width="1.4"/><line x1="${s.x + 12}" x2="${s.x + 36}" y1="${y}" y2="${y}" stroke="${INK}" stroke-width="1.4"/>${cell(s.x - 12)}${cell(s.x + 4)}${text(s.x - 44, y + 4, "+", { bold: true, size: 13 })}${text(s.x + 44, y + 4, "−", { bold: true, size: 13 })}`;
    shift = s.type === "battery" ? 14 : 10;
  } else if (s.type === "solar") {
    const y = t + 8;
    extra = `<rect x="${s.x - 24}" y="${y}" width="48" height="16" fill="#27486f" stroke="${INK}"/>${[-12, 0, 12].map((d) => `<line x1="${s.x + d}" x2="${s.x + d}" y1="${y}" y2="${y + 16}" stroke="#cfe0f5"/>`).join("")}<line x1="${s.x - 24}" x2="${s.x + 24}" y1="${y + 8}" y2="${y + 8}" stroke="#cfe0f5"/>`;
    shift = 11;
  }
  const lh = 12.5;
  const n = s.lines.length + (s.sub ? 1 : 0);
  let y = s.y + shift - ((n - 1) * lh) / 2 + 4;
  let body = "";
  for (const line of s.lines) {
    body += text(s.x, y, line, { bold: true });
    y += lh;
  }
  if (s.sub) body += text(s.x, y, s.sub, { size: 10, color: "#56606e" });
  return box + extra + body;
}

function inlineSvg(i: SchematicInline): string {
  const tx = i.side === "right" ? i.x + 10 : i.x - 10;
  const label = text(tx, i.y + 4, i.text, { size: 10.5, bold: i.type === "fuse", anchor: i.side === "right" ? "start" : "end" });
  if (i.type === "fuse") return `<rect x="${i.x - 5}" y="${i.y - 11}" width="10" height="22" fill="#fff" stroke="${WIRE_COLOR.plus}" stroke-width="1.6"/><line x1="${i.x}" x2="${i.x}" y1="${i.y - 11}" y2="${i.y + 11}" stroke="${WIRE_COLOR.plus}" stroke-width="1.6"/>${label}`;
  if (i.type === "shunt") return `<rect x="${i.x - 7}" y="${i.y - 9}" width="14" height="18" fill="#fff" stroke="${INK}" stroke-width="1.6"/>${label}`;
  return `<rect x="${i.x - 4}" y="${i.y - 11}" width="8" height="22" fill="#fff"/><circle cx="${i.x}" cy="${i.y - 11}" r="2.2" fill="${INK}"/><circle cx="${i.x}" cy="${i.y + 11}" r="2.2" fill="${INK}"/><line x1="${i.x}" y1="${i.y + 11}" x2="${i.x + 9}" y2="${i.y - 9}" stroke="${INK}" stroke-width="1.8"/>${label}`;
}

/** Inner SVG markup. `data-sym` and `data-circuit` let the UI attach selection and dragging. */
export function schematicMarkup(sc: Schematic, o: { selected?: string | null; problems?: ReadonlySet<string> } = {}): string {
  const attrs = (c?: string) => (c ? ` data-circuit="${esc(c)}"` : "");
  const out: string[] = [];
  const line = (w: SchematicWire) => w.points.map((p) => p.join(",")).join(" ");
  for (const w of sc.wires) if (w.circuit && (w.circuit === o.selected || o.problems?.has(w.circuit))) out.push(`<polyline points="${line(w)}" fill="none" stroke="${w.circuit === o.selected ? "#7fb0ff" : "#ffc4a8"}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>`);
  for (const w of sc.wires) {
    out.push(`<g${attrs(w.circuit)}>${w.circuit ? `<polyline points="${line(w)}" fill="none" stroke="transparent" stroke-width="12"/>` : ""}<polyline points="${line(w)}" fill="none" stroke="${WIRE_COLOR[w.kind]}" stroke-width="${w.kind === "ac" ? 2.4 : 1.8}"${w.kind === "ac" ? ' stroke-dasharray="9 3"' : ""} stroke-linejoin="round"/></g>`);
  }
  for (const s of sc.symbols) {
    const sel = s.circuit && s.circuit === o.selected ? `<rect x="${s.x - s.w / 2 - 4}" y="${s.y - s.h / 2 - 4}" width="${s.w + 8}" height="${s.h + 8}" rx="9" fill="none" stroke="#7fb0ff" stroke-width="3"/>` : "";
    out.push(`<g data-sym="${esc(s.id)}"${s.movable ? ' data-movable="1"' : ""}${attrs(s.circuit)}>${symbolSvg(s)}${sel}</g>`);
  }
  // Dots last: on a busbar they tell a joined wire from one that only crosses
  for (const w of sc.wires) for (const [x, y] of w.dots ?? []) out.push(`<circle cx="${x}" cy="${y}" r="4.6" fill="${WIRE_COLOR[w.kind]}" stroke="#fff" stroke-width="1.4"/>`);
  for (const i of sc.inlines) out.push(`<g${attrs(i.circuit)}>${inlineSvg(i)}</g>`);
  for (const t of sc.texts) out.push(`<g${attrs(t.circuit)}>${text(t.x, t.y, t.text, { size: 10, color: "#56606e", anchor: t.anchor })}</g>`);
  return out.join("");
}

/** Complete, self-contained SVG file with title and legend. */
export function schematicSvg(sc: Schematic, title: string): string {
  const legend: [string, string][] = [
    [WIRE_COLOR.plus, tr("Plus")],
    [WIRE_COLOR.minus, tr("Minus")],
    [WIRE_COLOR.pv, tr("Solar")],
    [WIRE_COLOR.ac, tr("230 V (L, N, PE)")],
  ];
  const w = Math.max(sc.width, 620);
  const h = sc.height + 70;
  const items = legend.map(([c, t], i) => `<line x1="${20 + i * 90}" x2="${44 + i * 90}" y1="${h - 14}" y2="${h - 14}" stroke="${c}" stroke-width="3"/>${text(50 + i * 90, h - 10, t, { anchor: "start", size: 10.5 })}`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Helvetica, Arial, sans-serif"><rect width="${w}" height="${h}" fill="#fff"/>${text(20, 24, title, { size: 15, bold: true, anchor: "start" })}<g transform="translate(0 36)">${schematicMarkup(sc)}</g>${items}</svg>`;
}
