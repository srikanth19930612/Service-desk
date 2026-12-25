// Phase 387: "What stands out" on the Helpdesk dashboard: call-outs on what moved or needs
// attention, and the alert levels an administrator sets in Setup > Dashboards > Alert levels.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p387", ...args], { encoding: "utf8", shell: true });

test.afterAll(() => {
  task("off");
});

test("call-outs and alert levels show what stands out, each opening its requests", async ({ page }) => {
  test.setTimeout(180_000);
  const out = task("on", Date.now().toString(36));
  const run = JSON.parse(out.slice(out.indexOf("P387 ") + 5).trim().split("\n")[0]) as { site: string; name: string };
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // No alert level set: only the call-out on requests waiting for a technician.
  await page.goto(`/dashboard?site=${run.site}`);
  const outs = page.getByRole("list", { name: "Call-outs" });
  await expect(outs.getByText("4 requests raised before today still have no technician.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Alerts" })).toHaveCount(0);

  // An administrator sets two levels: overdue at 3, unassigned at 10 (not reached); a bad value is refused.
  await page.goto("/admin/dashboards/alerts");
  await page.getByLabel("Overdue requests").fill("0");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Overdue requests: enter a whole number from 1 to 1,000,000, or leave it blank.")).toBeVisible();
  await page.getByLabel("Overdue requests").fill("3");
  await page.getByLabel("Unassigned open requests").fill("10");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toContainText("Alert levels saved.");
  await page.reload();
  await expect(page.getByLabel("Overdue requests")).toHaveValue("3");

  // The dashboard shows the one reached, and it opens exactly those requests.
  await page.goto(`/dashboard?site=${run.site}`);
  const alerts = page.getByRole("list", { name: "Alerts" });
  await expect(alerts.getByRole("listitem")).toHaveCount(1);
  await expect(alerts).toContainText("Overdue requests: 4, at or above the alert level of 3.");
  await alerts.getByRole("link", { name: "Show the requests: Overdue requests: 4, at or above the alert level of 3." }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("link", { name: "Go to list" }).click();
  await expect(page).toHaveURL(/view=overdue/);
  const subjects = await page.getByRole("link", { name: new RegExp(`^${run.name} `) }).allTextContents();
  expect([...new Set(subjects.map((s) => s.trim().split(" ").pop()))].sort()).toEqual(["o1", "o2", "o3", "o4"]);

  // Cleared again, the alert goes.
  await page.goto("/admin/dashboards/alerts");
  await page.getByLabel("Overdue requests").fill("");
  await page.getByLabel("Unassigned open requests").fill("");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toContainText("Alert levels saved.");
  await page.goto(`/dashboard?site=${run.site}`);
  await expect(page.getByRole("list", { name: "Alerts" })).toHaveCount(0);
});
