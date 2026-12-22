import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { holdStill, signIn } from "./helpers";

// Phase 304: Assign, Close and Cancel ask before replacing what someone changed after the page was
// drawn, as the properties panel does (Phase 303): Assign naming a technician someone else set since,
// Cancel a status someone else set since; "Save anyway" goes ahead. Global setup removes "E2E " requests.

const box = (p: Page, name: string) => p.locator(`select[aria-label="${name}"]`);
const shown = (p: Page, name: string) => box(p, name).locator("option:checked");
const refusal = (p: Page, field: string) =>
  p.locator("details", { has: p.locator(field) }).getByRole("region", { name: "Changed since you opened this page" });

test("Assign and Cancel ask before replacing a change made since the page was drawn", async ({ page }) => {
  test.setTimeout(180_000);
  const subject = `E2E P304 ${Date.now().toString(36).slice(-5)} Scanner`;
  await holdStill(page); // Phase 402 would draw it again
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  const url = page.url().split("?")[0];

  // Another tab picks the request up.
  const other = await page.context().newPage();
  await other.goto(url);
  await other.getByRole("button", { name: "Pick up" }).click();
  await expect(other.getByRole("button", { name: "Pick up" })).toHaveCount(0, { timeout: 15_000 });

  // This page, drawn before, assigns someone else: refused, naming the pick-up.
  await page.locator("summary").filter({ hasText: /^Assign$/ }).click();
  const choices = await page.locator("#assign-technician option").evaluateAll((os) =>
    (os as HTMLOptionElement[]).filter((o) => o.value && o.textContent !== "E2E Admin").map((o) => o.textContent ?? ""),
  );
  expect(choices.length).toBeGreaterThan(0);
  const someoneElse = choices[0];
  await page.locator("#assign-technician").selectOption({ label: someoneElse });
  await page.getByRole("button", { name: "Assign", exact: true }).click();
  const assignBox = refusal(page, "#assign-group");
  await expect(assignBox).toContainText("Technician", { timeout: 15_000 });
  await expect(assignBox).toContainText("E2E Admin");
  await expect(shown(page, "Technician")).not.toHaveText(someoneElse);

  // Save anyway: the technician chosen here replaces the pick-up.
  await assignBox.getByLabel("Save anyway, replacing those changes with the values here").check();
  await page.getByRole("button", { name: "Assign", exact: true }).click();
  await expect(page.locator("details", { has: page.locator("#assign-group") }).getByText("Updated.", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(shown(page, "Technician")).toHaveText(someoneElse);

  // The other tab sets a status; Cancel here (drawn before that) is refused, naming it.
  await other.reload();
  await box(other, "Status").selectOption({ label: "In Progress" });
  await other.getByRole("button", { name: "Update" }).click();
  await expect(other.getByText("Updated.", { exact: true })).toBeVisible({ timeout: 15_000 });
  await other.close();
  await page.locator("summary").filter({ hasText: /^Cancel$/ }).click();
  await page.locator("#cancel-reason").fill("Raised twice.");
  await page.getByRole("button", { name: "Cancel request" }).click();
  const cancelBox = refusal(page, "#cancel-reason");
  await expect(cancelBox).toContainText("Status", { timeout: 15_000 });
  await expect(cancelBox).toContainText("In Progress");

  // Save anyway: canceled.
  await cancelBox.getByLabel("Save anyway, replacing those changes with the values here").check();
  await page.getByRole("button", { name: "Cancel request" }).click();
  await expect(shown(page, "Status")).toHaveText("Canceled", { timeout: 15_000 });
});
