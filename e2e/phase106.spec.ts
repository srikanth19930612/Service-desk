// Phase 106: the properties in a request's side panel. Setup puts Category first and leaves
// Life cycle out; the request page follows, the panel's in-place editing still there; put back.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("the request layout picks and orders the side panel's properties", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const openRequest = async () => {
    await page.goto("/requests?q=E2E%20visible%20to%20group%20A");
    await page.getByRole("link", { name: "E2E visible to group A" }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "E2E visible to group A" })).toBeVisible();
  };
  try {
    await page.goto("/admin/request-layout");
    await page.getByLabel("Show Category in the panel").check();
    await page.getByLabel("Panel place of Category").fill("0");
    await page.getByLabel("Show Life cycle in the panel").uncheck();
    await page.getByRole("button", { name: "Save layout" }).click();
    await expect(page.getByText("Layout saved.")).toBeVisible();

    await openRequest();
    const panel = page.locator("aside details").filter({ has: page.locator("summary", { hasText: "Properties" }) }).first();
    const text = await panel.innerText();
    expect(text.indexOf("Category")).toBeGreaterThan(-1);
    expect(text.indexOf("Category")).toBeLessThan(text.indexOf("Request ID"));
    expect(text).not.toContain("Life cycle");
    // Status and Priority are still changed in place.
    await expect(panel.getByLabel("Status", { exact: true })).toBeVisible();
    await expect(panel.getByLabel("Priority", { exact: true })).toBeVisible();
  } finally {
    await page.goto("/admin/request-layout");
    const reset = page.getByRole("button", { name: "Back to the standard layout" });
    if (await reset.count()) {
      page.once("dialog", (d) => d.accept());
      await reset.click();
      await expect(reset).toHaveCount(0);
    }
  }
  await openRequest();
  await expect(page.locator("aside").getByText("Life cycle", { exact: true })).toBeVisible();
});
