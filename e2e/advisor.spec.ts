import { expect, test } from "@playwright/test";

// AI build advisor: a proposal in a model answer is previewed, measured, then accepted or discarded.
// No API key needed: the model answer is put into the stored chat history.
const PROPOSAL = {
  title: "Stauraumbank links",
  ops: [{ op: "addFurniture", type: "storageBench", name: "Stauraumbank links", x: -700, y: 1500, rz: 90 }],
};

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
  await page.goto("/");
  await page.evaluate((p) => {
    localStorage.clear();
    localStorage.setItem("vanforge.gemini.key", "test-key");
    localStorage.setItem(
      "vanforge.gemini.chat",
      JSON.stringify([
        { role: "user", text: "Nutze die noch ungenutzten Hohlräume sinnvoll." },
        { role: "model", text: "Links ist noch Platz für eine Stauraumbank.\n\n```vanforge\n" + JSON.stringify(p) + "\n```" },
      ]),
    );
  }, PROPOSAL);
  await page.reload();
  await expect(page.getByTestId("viewport").locator("canvas")).toBeVisible();
  page.on("dialog", (d) => d.accept());
});

test("ADV1: preview a proposal, compare, discard and accept; offline review", async ({ page }) => {
  test.setTimeout(180_000);
  await page.getByTestId("tb-chat").click();
  await expect(page.getByTestId("advisor-card")).toBeVisible();
  // the JSON block is not shown as text
  await expect(page.getByTestId("chat-list")).not.toContainText('"op"');

  await page.getByTestId("advisor-preview").click();
  await expect(page.getByTestId("advisor-preview-bar")).toBeVisible();
  await expect(page.getByTestId("advisor-delta-storage")).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: "docs/images/advisor-preview.png" });

  await page.getByTestId("advisor-discard").click();
  await expect(page.getByTestId("advisor-preview-bar")).toHaveCount(0);

  await page.getByTestId("advisor-preview").click();
  await page.getByTestId("advisor-accept").click();
  await expect(page.getByTestId("advisor-preview-bar")).toHaveCount(0);
  await expect(page.getByTestId("tb-undo")).toBeEnabled();

  await page.getByTestId("chat-review").click();
  await expect(page.getByTestId("chat-list")).toContainText("Planungsprüfung");
});
