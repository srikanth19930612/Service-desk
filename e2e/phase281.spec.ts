import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 281: a service request's Resources form asks the service's current questions, and saving it
// replaced every stored answer. An answer to a question since taken off the service was lost. It now
// stays (the request's details still show it). Global setup removes "E2E " records.

test("saving a request's resources keeps the answer to a question taken off its service", async ({ page }) => {
  test.setTimeout(120_000);
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "answers"], { encoding: "utf8", shell: true });
  const number = /P281 (\d+)/.exec(out)![1];
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto(`/requests/${number}?tab=details`);
  await expect(page.getByText("E2E P281 CC-9")).toBeVisible();

  // The form asks the two questions still on the service; the model is changed.
  await page.locator('[data-item="resources"] summary').click();
  await expect(page.getByLabel("Laptop model *")).toHaveValue("Small");
  await expect(page.getByLabel("Cost centre")).toHaveCount(0);
  await page.getByLabel("Laptop model *").selectOption("Large");
  await page.getByRole("button", { name: "Save resources" }).click();
  await expect(page.getByText("Resources saved.")).toBeVisible({ timeout: 15_000 });

  // The answer to the question no longer asked is still the request's.
  await page.goto(`/requests/${number}?tab=details`);
  await expect(page.getByText("E2E P281 CC-9")).toBeVisible();
  await expect(page.getByText("E2E P281 new starter")).toBeVisible();
  await page.goto(`/requests/${number}?tab=history`);
  await expect(page.getByText("Resources updated").first()).toBeVisible();
});
