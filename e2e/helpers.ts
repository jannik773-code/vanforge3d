import type { Page } from "@playwright/test";

/** Loads one of the complete layouts the generator knows (they are not offered in the library), replacing the build. */
export async function loadLayout(page: Page, id: string) {
  await page.evaluate((x) => (window as unknown as { __vanforgeLoadLayout: (id: string) => Promise<void> }).__vanforgeLoadLayout(x), id);
}

/** Opens a dropdown (or collapsible category) of the parts library unless it is open already. */
export async function openLibrary(page: Page, id: string) {
  const head = page.getByTestId(`lib-head-${id}`);
  if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
}

/** Inserts a part from a library dropdown: `path` lists the heads to open, then the item. */
export async function pickPart(page: Page, item: string, ...path: string[]) {
  for (const id of path) await openLibrary(page, id);
  await page.getByTestId(`lib-${item}`).click();
}
