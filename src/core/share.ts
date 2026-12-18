import { parseProjectFile, serializeProject } from "./serialization";
import type { Project } from "./model";

/**
 * Teilen per Link: Projekt → JSON → deflate (CompressionStream) → Base64url im URL-Fragment „#vf=…“.
 * Das Fragment wird nie an einen Server geschickt; der Build steckt vollständig im Link.
 */

export const SHARE_PARAM = "vf";

function toB64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const res = new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream as unknown as TransformStream<Uint8Array, Uint8Array>));
  return new Uint8Array(await res.arrayBuffer());
}

/** Kompakter Text ohne Einrückung; Planungs- und Projektdaten bleiben vollständig erhalten. */
export async function encodeShare(project: Project): Promise<string> {
  // Saved versions stay out of the link: they would multiply its length
  const { versions: _versions, ...shared } = project;
  const json = JSON.stringify(JSON.parse(serializeProject(shared)));
  const packed = await pipe(new TextEncoder().encode(json), new CompressionStream("deflate-raw"));
  return toB64Url(packed);
}

export async function decodeShare(code: string): Promise<Project> {
  const raw = await pipe(fromB64Url(code.trim()), new DecompressionStream("deflate-raw"));
  return parseProjectFile(new TextDecoder().decode(raw));
}

/**
 * Fragment nur aus Buchstaben, Ziffern und Bindestrich („#vf-…“): Manche Hosts (z. B. Claude-Artifacts) reichen
 * nur solche einfachen Fragmente an die Seite weiter. Base64url-Zeichen „-“ und „_“ werden dafür umschrieben.
 */
export function codeToFragment(code: string): string {
  return `${SHARE_PARAM}-` + code.replace(/-/g, "-m").replace(/_/g, "-u");
}

export function fragmentToCode(frag: string): string | null {
  const f = frag.replace(/^#/, "");
  if (!f.startsWith(`${SHARE_PARAM}-`)) return null;
  const body = f.slice(SHARE_PARAM.length + 1);
  if (!/^(?:[A-Za-z0-9]|-[mu])+$/.test(body)) return null;
  return body.replace(/-([mu])/g, (_, c: string) => (c === "m" ? "-" : "_"));
}

/** Liest den Code aus einem Link, Fragment oder reinem Code. */
export function extractShareCode(input: string): string | null {
  const s = input.trim();
  const hash = s.includes("#") ? s.slice(s.indexOf("#") + 1) : s;
  const fromFrag = fragmentToCode(hash);
  if (fromFrag) return fromFrag;
  return /^[A-Za-z0-9_-]{40,}$/.test(s) ? s : null;
}

export function shareUrl(base: string, code: string): string {
  return `${base.replace(/#.*$/, "")}#${codeToFragment(code)}`;
}
