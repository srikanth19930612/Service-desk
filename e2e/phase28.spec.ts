import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { openMenuItem, signIn } from "./helpers";

const SWITCHES = [
  "Requesters can set reminders on their requests",
  "People can edit their own phone, mobile and job title",
];

async function setPortal(admin: Page, on: boolean) {
  await admin.goto("/admin/portal-settings");
  for (const label of SWITCHES) {
    const box = admin.getByLabel(label);
    if (on) await box.check();
    else await box.uncheck();
  }
  await admin.getByLabel("Requesters edit their open requests").selectOption(on ? "both" : "none");
  await admin.getByRole("button", { name: "Save" }).first().click();
  await expect(admin.getByText("Settings saved.").first()).toBeVisible();
}

test("requesters edit their request, set a reminder and change their details when allowed", async ({ page, browser }) => {
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await setPortal(admin, true);
  try {
    await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await page.goto("/portal/catalog?q=install");
    await page.getByRole("link", { name: /Install software/ }).click();
    await page.getByLabel("Subject *").fill("E2E portal edit me");
    await page.getByLabel("Software name and version *").fill("Editor 2");
    await page.getByLabel("Do you already have a licence? *").selectOption("yes");
    await page.getByRole("button", { name: "Submit request" }).click();
    await expect(page.getByText(/your request .* has been received/)).toBeVisible();

    // Edit the subject on the requester-view form (Phase 122).
    await page.getByRole("group", { name: "Record actions" }).getByRole("link", { name: "Edit", exact: true }).click();
    await expect(page).toHaveURL(/\/portal\/requests\/\d+\/edit$/);
    await page.getByLabel("Subject *").fill("E2E portal edited");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /E2E portal edited/ })).toBeVisible();

    // A reminder for tomorrow, listed on the request and under My reminders.
    const t = new Date(Date.now() + 86_400_000);
    const pad = (n: number) => String(n).padStart(2, "0");
    const local = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}T09:00`;
    await openMenuItem(page, "reminder");
    await page.locator('details[data-item="reminder"]').getByLabel("Summary").fill("E2E chase the licence");
    await page.locator('details[data-item="reminder"]').getByLabel("Date").fill(local);
    await page.getByRole("button", { name: "Remind me", exact: true }).click();
    await expect(page.getByText("Reminder set.")).toBeVisible();
    await page.goto("/portal/reminders");
    await expect(page.getByText("E2E chase the licence")).toBeVisible();

    // Own contact details.
    await page.goto("/account");
    await page.getByLabel("Job title").fill("E2E Analyst");
    await page.getByRole("button", { name: "Save details" }).click();
    await expect(page.getByText("Details saved.")).toBeVisible();
  } finally {
    await setPortal(admin, false);
    await adminCtx.close();
  }

  // Switched off again: no edit form, no reminders.
  await page.goto("/portal/requests");
  await page.getByRole("link", { name: "E2E portal edited" }).click();
  await expect(page.getByRole("group", { name: "Record actions" }).getByText("Edit", { exact: true })).toHaveCount(0);
  await expect(page.locator('details[data-item="reminder"]')).toHaveCount(0);
});
