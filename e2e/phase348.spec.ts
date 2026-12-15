// Phase 348: a problem approval email's Approve and Reject buttons open My approvals with that
// problem's approval at the top of the page and the decision chosen, as Phase 343 does for requests.
// The approver signs in and confirms; opening the link records nothing, and anyone else who opens
// it learns nothing about the problem.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_OTHER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

/** Runs the p348 database task and returns what it printed after "P348 ". */
function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p348", ...args], { encoding: "utf8", shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P348 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}
const statusOf = (n: number) => task<{ status: string | null }>("read", String(n)).status;

test("a problem's Reject button leads through sign-in to its approval at the top, and nothing is recorded until the approver confirms", async ({ page }) => {
  test.setTimeout(120_000);
  const p = task<{ number: number; title: string }>("make");
  try {
    await page.goto(`/approvals?problem=${p.number}&decision=reject`);
    await expect(page).toHaveURL(/\/login\?next=/);
    await page.getByLabel("Email").fill(E2E_TECH_EMAIL);
    await page.getByLabel("Password").fill(process.env.E2E_TECH_PASSWORD!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(new RegExp(`/approvals\\?problem=${p.number}&decision=reject$`));

    await expect(page.getByRole("status")).toContainText("from your email to reject it");
    // The problem's card comes straight after the notice, ahead of the release approval that also
    // waits on the technician (releases are listed before problems otherwise).
    await expect(page.getByText(`E2E P348 ${p.title.split(" ")[2]} release`)).toBeVisible();
    const card = page.locator('[role="status"] + [data-from-email]');
    await expect(card).toContainText(p.title);
    await expect(card.getByLabel("Decision")).toHaveValue("REJECTED");
    expect(statusOf(p.number)).toBe("PENDING");

    await card.getByLabel("Comment").fill("Fix the driver first");
    await card.getByRole("button", { name: "Submit decision" }).click();
    await expect.poll(() => statusOf(p.number), { timeout: 20_000 }).toBe("REJECTED");
  } finally {
    task("off", String(p.number));
  }
});

test("someone who is not the approver opens a problem's link and learns nothing about it", async ({ page }) => {
  test.setTimeout(120_000);
  const p = task<{ number: number; title: string }>("make");
  try {
    await signIn(page, E2E_OTHER_EMAIL, process.env.E2E_OTHER_PASSWORD!);
    await page.goto(`/approvals?problem=${p.number}&decision=approve`);
    await expect(page.getByRole("status")).toHaveText(`Problem ${p.number} has nothing waiting for your decision. It may already be decided, or the approval was not sent to you.`);
    await expect(page.locator("[data-from-email]")).toHaveCount(0);
    expect(await page.content()).not.toContain(p.title);
    expect(statusOf(p.number)).toBe("PENDING");
  } finally {
    task("off", String(p.number));
  }
});
