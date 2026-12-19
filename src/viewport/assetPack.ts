/**
 * Loads vehicle model "asset packs" of the browser build (scripts/vite-vehicle-packs.mjs): vehicles/<name>.js next to
 * VanForge3D.html, a script that stores the base64 GLB in a global table. Script tags load from file://, from the
 * claude.ai artifact sandbox (which blocks fetch()) and from any web server alike.
 */
const PACK_GLOBAL = "__vanforgeAssetPacks";

type PackTable = Record<string, string | undefined>;

/** True if the URL points at an asset pack instead of a binary file */
export function isAssetPackUrl(url: string): boolean {
  return /\.js(\?.*)?$/.test(url);
}

/** Key a pack registers under: its file name with the original extension (.glb) */
export function assetPackKey(url: string): string {
  const file = url.split(/[?#]/)[0]!.split("/").pop()!;
  return file.replace(/\.js$/, ".glb");
}

/** Decodes base64 into bytes without fetch() */
export function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/** Error for a pack that could not be loaded; the message names the missing file. */
export class AssetPackMissingError extends Error {
  constructor(readonly url: string) {
    super(`missing file ${url}`);
    this.name = "AssetPackMissingError";
  }
}

const pending = new Map<string, Promise<ArrayBuffer>>();

function takeFromTable(key: string): string | undefined {
  const table = (globalThis as unknown as Record<string, PackTable | undefined>)[PACK_GLOBAL];
  const data = table?.[key];
  // Free the base64 string once decoded; the pack is loaded again if it is needed again
  if (table) delete table[key];
  return data;
}

/** Loads one pack by injecting a script tag and returns the decoded file. */
export function loadAssetPack(url: string): Promise<ArrayBuffer> {
  const running = pending.get(url);
  if (running) return running;
  const key = assetPackKey(url);
  const promise = new Promise<ArrayBuffer>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = url;
    script.async = true;
    const done = () => {
      script.remove();
      pending.delete(url);
    };
    script.onload = () => {
      done();
      const data = takeFromTable(key);
      if (!data) return reject(new AssetPackMissingError(url));
      // Let the UI show "loading" before the synchronous decode
      setTimeout(() => {
        try {
          resolve(base64ToArrayBuffer(data));
        } catch (e) {
          reject(e instanceof Error ? e : new Error(String(e)));
        }
      }, 0);
    };
    script.onerror = () => {
      done();
      reject(new AssetPackMissingError(url));
    };
    document.head.appendChild(script);
  });
  pending.set(url, promise);
  return promise;
}
