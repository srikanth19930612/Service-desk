import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 337: Technicians > "Add from existing people" lists the requesters already in the desk (for
// example staff synced from Microsoft Entra), and "Make technician" opens their page as the technician
// form; Save turns them into a technician without typing them in again. Typing such a person's email
// under New technician points there instead of a bare "already in use". Global setup removes "E2E "
// records.

test("a requester already in the desk is made a technician from Add from existing people", async ({ page }) => {
  test.setTimeout(180_000);
  const tag = Date.now().toString(36).slice(-5);
  const name = `E2E P337 Person ${tag}`;
  const email = `e2e-p337-${tag}${E2E_DOMAIN}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // A requester, as a sync from Microsoft would leave them.
  await page.goto("/admin/users/new?type=REQUESTER");
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Email an invitation to set a password").uncheck();
  await page.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/type=REQUESTER&saved=/, { timeout: 30_000 });

  // New technician with the same email points to Add from existing people.
  await page.goto("/admin/users/new?type=TECHNICIAN");
  await expect(page.getByRole("link", { name: "Add them from existing people" })).toBeVisible();
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Email an invitation to set a password").uncheck();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("This person is already in the desk as a requester.")).toBeVisible({ timeout: 30_000 });

  // Technicians > Add from existing people > Make technician.
  await page.goto("/admin/users?type=TECHNICIAN");
  await page.getByRole("link", { name: "Add from existing people" }).click();
  await page.waitForURL(/\/admin\/users\/promote/);
  await page.getByLabel("Search people").fill(tag);
  await page.getByLabel("Search people").press("Enter");
  await page.waitForURL(/q=/);
  await page.getByRole("link", { name: `Make ${name} a technician` }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Make ${name} a technician` })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("note")).toContainText("is a requester now");
  await expect(page.getByRole("checkbox", { name: "Technician", exact: true })).toBeChecked();
  await page.getByRole("button", { name: "Save" }).click();

  // They are a technician now, and no longer offered as an existing requester.
  await page.waitForURL(/type=TECHNICIAN&saved=/, { timeout: 30_000 });
  await page.getByLabel("Search users").fill(tag);
  await page.getByLabel("Search users").press("Enter");
  await page.waitForURL(/q=/);
  await expect(page.getByRole("row").filter({ hasText: email })).toContainText("Technician");
  await page.goto(`/admin/users/promote?q=${tag}`);
  await expect(page.getByText("No requester matches.")).toBeVisible();
});
