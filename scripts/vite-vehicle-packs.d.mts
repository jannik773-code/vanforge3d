import type { Plugin } from "vite";

export const PACK_DIR: string;
export const PACK_GLOBAL: string;
export function packSource(name: string, bytes: Uint8Array): string;
export function vehiclePacks(): Plugin;
export const EMBED_ATTR: string;
export function embedPacks(html: string, packs: Record<string, string>): string;
export function parsePackSource(source: string): { name: string; b64: string };
