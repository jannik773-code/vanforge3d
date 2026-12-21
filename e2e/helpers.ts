import type { Page } from "@playwright/test";

/** Loads one of the complete layouts the generator knows (they are not offered in the library), replacing the build. */
export async function loadLayout(page: Page, id: string) {
  await page.evaluate((x) => (window as unknown as { __vanforgeLoadLayout: (id: string) => Promise<void> }).__vanforgeLoadLayout(x), id);
}
