// Phase 350: "Stage sign-off needed". A change sent back to Submission waits on its change approver again;
// the Submission status mails nobody in that role, so the approver gets a mail of its own. Here: an admin
// sends the change back from its page, the approver's bell shows the notice and opens the change, and the
// mail's Sign off button opens My approvals on the sign-off, which is given only from the page. The rule
// is listed under Setup > Notification rules for changes and releases.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { openMenuItem, signIn } from "./helpers";

function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p350", ...args], { encoding: "utf8", shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P350 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}
const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("a change sent back to Submission asks its approver: the bell opens the change, Sign off opens the sign-off", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const m = task<{ tag: string; change: number; title: string }>("make");
  try {
    await asAdmin(page);
    await page.goto(`/changes/${m.change}`);
    await openMenuItem(page, "send-back");
    await page.getByLabel("Send back to").selectOption("submission");
    await page.getByLabel("Reason", { exact: true }).fill("Name the rollback owner.");
    await page.getByRole("button", { name: "Send back" }).click();
    await expect(page.locator("[aria-current=step]")).toHaveText("Submission");

    const ctx = await browser.newContext();
    const tech = await ctx.newPage();
    await signIn(tech, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
    await tech.goto("/notifications");
    const notice = tech.getByRole("button", { name: new RegExp(`Sign-off needed: Submission stage of ${m.title}`) }).first();
    await expect(notice).toBeVisible();
    await notice.click();
    await expect(tech).toHaveURL(new RegExp(`/changes/${m.change}$`));

    // The mail's Sign off button: My approvals with the sign-off first; nothing given by opening it.
    const { path } = task<{ path: string | null }>("link", String(m.change));
    expect(path).toBe(`/approvals?change=${m.change}`);
    await tech.goto(path!);
    await expect(tech.getByRole("status")).toContainText("press Sign off stage; nothing is recorded until you do.");
    const card = tech.locator('[role="status"] + [data-from-email]');
    await expect(card).toContainText(m.title);
    await expect(card).toContainText("Sign-off of the Submission stage");
    expect(task<{ signed: boolean }>("signed", String(m.change)).signed).toBe(false);
    await card.getByRole("button", { name: "Sign off stage" }).click();
    await expect.poll(() => task<{ signed: boolean }>("signed", String(m.change)).signed, { timeout: 20_000 }).toBe(true);
    await ctx.close();
  } finally {
    task("off", m.tag);
  }
});

test("Setup lists the rule for changes and releases, with the stage it waits on", async ({ page }) => {
  test.setTimeout(120_000);
  await asAdmin(page);
  for (const kind of ["change", "release"] as const) {
    await page.goto(`/admin/notifications?module=${kind}`);
    await page.getByRole("link", { name: "Stage sign-off needed", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Stage sign-off needed" })).toBeVisible();
    await expect(page.getByText(`{{${kind}.stage}}`, { exact: true })).toBeVisible();
    await expect(page.getByText("The stage waiting for a sign-off")).toBeVisible();
  }
});
