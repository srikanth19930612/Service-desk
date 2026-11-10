// Phase 70: a request maintenance schedule carries a resolution and attachments onto the
// requests it raises.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a schedule's resolution and attachment reach the request it raises", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/maintenance?new=1");
  await page.getByLabel("Schedule name").fill("E2E P70 Clean the fans");
  await page.getByLabel("Subject of each record").fill("E2E P70 Fan cleaning");
  await page.getByLabel("First run").fill("2030-01-07T09:00");
  await page.getByLabel("Impact details").fill("Server room only");
  await page.getByLabel("Resolution").fill("E2E P70 fans cleaned");
  await page.getByLabel("Add attachments").setInputFiles({ name: "e2e-p70-checklist.txt", mimeType: "text/plain", buffer: Buffer.from("Check every fan.") });
  await page.getByRole("button", { name: "Add schedule" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P70 Clean the fans" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Schedule attachments" })).toContainText("e2e-p70-checklist.txt");

  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Generate now" }).click();
  await expect(page.getByText(/Raised request/).first()).toBeVisible();

  await page.goto("/requests?view=all&q=E2E%20P70%20Fan%20cleaning");
  await page.getByRole("link", { name: "E2E P70 Fan cleaning" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P70 Fan cleaning" })).toBeVisible();
  await page.locator('summary[aria-label="Show attachments"]').click();
  await expect(page.getByRole("link", { name: "e2e-p70-checklist.txt" })).toBeVisible();
  await page.goto(`${new URL(page.url()).pathname}?tab=details`);
  await expect(page.getByText("E2E P70 fans cleaned").first()).toBeVisible();
});
