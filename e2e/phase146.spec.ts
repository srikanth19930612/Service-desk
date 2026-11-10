// Phase 146: the project list's Delete on the selected projects, Import projects through the
// import wizard, and the Project feeds panel (global setup removes the "E2E " projects).
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("projects are imported, followed in the feeds and deleted from the list", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // Import projects: the list's link opens the wizard on Projects.
  await page.goto("/projects?view=all");
  await page.getByRole("link", { name: "Import projects" }).click();
  await expect(page).toHaveURL(/\/admin\/import\?module=projects$/);
  await expect(page.getByRole("link", { name: "Projects", exact: true })).toHaveAttribute("aria-current", "page");
  const csv = "Project ID,Title,Description,Priority,Status,Scheduled Start Time,Scheduled End Time\n,E2E P146 Data centre move,Racks to the new hall,High,Open,2027-01-04,2027-02-26\n,E2E P146 Badge rollout,,Low,Onhold,,\n";
  await page.getByLabel("CSV file").setInputFiles({ name: "e2e-p146.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(page.getByText("All 2 rows look fine. Press Import to write them.")).toBeVisible();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Imported 2 rows: 2 new, 0 updated." })).toBeVisible();

  // The feeds tell of them.
  await page.goto("/projects?view=all");
  await page.getByRole("link", { name: "Project feeds" }).click();
  const feeds = page.getByRole("complementary", { name: "Project feeds" });
  await expect(feeds).toBeVisible();
  await feeds.getByLabel("Search project feeds").fill("E2E P146 Data centre");
  await feeds.getByLabel("Search project feeds").press("Enter");
  await expect(feeds.getByRole("listitem").filter({ hasText: "Project created" })).toContainText("Imported from e2e-p146.csv.");
  await expect(feeds.getByRole("link", { name: "E2E P146 Data centre move" })).toBeVisible();
  await feeds.getByRole("link", { name: "Close project feeds" }).click();
  await expect(feeds).toHaveCount(0);

  // Delete needs a selection, asks first, then removes the selected projects.
  await page.goto("/projects?view=all");
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("Select at least one project to delete.")).toBeVisible();
  const row = (title: string) => page.getByRole("row").filter({ hasText: title });
  page.on("dialog", (d) => d.accept());
  await row("E2E P146 Data centre move").getByRole("checkbox").check();
  await row("E2E P146 Badge rollout").getByRole("checkbox").check();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("2 project(s) deleted.")).toBeVisible();
  await expect(row("E2E P146 Data centre move")).toHaveCount(0);
  await expect(row("E2E P146 Badge rollout")).toHaveCount(0);
});
