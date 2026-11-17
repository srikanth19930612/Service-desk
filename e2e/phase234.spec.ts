import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 234: the request list's search row has boxes for the newer columns the reference searches:
// here Created by (a name) and Last updated by (looked up in the history); dates get none.

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
}

test("the search row searches the Created by and Last updated by columns, not the dates", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const subject = `E2E P234 ${run} Searched`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await newRequest(page, subject);

  const list = `/requests?view=all&q=${encodeURIComponent(`E2E P234 ${run}`)}&col=status&col=createdBy&col=lastUpdatedBy&col=responseDue`;
  await page.goto(list);
  const subjects = page.locator("tbody tr").getByRole("link", { name: /E2E P234/ });
  await expect(subjects).toHaveCount(1, { timeout: 30_000 });
  await page.getByRole("button", { name: "Search in columns" }).click();
  await expect(page.getByLabel("Search Created by")).toBeVisible();
  await expect(page.getByLabel("Search Last updated by")).toBeVisible();
  await expect(page.getByLabel("Search Response due date")).toHaveCount(0);

  // The person who made it made it, and was the last to change it.
  await page.getByLabel("Search Last updated by").fill("e2e admin");
  await page.getByRole("button", { name: "Go" }).click();
  await expect(page).toHaveURL(/cs_lastUpdatedBy=e2e\+admin/);
  await expect(subjects).toHaveText([subject]);

  await page.getByLabel("Search Created by").fill("nobody at all");
  await page.getByRole("button", { name: "Go" }).click();
  await expect(page).toHaveURL(/cs_createdBy=nobody/);
  await expect(subjects).toHaveCount(0);

  await page.getByLabel("Search Created by").fill("E2E Admin");
  await page.getByRole("button", { name: "Go" }).click();
  await expect(subjects).toHaveText([subject]);
});
