// Phase 349: the buttons in the mails that reach CAB voters and stage sign-off approvers open My
// approvals with that change's CAB vote, or that release's sign-off, right under the page's notice,
// ahead of other approvals waiting on the same person. Opening the link records nothing.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

type Made = { tag: string; change: number; changeTitle: string; release: number; releaseTitle: string };

/** Runs the p349 database task and returns what it printed after "P349 ". */
function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p349", ...args], { encoding: "utf8", shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P349 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}
const voteOf = (n: number) => task<{ decision: string | null }>("vote", String(n)).decision;
const signed = (n: number) => task<{ signed: boolean }>("signed", String(n)).signed;

test("a CAB vote's Reject button opens the vote first, Reject chosen, ahead of another change's approval; nothing is recorded until Submit", async ({ page }) => {
  test.setTimeout(120_000);
  const m = task<Made>("make");
  try {
    await signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
    await page.goto(`/approvals?change=${m.change}&decision=reject`);
    await expect(page.getByRole("status")).toContainText("from your email to reject it. Check it below and press Submit decision;");
    // The other change's approval waits on them too, but the vote's card comes straight after the notice.
    await expect(page.getByText(`E2E P349 ${m.tag} other change`)).toBeVisible();
    const card = page.locator('[role="status"] + [data-from-email]');
    await expect(card).toContainText(m.changeTitle);
    await expect(card).toContainText("CAB decision (E2E P349 CAB)");
    await expect(card.getByLabel("Decision")).toHaveValue("REJECTED");
    await expect(page.locator("[data-from-email]")).toHaveCount(1);
    expect(voteOf(m.change)).toBe("PENDING");

    await card.getByLabel("Comment").fill("The backout plan is missing");
    await card.getByRole("button", { name: "Submit decision" }).click();
    await expect.poll(() => voteOf(m.change), { timeout: 20_000 }).toBe("REJECTED");
  } finally {
    task("off", m.tag);
  }
});

test("a release's Sign off button opens its stage sign-off first, ahead of a CAB vote; it is signed off only from the page", async ({ page }) => {
  test.setTimeout(120_000);
  const m = task<Made>("make");
  try {
    await signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
    await page.goto(`/approvals?release=${m.release}`);
    // A sign-off takes no decision: the notice names its own button.
    await expect(page.getByRole("status")).toHaveText(new RegExp(`^You opened \\S*${m.release} from your email\\. Check it below and press Sign off stage; nothing is recorded until you do\\.$`));
    const card = page.locator('[role="status"] + [data-from-email]');
    await expect(card).toContainText(m.releaseTitle);
    await expect(card).toContainText("Sign-off of the Development stage");
    // The CAB vote waiting on them is still listed, below it and not focused.
    await expect(page.getByText(m.changeTitle)).toBeVisible();
    await expect(page.locator("[data-from-email]")).toHaveCount(1);
    expect(signed(m.release)).toBe(false);

    await card.getByRole("button", { name: "Sign off stage" }).click();
    await expect.poll(() => signed(m.release), { timeout: 20_000 }).toBe(true);
  } finally {
    task("off", m.tag);
  }
});
