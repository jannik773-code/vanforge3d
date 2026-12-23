import type { Plugin } from "vite";

export interface PackageLicense {
  name: string;
  version: string;
  license: string;
  texts: string[];
  author?: string;
}

export const VIRTUAL_ID: string;
export function collectNpm(root?: string): PackageLicense[];
export function collectCargo(manifestPath?: string): PackageLicense[];
export function formatNotices(title: string, packages: PackageLicense[]): string;
export function thirdPartyNotices(options?: { rust?: boolean }): Plugin;
