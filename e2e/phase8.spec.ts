import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { pickTemplate, signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asTech = (page: Page) => signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);

test("a pre-approved change template gives technicians a standard change without CAB", async ({ page, browser }) => {
  await asAdmin(page);
  await page.goto("/admin/change-templates/new");
  await page.getByLabel("Name").fill("E2E Restart the print spooler");
  // Pre-approval needs a workflow without CAB evaluation: the normal workflow is refused.
  await page.getByLabel("Workflow", { exact: true }).selectOption({ label: "Normal change (Submission → Planning → CAB evaluation → Implementation → UAT → Release → Review → Close)" });
  await page.getByLabel(/Pre-approved \(standard change\)/).check();
  await page.getByLabel("Title").fill("E2E Restart the print spooler on PRN-01");
  await page.getByLabel("Tasks").fill("Implementation: Restart the spooler service\nCheck a test page prints");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("A pre-approved template must use a workflow without CAB evaluation.")).toBeVisible();
  await page.getByLabel("Workflow", { exact: true }).selectOption({ label: "Standard change (Submission → Implementation → Close)" });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E Restart the print spooler" })).toBeVisible();
  await expect(page.getByRole("row", { name: /E2E Restart the print spooler/ }).getByText("Pre-approved", { exact: true })).toBeVisible();

  // A technician (not a change approver) uses it.
  const ctx = await browser.newContext();
  const tech = await ctx.newPage();
  await asTech(tech);
  await tech.goto("/changes/new");
  await pickTemplate(tech, "E2E Restart the print spooler");
  await expect(tech.getByText(/Standard change: "E2E Restart the print spooler" is pre-approved/)).toBeVisible();
  await expect(tech.getByLabel("Title")).toHaveValue("E2E Restart the print spooler on PRN-01");
  await tech.getByRole("button", { name: "Create change" }).click();
  await expect(tech.getByRole("heading", { level: 1, name: "E2E Restart the print spooler on PRN-01" })).toBeVisible();
  // The title badge; the Workflow row further down can carry the same name.
  await expect(tech.getByText("Standard change", { exact: true }).first()).toBeVisible();
  await ctx.close();
});

test("conditions on additional fields can be built in the rule editors", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/custom-fields/new");
  await page.getByLabel("Label").fill("E2E Device kind");
  await page.getByLabel("Key").fill("e2e_device_kind");
  await page.getByLabel("Type").selectOption("SELECT");
  await page.getByLabel("Options (pick lists only)").fill("laptop: Laptop\nphone: Phone");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E Device kind" })).toBeVisible();

  await page.goto("/admin/business-rules/new");
  await page.getByLabel("Name").fill("E2E Phones to the group");
  await page.getByRole("button", { name: "+ Add condition" }).click();
  await page.getByLabel("Field", { exact: true }).selectOption({ label: "E2E Device kind" });
  // The first Values box belongs to the conditions (the actions editor has its own).
  await page.getByLabel("Values").first().selectOption({ label: "Phone" });
  await expect(page.locator('input[name="criteria"]')).toHaveValue(/"field":"cf.e2e_device_kind".*"value":\["phone"\]/);

  // A request with the field set, then a report grouped and filtered by it through the builder.
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E phone will not charge");
  await page.getByLabel("E2E Device kind").selectOption({ label: "Phone" });
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E phone will not charge" })).toBeVisible();

  await page.goto("/reports/new?dataset=requests");
  await page.getByLabel("Group by (summary, matrix rows)").selectOption({ label: "E2E Device kind" });
  await page.getByLabel("Period", { exact: true }).selectOption("all");
  await page.getByLabel("Only e2e device kind (any if none chosen)").selectOption("phone");
  await page.getByRole("button", { name: "Show report" }).click();
  await expect(page).toHaveURL(/groupBy=cf\.e2e_device_kind/);
  await expect(page).toHaveURL(/f_cf\.e2e_device_kind=phone/);
  const row = page.getByRole("row", { name: /Phone/ });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("1");
});
