// Phase 103: the requester layout of the request page. Priority first and Category added,
// Request type left out, the Requester details card above the properties; put back afterwards.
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

test("the requester layout arranges the portal's request page", async ({ page, browser }) => {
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
    await page.getByLabel("Show Priority to requesters").check();
    await page.getByLabel("Place of Priority for requesters").fill("0");
    await page.getByLabel("Show Category to requesters").check();
    await page.getByLabel("Show Request type to requesters").uncheck();
    await page.getByLabel("Place of the Requester details card for requesters").fill("0");
    await page.getByLabel(/Show the Requester details card/).check();
    await page.getByRole("button", { name: "Save requester layout" }).click();
    await expect(page.getByText("Requester layout saved.")).toBeVisible();

    await openOwn();
    const aside = portal.locator("aside");
    await expect(aside.locator("summary")).toHaveText(["Requester details", "Properties"]);
    // The requester's own request: contact details show.
    await expect(aside.getByText(E2E_REQUESTER_EMAIL)).toBeVisible();
    const text = await aside.innerText();
    expect(text.indexOf("Priority")).toBeGreaterThan(-1);
    expect(text.indexOf("Priority")).toBeLessThan(text.indexOf("Request ID"));
    expect(text).toContain("Category");
    expect(text).not.toContain("Request type");
  } finally {
    await reset(page);
  }

  // Today's panel again.
  await openOwn();
  await expect(portal.locator("aside summary")).toHaveText(["Properties"]);
  await expect(portal.locator("aside").getByText("Request type")).toBeVisible();
  await expect(portal.locator("aside").getByText("Priority")).toHaveCount(0);
  await context.close();
});
