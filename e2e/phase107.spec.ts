// Phase 107: an additional field as a property in both side panels. A portal field with a
// value shows in the technicians' panel and the requester's; the layouts are put back and the
// field switched off afterwards.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function resetLayouts(page: Page) {
  await page.goto("/admin/request-layout");
  for (const name of ["Back to the standard layout", "Back to the standard requester layout"]) {
    const reset = page.getByRole("button", { name, exact: true });
    if (await reset.count()) {
      page.once("dialog", (d) => d.accept());
      await reset.click();
      await expect(reset).toHaveCount(0);
    }
  }
}

test("an additional field shows as a property in both side panels", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/custom-fields/new");
  await page.getByLabel("Label").fill("E2E P107 Room");
  await page.getByLabel("Key").fill("e2e_p107_room");
  await page.getByLabel("Show to requesters in the self-service portal").check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E P107 Room" })).toBeVisible();
  try {
    await page.goto("/requests/new");
    await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
    await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
    await page.getByLabel("Subject *").fill("E2E P107 Room request");
    await page.getByLabel("E2E P107 Room").fill("R-12");
    await page.getByRole("button", { name: "Create request" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "E2E P107 Room request" })).toBeVisible();
    const requestUrl = page.url().split("?")[0];

    await page.goto("/admin/request-layout");
    await page.getByLabel("Show E2E P107 Room in the panel").check();
    await page.getByLabel("Panel place of E2E P107 Room").fill("0");
    await page.getByRole("button", { name: "Save layout" }).click();
    await expect(page.getByText("Layout saved.")).toBeVisible();
    await page.getByLabel("Show E2E P107 Room to requesters").check();
    await page.getByRole("button", { name: "Save requester layout" }).click();
    await expect(page.getByText("Requester layout saved.")).toBeVisible();

    await page.goto(requestUrl);
    const panel = page.locator("aside details").filter({ has: page.locator("summary", { hasText: "Properties" }) }).first();
    const text = await panel.innerText();
    expect(text.indexOf("E2E P107 Room")).toBeGreaterThan(-1);
    expect(text.indexOf("E2E P107 Room")).toBeLessThan(text.indexOf("Request ID"));
    await expect(panel.getByText("R-12")).toBeVisible();

    const context = await browser.newContext();
    const portal = await context.newPage();
    await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await portal.goto("/portal/requests");
    await portal.getByRole("link", { name: "E2E P107 Room request" }).first().click();
    await expect(portal.locator("aside").getByText("E2E P107 Room")).toBeVisible();
    await expect(portal.locator("aside").getByText("R-12")).toBeVisible();
    await context.close();
  } finally {
    await resetLayouts(page);
    // Switched off, so later forms do not offer it.
    await page.goto("/admin/custom-fields");
    await page.getByRole("link", { name: "E2E P107 Room" }).click();
    await page.getByLabel("Active").uncheck();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/\/admin\/custom-fields$/);
  }
});
