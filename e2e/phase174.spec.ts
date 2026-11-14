import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 174: the problem list as the reference has it: its views, a List view with a column
// chooser, table settings, and custom views (the change list's builder, with problem columns).

async function createProblem(page: Page, title: string) {
  await page.goto("/problems/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Create problem" }).click();
  // The first save after the dev server recompiles can take longer than the usual wait.
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  return new URL(page.url()).pathname;
}

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("the problem list's views, List view, table settings and custom views", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const disk = `E2E P174 ${run} Disk fills up`;
  const printer = `E2E P174 ${run} Printer queue`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await createProblem(page, disk);
  const printerUrl = await createProblem(page, printer);
  await page.goto(`${printerUrl}?tab=solution`);
  await page.getByLabel("Status").selectOption("PENDING");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible({ timeout: 15_000 });

  // The reference's views: Pending problems holds the pending one only.
  const search = encodeURIComponent(`E2E P174 ${run}`);
  await page.goto(`/problems?q=${search}`);
  await expect(page.getByRole("heading", { level: 1, name: "Open problems" })).toBeVisible();
  await expect(page.getByRole("link", { name: disk })).toBeVisible();
  await expect(page.getByRole("link", { name: printer })).toHaveCount(0);
  await openDetails(menu(page, "views"));
  const views = page.getByRole("navigation", { name: "Problem views" });
  for (const name of ["My pending problems", "Completed problems", "All my problems", "Known errors"]) await expect(views.getByRole("link", { name, exact: true })).toBeVisible();
  await views.getByRole("link", { name: "Pending problems", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Pending problems" })).toBeVisible();
  await expect(page.getByRole("link", { name: printer })).toBeVisible();
  await expect(page.getByRole("link", { name: disk })).toHaveCount(0);

  // The List view: the reference's five columns, then a person's own choice.
  await page.goto(`/problems?view=all&q=${search}`);
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "List view" }).click();
  await expect(page).toHaveURL(/layout=table/);
  const list = page.locator("table").filter({ has: page.getByRole("columnheader", { name: "Problem ID" }) });
  const head = list.locator("thead");
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  for (const name of ["Reported by", "Technician", "Category", "Priority", "Status"]) await expect(head).toContainText(name);
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("checkbox", { name: "Known error", exact: true }).check();
  await menu(page, "columns").getByRole("button", { name: "Show columns" }).click();
  await expect(head).toContainText("Known error");
  await expect(list.getByRole("row").filter({ hasText: printer })).toContainText("Pending");

  // Table settings: title Z to A; the choice stays in the address with the layout.
  await menu(page, "columns").locator(":scope > summary").click();
  await expect(async () => {
    await openDetails(menu(page, "table-settings"));
    await expect(page.getByLabel("Sort by column")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await page.getByLabel("Sort by column").selectOption({ label: "Title" });
  await page.getByLabel("Order", { exact: true }).selectOption("desc");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/sort=title/);
  await expect(page).toHaveURL(/layout=table/);
  await expect(list.locator("tbody tr").getByRole("link", { name: /E2E P174/ })).toHaveText([printer, disk]);

  // A custom view: status is Pending, with the problem's own statuses offered.
  await openDetails(menu(page, "custom-view"));
  const form = page.getByRole("form", { name: "New custom view" });
  await expect(form.getByLabel("Column 1").locator("option", { hasText: "Stage" })).toHaveCount(0);
  await form.getByLabel("Column 1").selectOption({ label: "Status" });
  await form.getByLabel("Operator 1").selectOption({ label: "is" });
  await form.getByLabel("Values 1").selectOption({ label: "Pending" });
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/cv=/);
  await expect(page.getByRole("heading", { level: 1, name: "Custom view" })).toBeVisible();
  await expect(page.getByRole("link", { name: printer })).toBeVisible();
  await expect(page.getByRole("link", { name: disk })).toHaveCount(0);
  await expect(page).toHaveURL(/layout=table/);

  // The columns go back to the standard set.
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  await expect(head).not.toContainText("Known error");
});
