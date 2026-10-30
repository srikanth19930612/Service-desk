// Phase 102: a template's requester view. Category moves to the top of a titled section,
// Priority shows read-only with the template's default, Description is left off; the request
// a requester raises keeps the category picked and the template's priority.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

/** The form's fields in page order, as the keys form rules use. */
const order = (page: Page) => page.locator("form [data-rule-field]").evaluateAll((els) => els.map((e) => e.getAttribute("data-rule-field")!));

test("a template's requester view arranges the portal form", async ({ page, browser }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  await page.goto("/admin/templates/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E P102 Printer form");
  await page.getByLabel("Default Priority").selectOption({ index: 1 });
  const priority = (await page.getByLabel("Default Priority").locator("option:checked").textContent())!.trim();
  await page.getByLabel("Requester section 1 title", { exact: true }).fill("Printer details");
  await page.getByLabel("Requester section of Category", { exact: true }).selectOption("1");
  await page.getByLabel("Requester order of Category", { exact: true }).fill("1");
  await page.getByLabel("Requester section of Priority", { exact: true }).selectOption("1");
  await page.getByLabel("Requester column of Priority", { exact: true }).selectOption("right");
  await page.getByLabel("Priority read-only for requesters").check();
  await page.getByLabel("Requester section of Description", { exact: true }).selectOption("");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/admin\/templates$/);
  await page.getByRole("link", { name: "E2E P102 Printer form" }).click();
  await expect(page).toHaveURL(/\/admin\/templates\/[^/?#]+/);
  const templateId = page.url().match(/templates\/([^/?#]+)/)![1];
  await expect(page.getByLabel("Priority read-only for requesters")).toBeChecked();

  // The requester's form.
  const context = await browser.newContext();
  const portal = await context.newPage();
  await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await portal.goto(`/portal/new/${templateId}`);
  await expect(portal.getByRole("heading", { name: "Printer details" })).toBeVisible();
  expect((await order(portal))[0]).toBe("categoryId");
  await expect(portal.locator('form [name="description"]')).toHaveCount(0);
  await expect(portal.getByLabel("Priority")).toBeDisabled();
  await expect(portal.getByLabel("Priority").locator("option:checked")).toHaveText(priority);
  await expect(portal.getByLabel("Technician")).toHaveCount(0);
  await portal.getByLabel("Category").selectOption({ index: 1 });
  const category = (await portal.getByLabel("Category").locator("option:checked").textContent())!.trim();
  await portal.getByLabel("Subject *").fill("E2E P102 Portal printer");
  await portal.getByRole("button", { name: "Submit request" }).click();
  await expect(portal).toHaveURL(/\/portal\/requests\/\d+/);
  const number = portal.url().match(/requests\/(\d+)/)![1];
  await context.close();

  // The request keeps the category picked and the template's priority.
  await page.goto(`/requests/${number}`);
  await expect(page.locator("aside").getByLabel("Priority").locator("option:checked")).toHaveText(priority);
  await page.goto(`/requests/${number}?tab=details`);
  await expect(page.getByText(category, { exact: true }).filter({ visible: true }).first()).toBeVisible();

  // Back to the usual portal form.
  await page.goto(`/admin/templates/${templateId}`);
  await page.getByLabel("Back to the usual portal form").check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/admin\/templates$/);
  await page.goto(`/admin/templates/${templateId}`);
  await expect(page.getByLabel("Back to the usual portal form")).toHaveCount(0);
  await expect(page.getByLabel("Requester section of Category", { exact: true })).toHaveValue("");
});
