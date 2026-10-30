// Phase 109: the requester layout's tabs. Setup adds the Details and Resolution tabs and puts
// Description first among the Details blocks; the requester's request page follows; put back.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function reset(page: Page) {
  await page.goto("/admin/request-layout");
  const button = page.getByRole("button", { name: "Back to the standard requester layout" });
  if (await button.count()) {
    page.once("dialog", (d) => d.accept());
    await button.click();
    await expect(button).toHaveCount(0);
  }
}

test("the requester layout adds the Details and Resolution tabs to the portal's request page", async ({ page, browser }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const context = await browser.newContext();
  const portal = await context.newPage();
  await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  const openOwn = async () => {
    await portal.goto("/portal/requests");
    await portal.getByRole("link", { name: "E2E needs approval" }).first().click();
    await expect(portal.getByRole("heading", { level: 1, name: "E2E needs approval" })).toBeVisible();
  };
  try {
    await page.goto("/admin/request-layout");
    await page.getByLabel("Show the Details tab to requesters").check();
    await page.getByLabel("Show the Resolution tab to requesters").check();
    await page.getByLabel("Place of the Description block for requesters").fill("0");
    await page.getByRole("button", { name: "Save requester layout" }).click();
    await expect(page.getByText("Requester layout saved.")).toBeVisible();

    await openOwn();
    await portal.getByRole("link", { name: "Details", exact: true }).click();
    await expect(portal).toHaveURL(/tab=details/);
    const headings = await portal.locator("main h2").allTextContents();
    expect(headings.indexOf("Description")).toBeGreaterThan(-1);
    expect(headings.indexOf("Description")).toBeLessThan(headings.indexOf("Request properties"));

    await portal.getByRole("link", { name: "Resolution", exact: true }).click();
    await expect(portal.getByText("No resolution yet.")).toBeVisible();
  } finally {
    await reset(page);
  }

  // Today's tabs again.
  await openOwn();
  await expect(portal.getByRole("link", { name: "Details", exact: true })).toHaveCount(0);
  await expect(portal.getByRole("link", { name: "Resolution", exact: true })).toHaveCount(0);
  await context.close();
});
