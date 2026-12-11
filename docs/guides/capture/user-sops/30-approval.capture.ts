// A catalog request that needs approval: Meera asks for a laptop, Priya sends it to Suresh, Suresh approves.
// Pictures and the clip for req-04, tech-07, app-01 and app-02.
import { expect, test, type Page } from "@playwright/test";
import { beat, clip, pageAs } from "../helpers";
import { assertClean, crop, G, snap, numberFrom, noError, routeToServiceDesk, warm } from "./sops";

test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 30_000, navigationTimeout: 180_000 });

const SUBJECT = "Laptop for the new sales executive joining in January";
let number = "";

/** The stage card on the request's Approvals tab (never the approver picker, which lists every account). */
function stageCard(page: Page) {
  return page
    .locator("div")
    .filter({ has: page.getByRole("listitem").filter({ hasText: "Suresh Babu" }) })
    .filter({ hasNot: page.locator("select") })
    .first();
}

/** The approval card for our request on the approvals page. */
function card(page: Page) {
  return page.locator("li, article, section, div").filter({ hasText: SUBJECT }).filter({ has: page.getByRole("button", { name: "Submit decision" }) }).last();
}

test("requester asks for a laptop from the catalog", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "requester");
  await warm(page, ["/portal/catalog"]);
  await snap(page, "req-04-catalog");
  await page.getByRole("link", { name: /New laptop/ }).first().click();
  await page.waitForURL(/\/portal\/new\//);
  await noError(page);
  await page.getByLabel("Subject").fill(SUBJECT);
  await page.getByLabel("Which kind of laptop?").selectOption("Standard");
  const needed = new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel("Needed by").fill(needed);
  await page.getByLabel("Monitor").check();
  await page.getByLabel("Docking station").check();
  await page.setViewportSize({ width: 1440, height: 1500 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await snap(page, "req-04-new-laptop-form");
  await page.getByRole("button", { name: "Submit request" }).click();
  await page.waitForURL(/\/portal\/requests\/\d+/);
  number = numberFrom(page.url());
  await page.setViewportSize({ width: 1440, height: 900 });
  await noError(page);
  await snap(page, "req-04-request-received");
  await context.close();
});

test("technician sends the request for approval", async ({ browser }) => {
  number ||= process.env.SOP_APPROVAL ?? "";
  await routeToServiceDesk(browser, number);
  const { page, context } = await pageAs(browser, "tech");
  await page.goto(`/requests/${number}?tab=approvals`);
  await noError(page);
  // Approvers are found by typing a name; the form shows only the people chosen.
  await page.getByRole("combobox", { name: "Stage 1 approvers" }).fill("Suresh");
  await page.getByRole("option").filter({ hasText: "Suresh Babu" }).first().getByRole("button").click();
  const form = page.locator("div").filter({ has: page.getByRole("button", { name: "Send for approval" }) }).filter({ hasText: "Request approval" }).last();
  await crop(page, "tech-07-request-approval-form", form, 12);
  await page.getByRole("button", { name: "Send for approval" }).click();
  await expect(page.getByText("waiting for decisions")).toBeVisible({ timeout: 30_000 });
  await page.goto(`/requests/${number}?tab=approvals`);
  await noError(page);
  const stage = stageCard(page);
  await crop(page, "tech-07-approval-sent", stage, 12);
  await context.close();
});

test("approver sees what waits and approves", async ({ browser }) => {
  number ||= process.env.SOP_APPROVAL ?? "";
  const { page, context } = await pageAs(browser, "approver");
  await warm(page, ["/portal", "/approvals", `/portal/requests/${number}`]);
  await page.goto("/portal");
  await noError(page);
  await snap(page, "app-01-portal-home");
  await page.goto("/approvals");
  await noError(page);
  await expect(card(page)).toBeVisible();
  await snap(page, "app-01-pending-approvals");
  await page.goto(`/portal/requests/${number}`);
  await noError(page);
  await snap(page, "app-01-request-waiting");

  // Reject is shown filled in, but not sent.
  await page.goto("/approvals");
  const c = card(page);
  await c.getByLabel("Decision").selectOption({ label: "Reject" });
  await c.getByLabel("Comment").fill("We already have a spare Standard laptop from the last leaver; please use that one.");
  await crop(page, "app-02-reject-filled", c, 12);
  await context.close();

  const t0 = Date.now();
  await clip(browser, G, "approver", "app-approve-a-request", async (p) => {
    await p.goto("/approvals");
    await beat(p, 1500);
    const k = card(p);
    await k.scrollIntoViewIfNeeded();
    await k.getByLabel("Decision").selectOption({ label: "Approve" });
    await beat(p, 600);
    await k.getByLabel("Comment").pressSequentially("Approved: the role starts on the 5th, please have it ready the week before.", { delay: 25 });
    await beat(p, 600);
    await k.getByRole("button", { name: "Submit decision" }).click();
    await expect(p.getByText(SUBJECT)).toHaveCount(0, { timeout: 30_000 });
    await assertClean(p);
    await beat(p, 2000);
  });
  console.log(`[clip] app-approve-a-request ${Math.round((Date.now() - t0) / 1000)} s`);
});

test("requester sees the request approved", async ({ browser }) => {
  number ||= process.env.SOP_APPROVAL ?? "";
  const { page, context } = await pageAs(browser, "tech");
  await page.goto(`/requests/${number}?tab=approvals`);
  await noError(page);
  const stage = stageCard(page);
  await crop(page, "app-02-approved-on-request", stage, 12);
  await context.close();
});
