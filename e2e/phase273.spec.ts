import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 273: the request's Edit page sends every field it shows. Opened before the request is picked
// up in another tab, its save is refused, naming the technician change; what was typed stays, and
// "Save anyway" then saves the page's values. Global setup removes the "E2E " requests.

test("an edit page opened before another change asks before replacing it", async ({ page }) => {
  test.setTimeout(180_000);
  const subject = `E2E P273 ${Date.now().toString(36).slice(-5)} Projector`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  const url = page.url().split("?")[0];

  // This tab opens Edit; another tab then picks the request up.
  await page.goto(`${url}/edit`);
  await page.getByLabel("Subject *").fill(`${subject} in room 4`);
  const other = await page.context().newPage();
  await other.goto(url);
  await other.getByRole("button", { name: "Pick up" }).click();
  await expect(other.getByRole("button", { name: "Pick up" })).toHaveCount(0, { timeout: 15_000 });
  await other.close();

  // Saving would put the request back to unassigned: refused, with what changed.
  await page.getByRole("button", { name: "Save changes" }).click();
  const box = page.getByRole("region", { name: "Changed since you opened this page" });
  await expect(box).toContainText("Technician: changed to E2E Admin by E2E Admin", { timeout: 15_000 });
  await expect(page.getByText("This request was changed after you opened this page.")).toBeVisible();
  await expect(page.getByLabel("Subject *")).toHaveValue(`${subject} in room 4`);
  await expect(box.getByRole("link", { name: "See it as it is now" })).toHaveAttribute("target", "_blank");

  // Saved anyway: the page's values, the technician as it showed (unassigned) included.
  await box.getByLabel("Save anyway, replacing those changes with the values here").check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `${subject} in room 4` })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('select[aria-label="Technician"] option:checked')).toHaveText("— Unassigned —");
});
