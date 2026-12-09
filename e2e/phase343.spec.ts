// Phase 343: the approval email's Approve and Reject buttons open My approvals with that request's
// approval first and the decision chosen. The approver signs in and confirms; opening the link
// records nothing, and anyone else who opens it learns nothing about the request.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_OTHER_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

/** Runs the p343 database task and returns what it printed after "P343 ". */
function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p343", ...args], { encoding: "utf8", shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P343 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}
const statusOf = (n: number) => task<{ status: string | null }>("read", String(n)).status;

test("the Reject button leads through sign-in to the approval, and nothing is recorded until the approver confirms", async ({ page }) => {
  test.setTimeout(120_000);
  const r = task<{ number: number; subject: string }>("make");
  try {
    // Signed out, the link goes to sign-in and keeps where it was going.
    await page.goto(`/approvals?request=${r.number}&decision=reject`);
    await expect(page).toHaveURL(/\/login\?next=/);
    await page.getByLabel("Email").fill(E2E_OTHER_EMAIL);
    await page.getByLabel("Password").fill(process.env.E2E_OTHER_PASSWORD!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(new RegExp(`/approvals\\?request=${r.number}&decision=reject$`));

    await expect(page.getByRole("status")).toContainText("from your email to reject it");
    const card = page.locator("[data-from-email]");
    await expect(card).toContainText(r.subject);
    await expect(card.getByLabel("Decision")).toHaveValue("REJECTED");
    // Opening the link (as a mail scanner would) decided nothing.
    expect(statusOf(r.number)).toBe("PENDING");

    await card.getByLabel("Comment").fill("Not in this year's budget");
    await card.getByRole("button", { name: "Submit decision" }).click();
    await expect.poll(() => statusOf(r.number), { timeout: 20_000 }).toBe("REJECTED");
  } finally {
    task("off", String(r.number));
  }
});

test("someone who is not the approver opens the link and learns nothing about the request", async ({ page }) => {
  test.setTimeout(120_000);
  const r = task<{ number: number; subject: string }>("make");
  try {
    await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await page.goto(`/approvals?request=${r.number}&decision=approve`);
    await expect(page.getByRole("status")).toHaveText(`Request ${r.number} has nothing waiting for your decision. It may already be decided, or the approval was not sent to you.`);
    await expect(page.locator("[data-from-email]")).toHaveCount(0);
    expect(await page.content()).not.toContain(r.subject);
    expect(statusOf(r.number)).toBe("PENDING");
  } finally {
    task("off", String(r.number));
  }
});
