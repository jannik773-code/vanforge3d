import type { Plugin } from "vite";

export const PACK_DIR: string;
export const PACK_GLOBAL: string;
export function packSource(name: string, bytes: Uint8Array): string;
export function vehiclePacks(): Plugin;
