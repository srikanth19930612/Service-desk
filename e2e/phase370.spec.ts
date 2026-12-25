// Phase 370: the wall screen. From Home it opens without the console's menus, with the same
// dashboard and filter; the refresh chosen is kept in the address and reloads the numbers on its
// own; full screen is a button away; and a screen whose session has ended goes to sign in and
// comes back to the same wall screen.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a wall screen shows the dashboard alone, refreshes itself and survives a sign-out", async ({ page, context }) => {
  test.setTimeout(180_000);
  await page.clock.install();
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/dashboard?dashboard=problems&site=none");
  await page.getByRole("link", { name: "Wall screen" }).click();
  await expect(page).toHaveURL(/\/wall\?dashboard=problems&site=none$/);
  await expect(page.getByRole("heading", { name: "Problems dashboard", level: 1 })).toBeVisible();
  await expect(page.getByText("No site", { exact: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "Problems overview" })).toBeVisible();
  // No console chrome: no navigation sidebar, no Raise a request.
  await expect(page.getByRole("link", { name: "Raise a request" })).toHaveCount(0);
  await expect(page.getByLabel("Refresh")).toHaveValue("300");

  // Every 30 seconds, kept in the address; 30 seconds later the page reads its numbers again.
  await page.getByLabel("Refresh").selectOption({ label: "Every 30 seconds" });
  await expect(page).toHaveURL(/refresh=30/);
  const refreshed = page.waitForRequest((r) => r.url().includes("/wall") && r.headers()["rsc"] === "1");
  await page.clock.fastForward("00:31");
  await refreshed;
  await expect(page.getByRole("heading", { name: "Problems dashboard", level: 1 })).toBeVisible();

  // Full screen and back.
  await page.getByRole("button", { name: "Full screen" }).click();
  await expect(page.getByRole("button", { name: "Leave full screen" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Leave full screen" }).click();
  await expect(page.getByRole("button", { name: "Full screen" })).toHaveAttribute("aria-pressed", "false");

  // The session ends (a cookie the server no longer knows): sign in, and back to this wall screen.
  const url = new URL(page.url());
  await context.clearCookies();
  await context.addCookies([{ name: "sd_session", value: "ended", url: url.origin }]);
  await page.reload();
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel("Email").fill(E2E_ADMIN_EMAIL);
  await page.getByLabel("Password").fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/wall\?dashboard=problems&site=none&refresh=30$/);
  await expect(page.getByLabel("Refresh")).toHaveValue("30");

  await page.getByRole("link", { name: "Leave the wall screen" }).click();
  await expect(page).toHaveURL(/\/dashboard\?dashboard=problems&site=none$/);
});
