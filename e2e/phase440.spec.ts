// Phase 440: closing ticked requests from the request list takes a resolution, as the Activities
// dashboard does; what was typed stays after a refusal and is gone once the requests are closed.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("the request list closes ticked requests with a resolution", async ({ page }) => {
  test.setTimeout(120_000);
  // Two unassigned requests without a resolution, and others under the same tag (Phase 437's).
  const run = Date.now().toString(36);
  execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p437", run], { stdio: "pipe", shell: true });
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto(`/requests?view=all&q=${run}`);
  const row = (name: string) => page.getByRole("row").filter({ hasText: `${run} ${name}` });
  await row("first").getByRole("checkbox").check();
  await row("second").getByRole("checkbox").check();
  await page.getByRole("button", { name: "Close", exact: true }).click();

  // Without a resolution both stay open, and the comment typed is still there.
  const resolution = page.getByLabel(/^Resolution \(/);
  const comments = page.getByLabel("Closure comments");
  const apply = page.getByRole("button", { name: "Apply to selected" });
  await comments.fill("Closed from the list.");
  await apply.click();
  await expect(page.getByRole("alert").filter({ hasText: "Add a resolution before resolving or closing" })).toBeVisible();
  await expect(comments).toHaveValue("Closed from the list.");

  // On a phone the form stays inside the window.
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(resolution).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1366, height: 768 });

  await resolution.fill("Restarted the printer service.");
  await apply.click();
  await expect(page.getByText("2 request(s) updated.")).toBeVisible();
  await expect(row("first")).toContainText("Closed");
  await expect(row("second")).toContainText("Closed");
  // Emptied, so it does not go to the next requests.
  await expect(resolution).toHaveValue("");
  await expect(comments).toHaveValue("");

  // The request has the resolution.
  await row("first").getByRole("link", { name: `E2E P437 ${run} first` }).click();
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Details" }).click();
  await expect(page.getByText("Restarted the printer service.").first()).toBeVisible();
});
