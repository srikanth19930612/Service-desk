import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 248: the reference's Resolution form: files attached with the resolution, a worklog logged
// with it ("Add Worklog"), and "Save and Add To Solutions".

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  return page.url().split("?")[0];
}

test("a resolution with a worklog and a file, then added to solutions", async ({ page }) => {
  test.setTimeout(180_000);
  const id = Date.now().toString(36).slice(-5);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // The worklog needs its time: nothing is saved without it.
  const first = await newRequest(page, `E2E P248 ${id} Scanner`);
  await page.goto(`${first}?tab=details`);
  await page.getByLabel("Resolution", { exact: true }).fill(`P248 ${id} cleaned the glass.`);
  await expect(page.getByLabel("Hours", { exact: true })).toHaveCount(0);
  await page.getByLabel("Add worklog").check();
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("Enter the time taken.")).toBeVisible();
  await expect(page.locator("aside span").filter({ hasText: /^Resolved$/ })).toHaveCount(0);

  // Resolved with an hour logged and a file, then on to a new solution from it.
  const url = await newRequest(page, `E2E P248 ${id} Printer`);
  const number = url.split("/").pop()!;
  await page.goto(`${url}?tab=details`);
  await page.getByLabel("Resolution", { exact: true }).fill(`P248 ${id} replaced the fuser.`);
  await page.locator("#resolution-files").setInputFiles({ name: `e2e-p248-${id}.txt`, mimeType: "text/plain", buffer: Buffer.from("Fuser part number") });
  await page.getByLabel("Add worklog").check();
  await page.getByLabel("Hours", { exact: true }).fill("1");
  await page.getByLabel("Worklog description").fill("E2E fitted the new fuser");
  await page.getByRole("button", { name: "Save and add to solutions" }).click();
  await expect(page).toHaveURL(new RegExp(`/solutions/new\\?fromRequest=${number}`), { timeout: 30_000 });
  await expect(page.getByRole("main")).toContainText(`P248 ${id} replaced the fuser.`);

  // The request: resolved, the hour logged, the file attached and in History.
  await page.goto(`${url}?tab=worklogs`);
  await expect(page.getByRole("row").filter({ hasText: "E2E fitted the new fuser" })).toContainText("1h");
  await expect(page.locator("aside span").filter({ hasText: /^Resolved$/ })).toBeVisible();
  await page.locator('summary[aria-label="Show attachments"]').click();
  await expect(page.getByRole("link", { name: `e2e-p248-${id}.txt` })).toBeVisible();
  await page.goto(`${url}?tab=history`);
  await expect(page.locator('[data-history-entry="resolution.files_added"]')).toContainText(`e2e-p248-${id}.txt`);
});
