// Phase 447: escalating hands the request to the manager above, on the request page; that manager passes
// it to their own manager the same way, and at the top there is nobody left to pass it to. The requester's
// portal shows nothing of it. An SLA level can be set to the technician's manager in Setup.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const run = (mode: string) => execFileSync("node", ["node_modules/tsx/dist/cli.mjs", "e2e/db-tasks.ts", "p447", mode], { encoding: "utf8" });
const shot = async (page: Page, name: string) => {
  if (process.env.P447_SHOTS) await page.screenshot({ path: `${process.env.P447_SHOTS}/${name}.png` });
};
let number = "";

test.beforeAll(() => {
  number = /P447 (\d+)/.exec(run("make"))![1];
});
test.afterAll(() => {
  run("off");
});

test("a request goes from the technician to their manager, and on to that manager's manager", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await page.goto(`/requests/${number}`);
  const escalate = page.locator("[data-escalate]");
  await escalate.locator("summary").click();
  await expect(escalate).toContainText("It goes to E2E Admin");
  await expect(escalate).toContainText("They get the whole conversation by email.");
  await expect(escalate).toContainText("The request is assigned to E2E Admin.");
  await escalate.getByLabel("Why are you escalating it?").fill("The printer needs a part I cannot order.");
  await shot(page, "1-escalate");
  await escalate.getByRole("button", { name: "Escalate" }).click();
  // The technician may open only their own requests: back to the list, told where it went.
  await page.waitForURL(/\/requests\?escalated=/);
  await expect(page.locator("[data-escalated-away]")).toContainText(`Request ${number} is escalated and now with the manager.`);
  await shot(page, "1b-list");

  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto(`/requests/${number}`);
  const up = admin.locator("[data-pass-up]");
  await up.locator("summary").click();
  await expect(up).toContainText("E2E P447 Head is the next manager up");
  await up.getByLabel("Why does it go further up?").fill("Over my limit: please approve the part.");
  await shot(admin, "2-next-manager");
  await up.getByRole("button", { name: "Escalate" }).click();
  await expect(admin.locator('[data-band="escalation"]')).toContainText("sent to E2E P447 Head and E2E Admin");
  // The top: nobody left to pass it to.
  await expect(up).toHaveCount(0);
  await admin.goto(`/requests/${number}?tab=history`);
  await expect(admin.getByText("Escalated to the next manager").first()).toBeVisible();
  await expect(admin.getByText("Sent to E2E P447 Head").first()).toBeVisible();
  await shot(admin, "3-history");
  await ctx.close();

  const portalCtx = await browser.newContext();
  const portal = await portalCtx.newPage();
  await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await portal.goto(`/portal/requests/${number}?tab=history`);
  await expect(portal.getByRole("heading", { level: 1 })).toContainText("E2E P447 printer");
  await expect(portal.getByText("Over my limit")).toHaveCount(0);
  await expect(portal.getByText("cannot order")).toHaveCount(0);
  await portalCtx.close();
});

test("Setup: the transfer can be switched off, and an SLA level can go to the technician's manager", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/portal-settings");
  const box = page.locator("[data-escalation-settings]");
  const transfer = box.getByLabel("Assign the request to that manager too");
  await expect(transfer).toBeChecked();
  await shot(page, "4-setup");
  const save = page.locator("form").filter({ has: box }).getByRole("button", { name: "Save" }).first();
  for (const on of [false, true]) {
    await transfer.setChecked(on);
    await save.click();
    await expect(page.locator("form").filter({ has: box }).getByRole("status").first()).toBeVisible();
    await page.reload();
    await expect(transfer).toBeChecked({ checked: on });
  }

  const name = `E2E P447 SLA ${Date.now()}`;
  await page.goto("/admin/slas/new");
  await page.getByLabel("Name").first().fill(name);
  const level = page.locator("details").filter({ hasText: "Resolution escalation level 1" });
  await level.locator("summary").click();
  await level.getByLabel("Enabled").check();
  await level.getByLabel("Reassign to").selectOption({ label: "The technician's manager (then the next one up)" });
  await page.getByLabel("Active", { exact: true }).uncheck();
  await shot(page, "5-sla");
  await page.locator("form").filter({ has: level }).getByRole("button", { name: /Save|Create/ }).click();
  await page.waitForURL(/\/admin\/slas\?/);
  await page.getByRole("link", { name }).first().click();
  await expect(level.getByLabel("Reassign to")).toHaveValue("manager");
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: /Delete/ }).first().click();
  await page.waitForURL(/\/admin\/slas(\?|$)/);
});