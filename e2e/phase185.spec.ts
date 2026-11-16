// Phase 185: a project's Members tab as the reference has it: Name, Role, Email and User Status, and
// Assign user status, Assign project role and Delete on the selected members; an inactive member
// is not offered as a new task's owner (global setup removes the "E2E " projects).
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("the Members tab: user status, project role and delete on the selected members", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(`E2E P185 ${run} Office move`);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`E2E P185 ${run} Office move`) })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];

  // A second member, with the default role.
  await page.goto(`${projectUrl}?tab=members`);
  await page.getByRole("combobox", { name: "Person" }).fill("E2E Tech");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByRole("button", { name: "Add or change member" }).click();
  const row = page.getByRole("row").filter({ hasText: "E2E Tech" });
  await expect(row).toBeVisible({ timeout: 15_000 });
  for (const name of ["Name", "Role", "Email", "User status"]) await expect(page.getByRole("columnheader", { name, exact: true })).toBeVisible();
  await expect(row).toContainText("Active");
  await expect(page.getByRole("row").filter({ hasText: "E2E Admin" })).toContainText("Project manager");

  // Inactive: on the bench, not offered as a new task's owner.
  await row.getByRole("checkbox").check();
  await page.locator("summary").filter({ hasText: "Assign user status" }).click();
  await page.getByLabel("New user status").selectOption({ label: "Inactive" });
  await page.getByRole("button", { name: "Set the user status of the selected members" }).click();
  await expect(page.getByText("1 member(s) updated.")).toBeVisible({ timeout: 15_000 });
  await expect(row).toContainText("Inactive");
  await page.goto(`${projectUrl}?tab=tasks`);
  const addForm = page.locator("form").filter({ has: page.getByRole("button", { name: "Add task", exact: true }) });
  await expect(addForm.getByLabel("Owner").locator("option").filter({ hasText: "E2E Tech" })).toHaveCount(0);
  await expect(addForm.getByLabel("Owner").locator("option").filter({ hasText: "E2E Admin" })).toHaveCount(1);

  // Active again, with another project role.
  await page.goto(`${projectUrl}?tab=members`);
  await row.getByRole("checkbox").check();
  await page.locator("summary").filter({ hasText: "Assign user status" }).click();
  await page.getByLabel("New user status").selectOption({ label: "Active" });
  await page.getByRole("button", { name: "Set the user status of the selected members" }).click();
  await expect(page.getByText("1 member(s) updated.")).toBeVisible({ timeout: 15_000 });
  await expect(row).toContainText("Active");
  await row.getByRole("checkbox").check();
  await page.locator("summary").filter({ hasText: "Assign project role" }).click();
  const role = page.getByLabel("Give them");
  const current = (await row.getByRole("cell").nth(2).textContent())!.trim();
  const other = (await role.locator("option").allTextContents()).map((t) => t.trim()).find((t) => t && t !== current)!;
  await role.selectOption({ label: other });
  await page.getByRole("button", { name: "Give the selected members this project role" }).click();
  await expect(page.getByText("1 member(s) given the role.")).toBeVisible({ timeout: 15_000 });
  await expect(row.getByRole("cell").nth(2)).toHaveText(other);

  // Delete asks first; the manager stays.
  page.on("dialog", (d) => d.accept());
  await page.getByRole("checkbox", { name: "Select all members" }).check();
  await page.getByRole("button", { name: "Delete selected members" }).click();
  await expect(page.getByText("1 member(s) removed. 1 could not be removed: The project manager stays a member.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("row").filter({ hasText: "E2E Tech" })).toHaveCount(0);
  await expect(page.getByRole("row").filter({ hasText: "E2E Admin" })).toBeVisible();
});
