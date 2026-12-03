import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 331: the requester's edit page in the portal carried the time of the request's newest
// history entry in a hidden field, readable in the page source. It is now sealed: the page source
// holds no time. (Phase 328's spec shows the sealed mark still refusing a stale save.)
// Global setup removes "E2E " records.

async function setEditOwn(admin: Page, value: "both" | "none") {
  await admin.goto("/admin/portal-settings");
  await admin.getByLabel("Requesters edit their open requests").selectOption(value);
  await admin.getByRole("button", { name: "Save" }).first().click();
  await expect(admin.getByText("Settings saved.").first()).toBeVisible();
}

test("the portal's edit page does not show when the request last changed", async ({ browser, page }) => {
  test.setTimeout(180_000);
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await setEditOwn(admin, "both");
  try {
    const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "stale-answers"], { encoding: "utf8", shell: true });
    const number = /P328 (\d+)/.exec(out)![1];

    await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await page.goto(`/portal/requests/${number}/edit`);
    const mark = await page.locator('input[type="hidden"][name="seenHistory"]').inputValue();
    expect(mark).not.toBe("");
    // Not a time, and no time of this year in it.
    expect(Number.isNaN(new Date(mark).getTime())).toBe(true);
    expect(mark).not.toMatch(/20\d\d-\d\d-\d\d/);
    expect(mark.startsWith("v1:")).toBe(true);
  } finally {
    await setEditOwn(admin, "none");
    await admin.context().close();
  }
});
