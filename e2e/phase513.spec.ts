// Phase 513: the Automation manager, as an administrator uses it: everything off at first, nobody to
// tell until Management is chosen, what would go out said before it is on, the mail to look at, a
// switch, and the list of what was sent. A technician without the right has no menu entry and no page.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const run = randomBytes(4).toString("hex");
const fits = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("management is chosen, an automation is looked at, switched on and off", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p513", run], { env: process.env, shell: true, encoding: "utf8" });
  const made = JSON.parse(out.split("\n").find((l) => l.startsWith("P513 "))!.slice(5));
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/");
  await page.getByRole("link", { name: "Automation", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Automation manager", level: 1 })).toBeVisible();

  // Nothing is on, and an escalation cannot go to a Management of nobody.
  await expect(page.locator('[data-automation][data-on="yes"]')).toHaveCount(0);
  const escalation = page.locator('[data-automation="escalation.raised"]');
  await expect(escalation).toContainText("From the first escalation, at once, with the whole conversation");
  await escalation.getByRole("switch").click();
  await expect(escalation.getByRole("alert")).toContainText("The Management list is empty.");

  await page.getByRole("combobox", { name: "People in Management" }).fill(E2E_ADMIN_EMAIL);
  await page.getByRole("option").filter({ hasText: E2E_ADMIN_EMAIL }).getByRole("button").click();
  await page.getByRole("button", { name: "Save the list" }).click();
  await expect(page.locator("[data-management] summary")).toContainText(made.owner);

  // Contracts about to end: how many mails to whom, before anything is on.
  await page.locator('[data-automation="contract.ending"]').getByRole("link").click();
  const editor = page.locator('[data-editor="contract.ending"]');
  await expect(editor.locator("[data-preview]")).toContainText(/First mail: .*Today it would be 1 mail to /);
  await expect(editor.locator("[data-preview]")).toContainText(made.owner);
  // With every step taken away there is nothing to look at, and it is not saved.
  for (const days of ["90 days", "60 days", "30 days", "7 days"]) await editor.getByText(days, { exact: true }).click();
  await expect(editor).toContainText("Choose the settings above to see what would be sent.");
  await editor.getByRole("button", { name: "Save and switch on" }).click();
  await expect(editor.getByText("Choose at least one.")).toBeVisible();
  await editor.getByText("30 days", { exact: true }).click();
  await expect(editor.locator("[data-preview]")).toContainText("Today it would be 1 mail");

  await editor.getByRole("button", { name: "See the mail" }).click();
  const mail = page.getByRole("dialog", { name: "The mail" });
  await expect(mail).toContainText("about to end");
  for (const n of [1, 2]) await expect(mail.frameLocator("iframe").getByText(`E2E P513 ${run} contract ${n}`)).toBeVisible();
  await mail.getByRole("button", { name: "Close" }).click();
  await editor.getByRole("button", { name: "Send me a test" }).click();
  await expect(editor.getByRole("status")).toContainText(`Test mail sent to ${E2E_ADMIN_EMAIL}. Nobody else gets it.`);

  await editor.getByRole("button", { name: "Save and switch on" }).click();
  await expect(page.getByText("Saved and switched on.")).toBeVisible();
  const contracts = page.locator('[data-automation="contract.ending"]');
  await expect(contracts).toHaveAttribute("data-on", "yes");
  await expect(contracts).toContainText("AMC, CMC and O&M contracts, 30 days before, in one list at 09:00");
  // From the list: off, and the escalation on.
  await contracts.getByRole("switch").click();
  await expect(contracts).toHaveAttribute("data-on", "no");
  await escalation.getByRole("switch").click();
  await expect(escalation).toHaveAttribute("data-on", "yes");
  // Management cannot be emptied under an automation that speaks to nobody else.
  await page.goto("/automation");
  await page.locator("[data-management] summary").click();
  await page.getByRole("button", { name: `Remove ${made.owner}` }).click();
  await page.getByRole("button", { name: "Save the list" }).click();
  await expect(page.locator("[data-management]")).toContainText("Automations that are on go to Management only.");

  // What was sent: when, which, to whom and about what.
  await page.goto("/automation/log");
  const sent = page.getByRole("row").filter({ hasText: `E2E P513 ${run}` });
  await expect(sent).toContainText(made.owner);
  await sent.getByText("2 lines in 1 mail").click();
  await expect(sent.getByText(`E2E P513 ${run} contract 1: 5 days`)).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/automation", "/automation?new=contract.ended", "/automation/log"]) {
    await page.goto(path);
    await fits(page);
  }

  const other = await (await browser.newContext()).newPage();
  await signIn(other, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await other.goto("/");
  await expect(other.getByRole("link", { name: "Automation", exact: true })).toHaveCount(0);
  for (const path of ["/automation", "/automation/log"]) {
    await other.goto(path);
    await expect(other).toHaveURL(/\/forbidden/);
  }
  await other.context().close();
});
