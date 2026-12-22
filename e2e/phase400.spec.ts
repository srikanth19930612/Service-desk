// Phase 400: a technician who cannot resolve a request escalates it from the console request page,
// picking who it goes to; that technician sees it in the bell and on the request page and marks it
// handled. The requester gets no badge and no entry in their Escalation tab.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn, tick } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asRequester = (page: Page) => signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
const asTech = (page: Page) => signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);

test("a technician escalates to a technician they pick, who marks it handled; the requester's portal stays quiet", async ({ page, browser }) => {
  // Three people and many pages: longer than the default on a cold dev server.
  test.setTimeout(180_000);
  const subject = `E2E P400 Server will not boot ${Date.now()}`;
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await asAdmin(admin);
  try {
    await admin.goto("/requests/new");
    await admin.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
    await admin.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
    await admin.getByLabel("Subject *").fill(subject);
    await admin.getByRole("button", { name: "Create request" }).click();
    await expect(admin.getByRole("heading", { level: 1, name: subject })).toBeVisible();
    const number = admin.url().split("/").pop()!;

    // Escalate, from the request page's actions: a reason, and who else it goes to.
    const escalate = admin.locator("[data-escalate]");
    await escalate.locator("summary").click();
    await expect(escalate).toContainText("The requester is not notified.");
    await escalate.getByLabel("Why are you escalating it?").fill("E2E Needs someone who knows the RAID controller.");
    await tick(escalate, "Also send to", "E2E Tech");
    await escalate.getByRole("button", { name: "Escalate" }).click();
    const band = admin.locator('[data-band="escalation"]');
    await expect(band).toContainText("(technician)");
    await expect(band).toContainText("E2E Needs someone who knows the RAID controller.");
    await expect(band).toContainText("E2E Tech");
    // One at a time: no Escalate action while it is open.
    await expect(admin.locator("[data-escalate]")).toHaveCount(0);

    // The requester sees no badge, no entry, and why they cannot escalate just now.
    await asRequester(page);
    await page.goto(`/portal/requests/${number}?tab=escalation`);
    const tab = page.locator("[data-escalation-tab]");
    await expect(tab).toContainText("The service desk has already escalated this request.");
    await expect(tab.locator("[data-escalation]")).toHaveCount(0);
    await expect(tab.getByLabel("Why are you escalating it?")).toHaveCount(0);
    await expect(page.locator("[data-escalation-badge]")).toHaveCount(0);
    await expect(page.getByText("RAID controller")).toHaveCount(0);

    // The technician picked hears of it in the bell, and marks it handled on the request page.
    const techCtx = await browser.newContext();
    const tech = await techCtx.newPage();
    await asTech(tech);
    await tech.goto("/notifications");
    await expect(tech.getByText(subject, { exact: false }).first()).toBeVisible();
    await tech.goto(`/requests/${number}`);
    const techBand = tech.locator('[data-band="escalation"]');
    await expect(techBand).toContainText("E2E Needs someone who knows the RAID controller.");
    await techBand.locator("summary", { hasText: "Mark handled" }).click();
    await techBand.getByLabel("Note (optional)", { exact: true }).fill("E2E Reseated the controller; it boots.");
    await techBand.getByRole("button", { name: "Mark handled" }).click();
    await expect(tech.locator('[data-band="escalation"]')).toHaveCount(0);
    await tech.goto(`/requests/${number}?tab=history`);
    await expect(tech.getByText("Escalated by a technician").first()).toBeVisible();
    await expect(tech.getByText("E2E Reseated the controller; it boots.").first()).toBeVisible();
    await techCtx.close();

    // Handled: the requester may escalate themselves again, and still reads nothing of it.
    await page.goto(`/portal/requests/${number}?tab=escalation`);
    await expect(tab.getByLabel("Why are you escalating it?")).toBeVisible();
    await expect(tab.locator("[data-escalation]")).toHaveCount(0);
    await expect(page.getByText("Reseated the controller")).toHaveCount(0);
  } finally {
    await adminCtx.close();
  }
});
