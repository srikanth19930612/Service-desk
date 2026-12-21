// Phase 166: Setup > System status. Its checks, the scheduled jobs and the outside health address;
// a backup three days old is a problem, announced once to the administrator's bell after it is
// seen twice ("Check now" runs the same round as the worker), and resolved when it goes.
// Only "E2E-" backups are recorded here, and they are removed again (the run's cleanup too).
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const db = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", ...args], { stdio: "inherit", shell: true });

/** One round of the system watch, waiting for its own answer (an earlier "Checked" may still show). */
async function checkNow(page: Page) {
  const done = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/admin/system-status"));
  await page.getByRole("button", { name: "Check now" }).click();
  await done;
  await expect(page.getByText(/^Checked/)).toBeVisible();
}

test.afterAll(() => db("backups-clear"));

test("the status page shows each check, and a stale backup is announced once and resolved", async ({ page }) => {
  // A production build calls a desk with no backup a problem; only a development server leaves it unwatched.
  test.skip(process.env.E2E_DEV !== "1", "Run it against the dev server: E2E_DEV=1");
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/system-status");
  await expect(page.getByRole("heading", { name: "System status", level: 1 })).toBeVisible();
  const checks = page.getByRole("region", { name: /^Checks/ }).getByRole("row");
  for (const label of ["Background worker", "Outgoing mail", "Incoming mailbox", "User sync from Microsoft Entra ID", "Backups", "Attachment storage disk"]) {
    await expect(checks.filter({ has: page.getByRole("cell", { name: label, exact: true }) })).toHaveCount(1);
  }
  await expect(page.getByTestId("health-url")).toHaveText(/\/api\/health\?worker=required$/);
  await expect(page.getByTestId("app-version")).not.toBeEmpty();
  await expect(page.getByRole("heading", { name: "Scheduled jobs" })).toBeVisible();

  // No backup recorded in development: not watched. A round now clears whatever an earlier run left.
  db("backups-clear");
  await page.reload();
  const backups = page.locator('tr[data-check="backups"]');
  await expect(backups).toContainText("Not watched");
  await checkNow(page);
  // The notices an earlier run left; this run adds one of each.
  const notice = (title: string) => page.getByRole("listitem").filter({ hasText: title });
  await page.goto("/notifications");
  const problemsBefore = await notice("Problem: Backups").count();
  const resolvedBefore = await notice("Resolved: Backups").count();
  await page.goto("/admin/system-status");

  // A backup three days old.
  const name = `E2E-${Date.now()}`;
  db("backup", name, "72");
  await page.reload();
  await expect(backups).toContainText("Problem");
  await expect(backups).toContainText("3 days old");
  await expect(page.getByRole("region", { name: "Recent backups" })).toContainText(name);

  // Seen twice, announced once.
  await checkNow(page);
  await checkNow(page);
  await expect(backups).toContainText("Announced");
  await checkNow(page);
  await page.goto("/notifications");
  await expect(notice("Problem: Backups")).toHaveCount(problemsBefore + 1);
  // The bell shows the problem itself (the newest notice comes first).
  await expect(notice("Problem: Backups").first()).toContainText("3 days old");

  // Gone again: resolved, once.
  db("backups-clear");
  await page.goto("/admin/system-status");
  await checkNow(page);
  await expect(backups).toContainText("Not watched");
  await page.goto("/notifications");
  await expect(notice("Resolved: Backups")).toHaveCount(resolvedBefore + 1);
});

test("the health check reports the worker; the outside form answers 503 unless it ran lately", async ({ request }) => {
  const plain = await request.get("/api/health");
  expect(plain.status()).toBe(200);
  const body = await plain.json();
  expect(body.status).toBe("ok");
  expect(["ok", "late", "unknown"]).toContain(body.worker);
  const strict = await request.get("/api/health?worker=required");
  expect(strict.status()).toBe(body.worker === "ok" ? 200 : 503);
});
