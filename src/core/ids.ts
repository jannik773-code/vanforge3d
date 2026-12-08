let fallbackCounter = 0;
export function newId(prefix = "n"): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return `${prefix}_${c.randomUUID().slice(0, 8)}${c.randomUUID().slice(0, 4)}`;
  fallbackCounter += 1;
  return `${prefix}_${Date.now().toString(36)}${fallbackCounter}`;
}
