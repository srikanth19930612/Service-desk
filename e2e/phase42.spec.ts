// Phase 42: reminders with a state and "email me before", and a request's own tabs.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible();
  return new URL(page.url()).pathname;
}

test("a request's Reminders tab sets, completes and edits a reminder", async ({ page }) => {
  await asAdmin(page);
  const path = await newRequest(page, "E2E P42 Renew the certificate");

  await page.goto(`${path}?tab=reminders`);
  await page.getByText("New reminder", { exact: true }).click();
  await page.getByRole("textbox", { name: "Summary" }).fill("E2E P42 Order the new certificate");
  await page.getByRole("combobox", { name: "Email me before" }).selectOption({ label: "15 minutes" });
  await page.getByRole("button", { name: "Remind me" }).click();
  await expect(page.getByText("Reminder set.")).toBeVisible();
  // The New reminder panel stays open with its message; with few reminders listed it covers the new
  // row, so close it before ticking the row.
  await page.getByText("New reminder", { exact: true }).click();
  const row = page.getByRole("row").filter({ hasText: "E2E P42 Order the new certificate" });
  await expect(row.getByRole("cell", { name: "15 minutes" })).toBeVisible();
  await expect(row.getByRole("cell", { name: "Open", exact: true })).toBeVisible();

  // "Modify reminder state to" Completed.
  await row.getByRole("checkbox").check();
  await page.getByText("Modify reminder state to").click();
  await page.getByRole("button", { name: "Completed", exact: true }).click();
  await expect(page.getByText("1 reminder marked completed.")).toBeVisible();
  await expect(row.getByRole("cell", { name: "Completed", exact: true })).toBeVisible();

  // Listed under Completed reminders, with the request it is about; edited from there.
  await page.goto("/reminders?view=completed");
  const listed = page.getByRole("row").filter({ hasText: "E2E P42 Order the new certificate" });
  await expect(listed.locator(`a[href="${path}"]`)).toBeVisible();
  await listed.getByRole("link", { name: /^Edit reminder/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Edit reminder" })).toBeVisible();
  await page.getByLabel("Summary").fill("E2E P42 Order the certificate today");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Reminder saved.")).toBeVisible();
  await page.goto("/reminders?view=open");
  await expect(page.getByText("E2E P42 Order the certificate today")).toHaveCount(0);
  await page.goto("/reminders?view=all");
  await expect(page.getByText("E2E P42 Order the certificate today")).toBeVisible();
});

test("a request's Announcements tab makes an announcement noted in its history", async ({ page }) => {
  await asAdmin(page);
  const path = await newRequest(page, "E2E P42 Printers move floors");
  // The Actions menu's "Make an announcement" opens the tab.
  await page.goto(`${path}?tab=announcements`);
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("E2E P42 Printers move floors");
  await page.getByLabel("Message").fill("The second-floor printers move to the third floor on Friday.");
  await page.getByRole("button", { name: "Add announcement" }).click();
  await expect(page.getByText("Announcement added.")).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E P42 Printers move floors" })).toBeVisible();
  await page.goto(`${path}?tab=history`);
  await expect(page.getByText("Announcement added", { exact: true })).toBeVisible();
});
