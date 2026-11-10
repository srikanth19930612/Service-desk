// Phase 97: the request details page layout. Setup moves Worklogs under More and puts the
// previous requests first in the side panel; a technician arranges their own; both restored.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function openRequest(page: Page) {
  await page.goto("/requests?q=E2E%20visible%20to%20group%20A");
  await page.getByRole("link", { name: "E2E visible to group A" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E visible to group A" })).toBeVisible();
  return page.url().split("?")[0];
}

test("the request page follows the organisation's layout and a technician's own", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const tabsNav = page.getByRole("navigation", { name: "Sections" });
  try {
    await page.goto("/admin/request-layout");
    await page.getByLabel("Worklogs under More").check();
    await page.getByLabel("Order of Previous requests from the requester").fill("1");
    await page.getByLabel("Order of Properties").fill("2");
    await page.getByLabel("Order of Associations").fill("3");
    await page.getByRole("button", { name: "Save layout" }).click();
    await expect(page.getByText("Layout saved.")).toBeVisible();

    const url = await openRequest(page);
    await expect(tabsNav.getByRole("link", { name: "Worklogs" })).toHaveCount(0);
    await tabsNav.getByLabel("More tabs").click();
    await tabsNav.getByRole("link", { name: "Worklogs" }).click();
    await expect(page).toHaveURL(/tab=worklogs/);
    // The More menu names the tab chosen from it.
    await expect(tabsNav.getByLabel("More tabs")).toHaveText("Worklogs");
    await page.goto(`${url}?tab=worklogs`);
    await expect(tabsNav.getByLabel("More tabs")).toHaveText("Worklogs");
    // The previous requests come before the properties.
    const aside = page.locator("aside");
    const previousTop = (await aside.getByRole("heading", { name: /^Previous requests from/ }).boundingBox())!.y;
    const idTop = (await aside.getByText("Request ID", { exact: true }).boundingBox())!.y;
    expect(previousTop).toBeLessThan(idTop);

    // A technician's own layout, then back to the organisation's.
    await page.goto(url);
    await page.getByRole("link", { name: "Arrange this page" }).click();
    await expect(page.getByRole("heading", { name: "Arrange the request page" })).toBeVisible();
    await page.getByLabel("Worklogs under More").uncheck();
    await page.getByLabel("History under More").check();
    await page.getByRole("button", { name: "Save my layout" }).click();
    await expect(page.getByText("Your layout is saved.")).toBeVisible();
    await page.getByRole("link", { name: "Back to the request" }).click();
    await expect(tabsNav.getByRole("link", { name: "Worklogs" })).toBeVisible();
    await expect(tabsNav.getByRole("link", { name: "History" })).toHaveCount(0);
    await page.getByRole("link", { name: "Arrange this page" }).click();
    await page.getByRole("button", { name: "Back to the organisation's layout" }).click();
    await page.goto(url);
    await expect(tabsNav.getByRole("link", { name: "Worklogs" })).toHaveCount(0);
  } finally {
    await page.goto("/admin/request-layout");
    const reset = page.getByRole("button", { name: "Back to the standard layout" });
    if (await reset.count()) {
      page.once("dialog", (d) => d.accept());
      await reset.click();
      await expect(reset).toHaveCount(0);
    }
  }
  await openRequest(page);
  await expect(tabsNav.getByRole("link", { name: "Worklogs" })).toBeVisible();
  await expect(tabsNav.getByLabel("More tabs")).toHaveCount(0);
});
