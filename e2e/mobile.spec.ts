import { devices, expect, test, type Page } from "@playwright/test";

// Phone layout and touch gestures, emulated as an iPhone (touch, 390 × 664 CSS px viewport).
const iphone = devices["iPhone 13"]!;
test.use({ viewport: iphone.viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: iphone.userAgent });

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("vanforge.touchHint", "1");
  });
  await page.reload();
  await expect(page.getByTestId("viewport").locator("canvas")).toBeVisible();
});

const screenOf = (page: Page, name: string) =>
  page.evaluate((n) => {
    const w = window as unknown as {
      __vanforgeScreenOf: (id: string) => { x: number; y: number } | null;
      __vanforgeNodes: () => { id: string; name: string }[];
    };
    const node = w.__vanforgeNodes().find((x) => x.name === n);
    return node ? w.__vanforgeScreenOf(node.id) : null;
  }, name);

/** A finger gesture through the DevTools protocol, so the app sees real touch pointer events. */
async function touchDrag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, holdMs: number) {
  const cdp = await page.context().newCDPSession(page);
  const point = (x: number, y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(from.x, from.y) });
  if (holdMs > 0) await page.waitForTimeout(holdMs);
  // A swipe leaves the slop right away (software rendering is too slow for many small first steps)
  else await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(from.x + (to.x - from.x) / 4, from.y + (to.y - from.y) / 4) });
  const steps = 12;
  for (let i = 1; i <= steps; i++) {
    const x = from.x + ((to.x - from.x) * i) / steps;
    const y = from.y + ((to.y - from.y) * i) / steps;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(x, y) });
    await page.waitForTimeout(30);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

test("M1: phone layout with bottom navigation; library sheet adds a part and closes", async ({ page }) => {
  await expect(page.getByTestId("mobile-toolbar")).toBeVisible();
  await expect(page.getByTestId("mobile-nav")).toBeVisible();
  // the desktop side panels are not on screen
  await expect(page.getByTestId("properties")).toHaveCount(0);

  await page.getByTestId("nav-library").tap();
  await expect(page.getByTestId("sheet-library")).toBeVisible();
  await page.getByTestId("lib-head-objects").tap();
  await page.getByTestId("lib-solid").tap();
  await expect(page.getByTestId("sheet-library")).toHaveCount(0);
  await expect(page.getByTestId("touch-selbar")).toBeVisible();

  await page.getByTestId("touch-props").tap();
  await expect(page.getByTestId("sheet-properties")).toBeVisible();
  await expect(page.getByTestId("prop-name")).toHaveValue("Quader");

  await page.getByTestId("nav-menu").tap();
  await expect(page.getByTestId("mobile-menu")).toBeVisible();
  await page.screenshot({ path: "docs/images/mobile-menu.png" });
});

async function partPosition(page: Page) {
  await page.getByTestId("touch-props").tap();
  const pos = [await page.getByTestId("pos-x").inputValue(), await page.getByTestId("pos-y").inputValue()].map(Number);
  await page.locator(".sheet-close").tap();
  return pos;
}

test("M2: a swipe turns the view, a long press drags the part", async ({ page }) => {
  await page.getByTestId("nav-library").tap();
  await page.getByTestId("lib-head-objects").tap();
  await page.getByTestId("lib-solid").tap();
  await page.waitForTimeout(800);
  const before = await partPosition(page);
  const start = (await screenOf(page, "Quader"))!;
  expect(start).toBeTruthy();

  // A quick swipe that starts on the part turns the camera and leaves the part where it is
  await touchDrag(page, start, { x: start.x + 80, y: start.y }, 0);
  await page.waitForTimeout(600);
  const afterSwipe = (await screenOf(page, "Quader"))!;
  expect(Math.hypot(afterSwipe.x - start.x, afterSwipe.y - start.y)).toBeGreaterThan(5);
  expect(await partPosition(page)).toEqual(before);

  // Press and hold, then drag: the part moves on the floor and stays selected
  await touchDrag(page, afterSwipe, { x: afterSwipe.x, y: afterSwipe.y - 90 }, 600);
  await page.waitForTimeout(400);
  await expect(page.getByTestId("touch-selbar")).toBeVisible();
  const after = await partPosition(page);
  expect(Math.hypot(after[0]! - before[0]!, after[1]! - before[1]!)).toBeGreaterThan(50);
  await page.screenshot({ path: "docs/images/mobile-drag.png" });
});
