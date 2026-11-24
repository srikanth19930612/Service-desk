import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 306: Pick up on problems takes unassigned ones only, as Phase 305 made it for requests (and
// the change and release lists, covered by the integration test). On a page drawn before someone else
// picked the problem up, Pick up is refused, naming them; the problem list's Pick up reports it.

const run = (step: string) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "pickup-problem", step], { encoding: "utf8", shell: true });
  const m = /P306 (\{.*\})/.exec(out);
  return (m ? JSON.parse(m[1]) : null) as { number?: number; name?: string } | null;
};

test("Pick up refuses a problem someone else picked up meanwhile", async ({ page }) => {
  test.setTimeout(180_000);
  const { number } = run("make")!;
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await page.goto(`/problems/${number}`);
    await expect(page.getByRole("heading", { level: 1, name: "E2E P306 problem" })).toBeVisible({ timeout: 30_000 });
    const pickUp = page.getByRole("button", { name: "Pick up", exact: true });
    await expect(pickUp).toBeVisible();

    // Someone else picks it up after this page was drawn: this page's Pick up is refused, naming them.
    const { name } = run("hold")!;
    await pickUp.click();
    await expect(page.getByRole("alert").filter({ hasText: `Already assigned to ${name}.` })).toBeVisible({ timeout: 15_000 });
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "E2E P306 problem" })).toBeVisible();
    await expect(pickUp).toHaveCount(0);

    // The list's Pick up reports it and leaves it with them.
    await page.goto(`/problems?view=all&q=${encodeURIComponent("E2E P306 problem")}`);
    await page.getByRole("checkbox", { name: new RegExp(`^Select \\D*${number}$`) }).check();
    await page.getByRole("button", { name: "Pick up", exact: true }).click();
    await expect(page.getByText(`Already assigned to ${name}.`)).toBeVisible({ timeout: 15_000 });
    await page.goto(`/problems/${number}`);
    await expect(page.getByRole("heading", { level: 1, name: "E2E P306 problem" })).toBeVisible();
    await expect(pickUp).toHaveCount(0);
  } finally {
    run("off");
  }
});
