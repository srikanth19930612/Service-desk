// Phase 113: a template's requester view offers Group, Technician, Status, Mode and Level. Group
// is shown for requesters to pick, Status read-only; the portal form follows, the request a
// requester raises keeps the group picked, and the usual form comes back.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a requester view offers the group and shows the status read-only", async ({ page, browser }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  await page.goto("/admin/templates/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E P113 Desk form");
  await page.getByLabel("Requester section of Group", { exact: true }).selectOption("1");
  await page.getByLabel("Requester order of Group", { exact: true }).fill("1");
  await page.getByLabel("Requester section of Status", { exact: true }).selectOption("1");
  await page.getByLabel("Requester order of Status", { exact: true }).fill("2");
  await page.getByLabel("Status read-only for requesters").check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/admin\/templates$/);
  await page.getByRole("link", { name: "E2E P113 Desk form" }).click();
  await expect(page).toHaveURL(/\/admin\/templates\/[^/?#]+/);
  const templateId = page.url().match(/templates\/([^/?#]+)/)![1];

  // The requester's form: the group to pick, the status shown but not to change, no technician.
  const context = await browser.newContext();
  const portal = await context.newPage();
  await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await portal.goto(`/portal/new/${templateId}`);
  await expect(portal.getByLabel("Group")).toBeEnabled();
  await expect(portal.getByLabel("Status")).toBeDisabled();
  await expect(portal.getByLabel("Technician")).toHaveCount(0);
  await portal.getByLabel("Group").selectOption({ index: 1 });
  const group = (await portal.getByLabel("Group").locator("option:checked").textContent())!.trim();
  await portal.getByLabel("Subject *").fill("E2E P113 Portal desk");
  await portal.getByRole("button", { name: "Submit request" }).click();
  await expect(portal).toHaveURL(/\/portal\/requests\/\d+/);
  const number = portal.url().match(/requests\/(\d+)/)![1];
  await context.close();

  // The request keeps the group picked.
  await page.goto(`/requests/${number}`);
  await expect(page.locator("aside").getByLabel("Group").locator("option:checked")).toHaveText(group);

  // Back to the usual portal form.
  await page.goto(`/admin/templates/${templateId}`);
  await page.getByLabel("Back to the usual portal form").check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/admin\/templates$/);
});
