// Phase 114: an additional field placed on its own in a template's form layout and requester
// view. "E2E P114 Floor" goes first on both forms; the other additional fields stay in their
// block; the field is switched off afterwards (global setup removes the template).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

/** The form's fields in page order, as the keys form rules use. */
const order = (page: Page) => page.locator("form [data-rule-field]").evaluateAll((els) => els.map((e) => e.getAttribute("data-rule-field")!));

test("a template places an additional field on its own on both forms", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/custom-fields/new");
  await page.getByLabel("Label").fill("E2E P114 Floor");
  await page.getByLabel("Key").fill("e2e_p114_floor");
  await page.getByLabel("Show to requesters in the self-service portal").check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E P114 Floor" })).toBeVisible();
  try {
    await page.goto("/admin/templates/new");
    await page.getByLabel("Name", { exact: true }).fill("E2E P114 Floor form");
    const row = "E2E P114 Floor (additional field)";
    await expect(page.getByLabel(`Section of ${row}`, { exact: true })).toHaveValue("");
    await page.getByLabel(`Section of ${row}`, { exact: true }).selectOption("1");
    await page.getByLabel(`Order of ${row}`, { exact: true }).fill("0");
    await page.getByLabel(`Requester section of ${row}`, { exact: true }).selectOption("1");
    await page.getByLabel(`Requester order of ${row}`, { exact: true }).fill("1");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/\/admin\/templates$/);
    await page.getByRole("link", { name: "E2E P114 Floor form" }).click();
    await expect(page.getByLabel(`Section of ${row}`, { exact: true })).toHaveValue("1");
    const templateId = page.url().match(/templates\/([^/?#]+)/)![1];

    // The technicians' form: Floor first, before Request type.
    await page.goto(`/requests/new?template=${templateId}`);
    await expect(page.getByLabel("E2E P114 Floor")).toBeVisible();
    const fields = await order(page);
    expect(fields[0]).toBe("cf.e2e_p114_floor");
    expect(fields.indexOf("cf.e2e_p114_floor")).toBeLessThan(fields.indexOf("requestTypeId"));

    // The requester's form likewise.
    const context = await browser.newContext();
    const portal = await context.newPage();
    await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await portal.goto(`/portal/new/${templateId}`);
    await expect(portal.getByLabel("E2E P114 Floor")).toBeVisible();
    expect((await order(portal))[0]).toBe("cf.e2e_p114_floor");
    await portal.getByLabel("E2E P114 Floor").fill("3rd");
    await portal.getByLabel("Subject *").fill("E2E P114 Portal floor");
    await portal.getByRole("button", { name: "Submit request" }).click();
    await expect(portal).toHaveURL(/\/portal\/requests\/\d+/);
    const number = portal.url().match(/requests\/(\d+)/)![1];
    await context.close();

    // The value is kept, wherever the field sat.
    await page.goto(`/requests/${number}?tab=details`);
    await expect(page.getByText("3rd", { exact: true }).first()).toBeVisible();
  } finally {
    await page.goto("/admin/custom-fields");
    await page.getByRole("link", { name: "E2E P114 Floor" }).click();
    const active = page.getByLabel("Active");
    if (await active.isChecked()) {
      await active.uncheck();
      await page.getByRole("button", { name: "Save" }).click();
    }
  }
});
