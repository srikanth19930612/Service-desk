import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { holdStill, signIn } from "./helpers";

// Phase 303: the properties panel's Update asks before replacing a property someone changed after the
// page was drawn (Phase 272 left "the later Update wins" there): it names the change, and "Save anyway"
// goes ahead. A different property still saves at once (Phase 272). Global setup removes "E2E " requests.

const box = (p: Page, name: string) => p.locator(`select[aria-label="${name}"]`);
const shown = (p: Page, name: string) => box(p, name).locator("option:checked");

test("the panel asks before replacing a property changed since the page was drawn", async ({ page }) => {
  test.setTimeout(180_000);
  const subject = `E2E P303 ${Date.now().toString(36).slice(-5)} Projector`;
  await holdStill(page); // Phase 402 would draw it again
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  const url = page.url().split("?")[0];

  // Another tab sets the priority to High.
  const other = await page.context().newPage();
  await other.goto(url);
  await box(other, "Priority").selectOption({ label: "High" });
  await other.getByRole("button", { name: "Update" }).click();
  await expect(other.getByText("Updated.", { exact: true })).toBeVisible({ timeout: 15_000 });
  await other.close();

  // This page, drawn before, sets it to Low: refused, naming the change.
  await box(page, "Priority").selectOption({ label: "Low" });
  await page.getByRole("button", { name: "Update" }).click();
  const box303 = page.getByRole("region", { name: "Changed since you opened this page" });
  await expect(box303).toContainText("Priority", { timeout: 15_000 });
  await expect(box303).toContainText("High");

  // Save anyway: Low replaces High.
  await box303.getByLabel("Save anyway, replacing those changes with the values here").check();
  await page.getByRole("button", { name: "Update" }).click();
  await expect(page.getByText("Updated.", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(shown(page, "Priority")).toHaveText("Low");
});
