import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 307: the change and release pages offer Pick up, as the reference's change page does, while
// the change has no owner or the release no engineer. It makes the person that; one someone else took
// after the page was drawn is refused, naming them (Phase 306). Global setup removes "E2E " records.

const set = (kind: string, number: string, step: "free" | "hold") => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "pickup-record", kind, number, step], { encoding: "utf8", shell: true });
  const m = /P307 (\{.*\})/.exec(out);
  return (m ? JSON.parse(m[1]) : null) as { name: string };
};

async function pickUpOn(page: Page, kind: "change" | "release", title: string) {
  await page.goto(`/${kind}s/new`);
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: `Create ${kind}` }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  const url = page.url().split("?")[0];
  const number = url.split("/").pop()!;
  const pickUp = page.getByRole("button", { name: "Pick up", exact: true });

  // Nobody holds it: Pick up takes it, and is offered no more.
  set(kind, number, "free");
  await page.goto(url);
  await pickUp.click();
  await expect(pickUp).toHaveCount(0, { timeout: 15_000 });

  // Free again; someone else takes it after the page was drawn: refused, naming them.
  set(kind, number, "free");
  await page.goto(url);
  await expect(pickUp).toBeVisible();
  const { name } = set(kind, number, "hold");
  await pickUp.click();
  await expect(page.getByRole("alert").filter({ hasText: `Already assigned to ${name}.` })).toBeVisible({ timeout: 15_000 });
  await page.goto(url);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(pickUp).toHaveCount(0);
}

test("the change and release pages offer Pick up while nobody holds them", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await pickUpOn(page, "change", `E2E P307 ${run} Rotate certificates`);
  await pickUpOn(page, "release", `E2E P307 ${run} Payroll release`);
});
