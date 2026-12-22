// Phase 399: a requester escalates their own open request from the portal's Escalation tab; the
// escalation contact sees it in the bell and on the request page, marks it handled, and the
// requester reads how it ended and may escalate again.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn, tick } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asRequester = (page: Page) => signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
const asTech = (page: Page) => signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);

test("a requester escalates; the escalation contact is told, marks it handled, and the requester sees it", async ({ page, browser }) => {
  // Three people, a settings change and many pages: longer than the default on a cold dev server.
  test.setTimeout(180_000);
  const subject = `E2E P399 Laptop still slow ${Date.now()}`;
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await asAdmin(admin);
  const contact = async (on: boolean) => {
    await admin.goto("/admin/portal-settings");
    const settings = admin.locator("[data-escalation-settings]");
    await expect(settings.getByLabel("Requesters can escalate their open requests, giving a reason")).toBeChecked();
    const box = settings.getByRole("group", { name: "Escalation contacts", exact: true }).getByRole("checkbox", { name: "E2E Tech" });
    if (on) await tick(settings, "Escalation contacts", "E2E Tech");
    else await box.uncheck();
    await admin.getByRole("button", { name: "Save" }).first().click();
    await expect(admin.getByText("Settings saved.").first()).toBeVisible();
  };
  await contact(true);
  try {
    await admin.goto("/requests/new");
    await admin.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
    await admin.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
    await admin.getByLabel("Subject *").fill(subject);
    await admin.getByRole("button", { name: "Create request" }).click();
    await expect(admin.getByRole("heading", { level: 1, name: subject })).toBeVisible();
    const number = admin.url().split("/").pop()!;

    // The requester escalates from the request page: the action leads to the Escalation tab.
    await asRequester(page);
    await page.goto(`/portal/requests/${number}`);
    await expect(page.getByRole("link", { name: "Escalation", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Escalate", exact: true }).click();
    await expect(page).toHaveURL(/tab=escalation/);
    const tab = page.locator("[data-escalation-tab]");
    await expect(tab).toContainText("It goes to E2E Tech.");
    await tab.getByLabel("Why are you escalating it?").fill("E2E Nobody has looked at it for three days.");
    await tab.getByRole("button", { name: "Escalate request" }).click();
    const open = tab.locator('[data-escalation="open"]');
    await expect(open).toContainText("Escalated by you on");
    await expect(open).toContainText("Reason: E2E Nobody has looked at it for three days.");
    await expect(open).toContainText("Sent to E2E Tech.");
    // One at a time: no form and no Escalate action while it is open; the header says so.
    await page.reload();
    await expect(tab.getByLabel("Why are you escalating it?")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Escalate", exact: true })).toHaveCount(0);
    await expect(page.locator("[data-escalation-badge]")).toContainText("Escalated by you on");

    // The contact hears of it in the bell, and sees it on the request page.
    const techCtx = await browser.newContext();
    const tech = await techCtx.newPage();
    await asTech(tech);
    await tech.goto("/notifications");
    await expect(tech.getByText(`Escalated by E2E Requester: ${subject}`, { exact: false }).first()).toBeVisible();
    await tech.goto(`/requests/${number}`);
    const band = tech.locator('[data-band="escalation"]');
    await expect(band).toContainText("Escalated by E2E Requester");
    await expect(band).toContainText("E2E Nobody has looked at it for three days.");
    await expect(band).toContainText("sent to E2E Tech");
    await band.locator("summary", { hasText: "Mark handled" }).click();
    await band.getByLabel(/^Note \(optional; the requester sees it/).fill("E2E Called the requester; a new laptop is on its way.");
    await band.getByRole("button", { name: "Mark handled" }).click();
    await expect(tech.locator('[data-band="escalation"]')).toHaveCount(0);
    await tech.goto(`/requests/${number}?tab=history`);
    await expect(tech.getByText("Escalated by the requester").first()).toBeVisible();
    await expect(tech.getByText("Sent to E2E Tech").first()).toBeVisible();
    await expect(tech.getByText("Escalation handled").first()).toBeVisible();
    await techCtx.close();

    // The requester reads how it ended, and may escalate again.
    await page.goto(`/portal/requests/${number}?tab=escalation`);
    const handled = tab.locator('[data-escalation="handled"]');
    await expect(handled).toContainText("Handled by E2E Tech on");
    await expect(handled).toContainText("E2E Called the requester; a new laptop is on its way.");
    await expect(tab.getByLabel("Why are you escalating it?")).toBeVisible();
    await expect(page.locator("[data-escalation-badge]")).toHaveCount(0);
  } finally {
    await contact(false);
    await adminCtx.close();
  }
});
