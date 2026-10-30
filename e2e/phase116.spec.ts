// Phase 116: a template's requester view places "Request for" (and the Editor field) like any
// other field. Request for goes to a second section titled "Who", after the subject; the
// portal form follows; the setting is switched off again (global setup removes the template).
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a requester view places Request for after the subject", async ({ page, browser }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const toggle = async (on: boolean) => {
    await page.goto("/admin/portal-settings");
    const box = page.getByLabel("Requesters can raise requests for other people");
    if (on) await box.check();
    else await box.uncheck();
    await page.getByRole("button", { name: "Save" }).first().click();
    await expect(page.getByText("Settings saved.").first()).toBeVisible();
  };
  await toggle(true);
  try {
    await page.goto("/admin/templates/new");
    await page.getByLabel("Name", { exact: true }).fill("E2E P116 Who form");
    const row = "Request for (when the portal allows it)";
    // Pinned: it cannot be left out, only moved.
    await expect(page.getByLabel(`Requester section of ${row}`, { exact: true }).locator('option[value=""]')).toHaveCount(0);
    await page.getByLabel("Requester section 2 title", { exact: true }).fill("Who");
    await page.getByLabel(`Requester section of ${row}`, { exact: true }).selectOption("2");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/\/admin\/templates$/);
    await page.getByRole("link", { name: "E2E P116 Who form" }).click();
    await expect(page).toHaveURL(/\/admin\/templates\/[^/?#]+/);
    const templateId = page.url().match(/templates\/([^/?#]+)/)![1];

    const context = await browser.newContext();
    const portal = await context.newPage();
    await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await portal.goto(`/portal/new/${templateId}`);
    await expect(portal.getByRole("heading", { name: "Who", exact: true })).toBeVisible();
    const names = await portal.locator("form [name]").evaluateAll((els) => els.map((e) => e.getAttribute("name")!));
    expect(names.indexOf("onBehalfOf")).toBeGreaterThan(names.indexOf("subject"));
    await portal.getByLabel("Request for").selectOption({ label: "E2E Colleague" });
    await portal.getByLabel("Subject *").fill("E2E P116 For a colleague");
    await portal.getByRole("button", { name: "Submit request" }).click();
    await expect(portal.getByRole("heading", { level: 1, name: "E2E P116 For a colleague" })).toBeVisible();
    await context.close();
  } finally {
    await toggle(false);
  }
});
