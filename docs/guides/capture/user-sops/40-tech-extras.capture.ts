// The technician's other daily work: views, assigning, an SLA breach, linking requests, closing, and a reopen.
// Pictures for tech-01, tech-02, tech-08, tech-09, tech-11 and the reopen half of req-07.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { pageAs } from "../helpers";
import { assertClean, crop, snap, numberFrom, noError, routeToServiceDesk, typeRich, warm } from "./sops";

test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 30_000, navigationTimeout: 180_000 });

const MAIN = "Shared drive H: is read-only since this morning";
const RELATED = "Cannot save files to the shared drive";
let main = "";
let related = "";

/** Names that must never show in a picture. */
async function clean(page: Page) {
  await assertClean(page);
}

async function raise(browser: Browser, who: "requester" | "approver", subject: string, description: string) {
  const { page, context } = await pageAs(browser, who);
  await page.goto("/portal", { timeout: 180_000 });
  await page.getByRole("link", { name: /Report an issue/ }).first().click();
  await page.waitForURL(/\/portal\/new\//);
  await page.getByLabel("Subject").fill(subject);
  await typeRich(page, "Description", description);
  await page.getByRole("button", { name: "Submit request" }).click();
  await page.waitForURL(/\/portal\/requests\/\d+/);
  const n = numberFrom(page.url());
  await context.close();
  return n;
}

test("two related reports reach the desk", async ({ browser }) => {
  main = await raise(browser, "requester", MAIN, "Since about 9 am every file on H: opens as read-only. I cannot save the March payroll sheet.");
  related = await raise(browser, "approver", RELATED, "Excel says the file on the shared drive is locked for editing. This started this morning.");
  await routeToServiceDesk(browser, main);
  await routeToServiceDesk(browser, related);
});

test("request list, views and assigning", async ({ browser }) => {
  main ||= process.env.SOP_MAIN ?? "";
  const { page, context } = await pageAs(browser, "tech");
  await warm(page, ["/requests?view=open", `/requests/${main}`]);
  await page.goto("/requests?view=open");
  await noError(page);
  await clean(page);
  await snap(page, "tech-01-request-list");
  // The views menu is the <details> that holds the "Search views" box; its summary is the list title.
  const views = page.locator("details").filter({ has: page.getByLabel("Search views") }).first();
  await views.locator("summary").first().click();
  await expect(page.getByLabel("Search views")).toBeVisible();
  const menu = views.locator("summary + *").first();
  await crop(page, "tech-01-views-menu", menu, 6);
  await views.locator("summary").first().click();
  await page.goto(`/requests?view=all&q=${encodeURIComponent("shared drive")}`);
  await noError(page);
  await clean(page);
  await snap(page, "tech-01-search-in-list");

  await page.goto(`/requests/${main}`);
  await noError(page);
  const assignSummary = page.locator("summary", { hasText: /^Assign$/ }).first();
  await assignSummary.click();
  const assign = page.locator("details").filter({ has: assignSummary }).first();
  await assign.locator("#assign-technician").selectOption({ label: "Priya Nair" });
  await crop(page, "tech-02-assign", assign.locator("summary + div").first(), 6);
  await assign.getByRole("button", { name: "Assign", exact: true }).click();
  // Post-condition: the side panel's Technician now reads Priya Nair.
  await expect
    .poll(
      async () => {
        await page.goto(`/requests/${main}`);
        return page.locator("select[aria-label='Technician']").first().evaluate((s: HTMLSelectElement) => s.selectedOptions[0]?.textContent ?? "");
      },
      { timeout: 60_000, intervals: [2_000] },
    )
    .toContain("Priya Nair");
  await context.close();
});

test("an SLA breach shows as overdue", async ({ browser }) => {
  main ||= process.env.SOP_MAIN ?? "";
  const { page, context } = await pageAs(browser, "tech");
  await page.goto(`/requests/${main}/edit`, { timeout: 180_000 });
  await noError(page);
  const due = page.getByLabel(/Due by date/);
  const past = new Date(Date.now() - 3 * 3_600_000);
  const local = new Date(past.getTime() - past.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  await due.fill(local);
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL((u) => !u.pathname.endsWith("/edit"), { timeout: 60_000 });
  await page.goto(`/requests/${main}`);
  await noError(page);
  await expect(page.getByText("Overdue").first()).toBeVisible();
  await snap(page, "tech-11-overdue-request");
  await page.goto(`/requests?view=overdue&q=${encodeURIComponent("shared drive")}`);
  await noError(page);
  await clean(page);
  await snap(page, "tech-11-overdue-view");
  await context.close();
});

test("link the related request and see the problem card", async ({ browser }) => {
  main ||= process.env.SOP_MAIN ?? "";
  related ||= process.env.SOP_RELATED ?? "";
  const { page, context } = await pageAs(browser, "tech");
  await page.goto(`/requests/${main}`);
  await noError(page);
  const summary = page.locator('summary[aria-label="Attach linked requests"]');
  await summary.click();
  const pop = page.locator("details").filter({ has: summary }).first();
  await pop.getByLabel("Request numbers").fill(related);
  await pop.getByLabel(/Comment/).fill("Same shared drive, same morning.");
  // The form opens to the left of its Attach link, outside the <details> box: crop the form itself.
  await crop(page, "tech-08-link-requests", pop.locator("form").first(), 8);
  await pop.getByRole("button", { name: "Link requests" }).click();
  await expect(page.getByRole("list", { name: "Linked requests" })).toContainText(RELATED, { timeout: 30_000 });
  await page.goto(`/requests/${main}`);
  await crop(page, "tech-08-linked", page.getByRole("list", { name: "Linked requests" }).locator("xpath=../.."), 8);

  await page.goto(`/requests/${main}?tab=details`);
  await noError(page);
  const problem = page.locator("div").filter({ has: page.getByRole("heading", { name: "Problem", exact: true }) }).last();
  await crop(page, "tech-08-problem-card", problem, 6);
  await context.close();
});

test("close dialog, then resolve, and the requester reopens", async ({ browser }) => {
  main ||= process.env.SOP_MAIN ?? "";
  const { page, context } = await pageAs(browser, "tech");
  await page.goto(`/requests/${main}`);
  await noError(page);
  // Reply and note composers, typed but not sent.
  await page.goto(`/requests/${main}?compose=reply#composer`);
  await typeRich(page, "Message", "Hello Meera, we are looking at the shared drive now and will update you within the hour.");
  await crop(page, "tech-03-reply-composer", page.locator("#composer"));
  await page.goto(`/requests/${main}?compose=note#composer`);
  await typeRich(page, "Message", "File server shows stale locks on the HR share; clearing them after 1 pm.");
  await crop(page, "tech-03-note-composer", page.locator("#composer"));
  await page.goto(`/requests/${main}`);

  const closeSummary = page.locator("summary", { hasText: /^Close$/ }).first();
  await closeSummary.click();
  const closeDetails = page.locator("details").filter({ has: closeSummary }).first();
  await expect(closeDetails.getByLabel("Closure code")).toBeVisible();
  await crop(page, "tech-09-close-dialog", closeDetails.locator("summary + div").first(), 6);
  await closeSummary.click();

  await page.goto(`/requests/${main}?tab=details`);
  const form = page.locator("form").filter({ has: page.locator('select[name="resolutionStatusId"]') }).first();
  await typeRich(page, "Resolution", "Cleared the stale file locks on the file server and reset the share permissions for the HR group. Files on H: save normally again.");
  await form.locator('select[name="resolutionStatusId"]').selectOption({ label: "Resolved" });
  await form.locator('select[name="closureCodeId"]').selectOption({ label: "Fixed" });
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("Save this resolution as a solution")).toBeVisible({ timeout: 30_000 });
  await context.close();

  const me = await pageAs(browser, "requester");
  await me.page.goto(`/portal/requests/${main}`);
  await noError(me.page);
  const band = me.page
    .locator("div, section")
    .filter({ hasText: "We think this is fixed." })
    .filter({ has: me.page.getByRole("button", { name: "Yes, it is fixed" }) })
    .last();
  await crop(me.page, "req-07-we-think-it-is-fixed", band, 10);
  const reopenSummary = me.page.locator("summary", { hasText: /^Reopen$/ }).first();
  await reopenSummary.click();
  const reopen = me.page.locator("details").filter({ has: reopenSummary }).first();
  await reopen.getByLabel("What is still wrong?").fill("The payroll folder on H: is still read-only for me.");
  await crop(me.page, "req-07-reopen", reopen.locator("summary + div").first(), 6);
  await reopen.getByRole("button", { name: "Reopen request" }).click();
  await expect(me.page.getByRole("button", { name: "Yes, it is fixed" })).toHaveCount(0, { timeout: 30_000 });
  await me.page.goto(`/portal/requests/${main}`);
  await noError(me.page);
  // A taller window, so the status and the reopen reason at the foot of the conversation both show.
  await me.page.setViewportSize({ width: 1440, height: 1120 });
  await snap(me.page, "req-07-reopened");
  await me.context.close();
});
