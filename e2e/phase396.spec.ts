// Phase 396: Setup > System status. Dates to be warned about, the alert channel (nothing is posted:
// only refused addresses and one that is kept while switched off), and the list of errors.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const db = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", ...args], { stdio: "inherit", shell: true });

test.beforeAll(() => db("watch-save"));
test.afterAll(() => db("watch-restore"));

test("dates, the alert channel and the errors are kept on System status", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/system-status");

  // Dates: a line that cannot be read says why; a near date is a problem, a far one is not.
  const dates = page.getByRole("region", { name: "Dates to watch" });
  const check = page.locator('tr[data-check="dates"]');
  await dates.getByLabel("Dates", { exact: true }).fill("31/01/2030 E2E secret");
  await dates.getByRole("button", { name: "Save" }).click();
  await expect(dates.getByText(/start with the date as YYYY-MM-DD/).first()).toBeVisible();
  const near = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  await dates.getByLabel("Dates", { exact: true }).fill(`2090-01-31 E2E far\n${near} E2E secret`);
  await dates.getByRole("button", { name: "Save" }).click();
  await expect(dates.getByText("Dates saved.")).toBeVisible();
  await expect(check).toContainText(/E2E secret ends in \d days?/);
  await expect(check).toContainText("Problem");
  await dates.getByLabel("Dates", { exact: true }).fill("");
  await dates.getByRole("button", { name: "Save" }).click();
  await expect(check).toContainText("Not watched");

  // The channel: inside addresses are refused, and a saved one is never shown again.
  const channel = page.getByRole("region", { name: "Alert channel" });
  const address = channel.getByLabel("Address");
  await address.fill("https://127.0.0.1/hook");
  await channel.getByRole("button", { name: "Save" }).click();
  await expect(channel.locator('[data-field-error="channelUrl"]')).toBeVisible();
  await address.fill("https://hooks.e2e.example/x?sig=e2e-secret");
  await channel.getByRole("button", { name: "Save" }).click();
  await expect(channel.getByText("Saved. The channel is off.")).toBeVisible();
  await expect(channel.getByText(/An address at hooks\.e2e\.example is saved/)).toBeVisible();
  await expect(address).toHaveValue("");
  await expect(channel.getByRole("button", { name: "Send a test" })).toBeVisible();
  expect(await page.content()).not.toContain("e2e-secret");

  // Errors: listed with where and how often, and cleared.
  db("app-error", "E2E-something-broke");
  await page.reload();
  const errors = page.getByRole("region", { name: "Errors in the desk" });
  await expect(errors.getByRole("row").filter({ hasText: "E2E-something-broke" })).toContainText("/e2e/place");
  page.once("dialog", (d) => d.accept());
  await errors.getByRole("button", { name: "Clear the list" }).click();
  await expect(errors.getByText("No unexpected error is kept.")).toBeVisible();
});
