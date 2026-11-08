// Phase 59: technician group notices, and cancel flags raised from the portal.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asRequester = (page: Page) => signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);

test("a technician group picks who hears of its unpicked requests, and after how long", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/technician-groups/new");
  await page.getByLabel("Name").fill("E2E P59 Field team");
  await page.getByLabel("E2E Admin", { exact: true }).check();
  await page.getByLabel("When a request in this group is left unpicked", { exact: true }).check();
  await page.getByLabel("When a request in this group is left unpicked: technicians").selectOption({ label: "E2E Admin" });
  await page.getByLabel("Hours").fill("2");
  await page.getByLabel("Minutes").fill("30");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("link", { name: "E2E P59 Field team" }).click();
  await expect(page.getByLabel("When a request in this group is left unpicked", { exact: true })).toBeChecked();
  await expect(page.getByLabel("When a new request is added to this group", { exact: true })).toBeChecked();
  await expect(page.getByLabel("Hours")).toHaveValue("2");
  await expect(page.getByLabel("Minutes")).toHaveValue("30");
  await expect(page.getByLabel("When a request in this group is left unpicked: technicians").locator("option:checked")).toHaveText("E2E Admin");
});

test("a requester asks to cancel; the technician rejects, then accepts", async ({ page, browser }) => {
  // Two people, a settings change and five pages: longer than the default on a cold dev server.
  test.setTimeout(120_000);
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await asAdmin(admin);
  const cancelMode = async (mode: "direct" | "request") => {
    await admin.goto("/admin/portal-settings");
    await admin.getByLabel("Cancelling").selectOption(mode);
    await admin.getByRole("button", { name: "Save" }).first().click();
    await expect(admin.getByText("Settings saved.").first()).toBeVisible();
  };
  await cancelMode("request");
  try {
    await admin.goto("/requests/new");
    await admin.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
    await admin.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
    await admin.getByLabel("Subject *").fill("E2E P59 Printer jam");
    await admin.getByRole("button", { name: "Create request" }).click();
    await expect(admin.getByRole("heading", { level: 1, name: "E2E P59 Printer jam" })).toBeVisible();
    const number = admin.url().split("/").pop()!;

    const ask = async (reason: string) => {
      await page.goto(`/portal/requests/${number}`);
      await page.locator("summary", { hasText: "Ask to cancel" }).click();
      await page.getByLabel("Reason (optional)").fill(reason);
      await page.getByRole("button", { name: "Ask to cancel" }).click();
      await expect(page.getByText(/You asked to cancel it on/)).toBeVisible();
      await expect(page.locator("summary", { hasText: "Ask to cancel" })).toHaveCount(0);
    };
    await asRequester(page);
    await ask("E2E It works again.");

    await admin.goto(`/requests/${number}`);
    const band = admin.locator('[data-band="cancel-flag"]');
    await expect(band).toContainText("E2E It works again.");
    await band.locator("summary", { hasText: "Reject" }).click();
    await admin.getByLabel("Why it stays open").fill("E2E The part is already ordered.");
    await admin.getByRole("button", { name: "Keep it open" }).click();
    await expect(band).toHaveCount(0);

    await ask("E2E Really fixed now.");
    await admin.goto(`/requests/${number}`);
    admin.once("dialog", (d) => d.accept());
    await admin.getByRole("button", { name: "Accept and cancel" }).click();
    await expect(admin.locator('[data-band="cancel-flag"]')).toHaveCount(0);
    await admin.goto(`/requests/${number}?tab=history`);
    await expect(admin.getByText("Request to cancel rejected").first()).toBeVisible();
    await expect(admin.getByText("Requester asked to cancel").first()).toBeVisible();
    await expect(admin.getByText("Cancel flag accepted").first()).toBeVisible();
    await admin.goto(`/requests/${number}`);
    await expect(admin.locator("aside").getByLabel("Status", { exact: true }).locator("option:checked")).toHaveText("Canceled");
  } finally {
    await cancelMode("direct");
    await adminCtx.close();
  }
});
