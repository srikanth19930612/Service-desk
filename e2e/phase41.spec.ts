// Phase 41: reminders and announcements on problems, changes and releases.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("a change gets an announcement and a reminder from its own tabs", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/changes/new");
  await page.getByLabel("Title").fill("E2E P41 Replace the mail relay");
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P41 Replace the mail relay" })).toBeVisible();
  const url = page.url();

  // The announcement starts from the change's title.
  await page.goto(`${url}?tab=announcements`);
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("E2E P41 Replace the mail relay");
  await page.getByLabel("Title", { exact: true }).fill("E2E P41 Mail relay swap on Saturday");
  await page.getByLabel("Message").fill("The mail relay is replaced on Saturday from 22:00; expect short delays.");
  await page.getByLabel(/^Public/).check();
  await page.getByRole("button", { name: "Add announcement" }).click();
  await expect(page.getByText("Announcement added.")).toBeVisible();
  const link = page.getByRole("link", { name: "E2E P41 Mail relay swap on Saturday" });
  await expect(link).toBeVisible();
  await expect(page.getByRole("cell", { name: "Public" })).toBeVisible();
  await link.click();
  // The announcement points back to the change.
  await expect(page.getByRole("heading", { level: 1, name: "E2E P41 Mail relay swap on Saturday" })).toBeVisible();
  await expect(page.locator(`main a[href="${new URL(url).pathname}"]`)).toBeVisible();

  await page.goto(`${url}?tab=reminders`);
  await page.getByText("New reminder", { exact: true }).click();
  await page.getByLabel("Summary").fill("E2E P41 Check the relay logs");
  await page.getByRole("button", { name: "Remind me" }).click();
  await expect(page.getByText("Reminder set.")).toBeVisible();
  await expect(page.getByText("E2E P41 Check the relay logs")).toBeVisible();
  // And on the reminders page, with the change it is about.
  await page.goto("/reminders");
  const row = page.getByRole("row").filter({ hasText: "E2E P41 Check the relay logs" });
  await expect(row.getByRole("cell", { name: "Change", exact: true })).toBeVisible();
  await expect(row.locator(`a[href="${new URL(url).pathname}"]`)).toBeVisible();
});
