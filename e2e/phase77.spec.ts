// Phase 77: the request list's advanced filter and "updated during" time range.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible();
}

test("the list filters by conditions and by when requests were updated", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await newRequest(page, "E2E P77 e2e-p77 printer");
  await newRequest(page, "E2E P77 e2e-p77 scanner");

  await page.goto("/requests?view=all");
  await openDetails(page.locator('details[data-menu="advanced"]'));
  const panel = page.locator('details[data-menu="advanced"]');
  await panel.getByRole("button", { name: "+ Add condition" }).click();
  await panel.getByLabel("Field", { exact: true }).selectOption({ label: "Subject" });
  await panel.getByLabel("Operator").selectOption({ label: "contains" });
  await panel.getByLabel("Value", { exact: true }).fill("e2e-p77 printer");
  await panel.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/adv=/);
  await expect(page.getByRole("link", { name: "E2E P77 e2e-p77 printer" })).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E P77 e2e-p77 scanner" })).toHaveCount(0);
  await expect(page.locator('details[data-menu="advanced"] > summary')).toHaveText("Advanced filter (1)");

  // Updated during (Phase 238: the Time Filter, whose menu no longer lists Today): an older link's
  // "today" still keeps them; a range in the past leaves them out.
  const today = new URL(page.url());
  today.searchParams.set("range", "today");
  await page.goto(today.toString());
  await expect(page.locator('details[data-menu="range"] > summary')).toHaveAttribute("aria-label", "Time filter: Today");
  await expect(page.getByRole("link", { name: "E2E P77 e2e-p77 printer" })).toBeVisible();
  await openDetails(page.locator('details[data-menu="range"]'));
  const range = page.locator('details[data-menu="range"]');
  await range.getByLabel("From", { exact: true }).fill("2020-01-01");
  await range.getByLabel("To", { exact: true }).fill("2020-01-31");
  await range.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/range=custom/);
  await expect(page.getByRole("link", { name: "E2E P77 e2e-p77 printer" })).toHaveCount(0);
});
