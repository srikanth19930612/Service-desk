// Phase 435: Home is the person's own work and the dashboards have a page of their own. The numbers on
// Home open lists of the same length, a reminder is ticked off there, an address of the time when the
// dashboards were Home still opens its dashboard, and the dashboards stand in a list at the left on a
// wide screen and in the title's drop-down otherwise.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const DASHBOARDS = ["helpdesk", "problems", "changes", "releases", "assets", "software", "cmdb", "projects"];
const admin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("Home shows the person's own work, and its numbers open lists of the same length", async ({ page }) => {
  test.setTimeout(180_000);
  await admin(page);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Good (morning|afternoon|evening), /);
  for (const list of ["Pending approvals", "My tasks", "My reminders", "Latest announcements"]) await expect(page.getByRole("region", { name: list, exact: true })).toBeVisible();

  const cards = page.getByRole("region", { name: "My requests", exact: true }).getByRole("link");
  await expect(cards).toHaveCount(4);
  const wanted = await cards.evaluateAll((all) => all.map((a) => ({ href: a.getAttribute("href")!, name: a.textContent!, n: Number(a.textContent!.match(/\d+/)![0]) })));
  for (const { href, name, n } of wanted) {
    await page.goto(href);
    await expect(page.getByText(new RegExp(`^\\d+ - \\d+ of ${n}\\b`)).first(), name).toBeVisible();
  }
});

test("a reminder is ticked off on Home", async ({ page }) => {
  const note = `E2EP435${Date.now().toString(36)}`;
  // Long past, so it comes first however many others are waiting.
  execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p435", note], { stdio: "pipe", shell: true });
  await admin(page);
  await page.goto("/");
  const mine = page.getByRole("region", { name: "My reminders", exact: true });
  await expect(mine.getByRole("link", { name: note })).toBeVisible();
  await expect(mine.getByRole("listitem").filter({ hasText: note })).toContainText("overdue · ");
  await mine.getByRole("button", { name: `Mark as completed: ${note}` }).click();
  await expect(mine.getByRole("link", { name: note })).toHaveCount(0);
});

test("an announcement is followed on Home", async ({ page }) => {
  await admin(page);
  const title = `E2E P435 ${Date.now().toString(36)}`;
  await page.goto("/admin/announcements/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Message").fill("For the followers.");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/admin\/announcements$/);
  await page.goto("/");
  const row = page.getByRole("region", { name: "Latest announcements", exact: true }).getByRole("listitem").filter({ hasText: title });
  await row.getByRole("button", { name: `Follow ${title}` }).click();
  await expect(row.getByRole("button", { name: `Following ${title}: stop following` })).toBeVisible();
});

test("the dashboards have their own page, and old addresses lead there", async ({ page }) => {
  test.setTimeout(180_000);
  await admin(page);
  await page.goto("/?dashboard=releases&site=none");
  await expect(page).toHaveURL((u) => u.pathname === "/dashboard" && u.searchParams.get("dashboard") === "releases" && u.searchParams.get("site") === "none");

  // A wide screen: the list at the left, the open one marked, and no drop-down.
  await page.setViewportSize({ width: 1680, height: 950 });
  await page.goto("/dashboard");
  const list = page.getByRole("navigation", { name: "Dashboards", exact: true });
  const picker = page.locator('details[data-menu="dashboards"] > summary');
  await expect(list).toBeVisible();
  await expect(picker).toBeHidden();
  await expect(list.locator("a[aria-current=page]").last()).toHaveText("Helpdesk");
  await list.getByRole("link", { name: "Problems", exact: true }).last().click();
  await expect(page.getByRole("heading", { level: 1, name: "Problems dashboard" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Modules" }).getByRole("link", { name: "Dashboards", exact: true })).toHaveAttribute("aria-current", "page");

  // A laptop: the drop-down.
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(list).toBeHidden();
  await expect(picker).toBeVisible();

  // No dashboard scrolls sideways, on a phone, a tablet or a laptop.
  for (const width of [375, 820, 1366]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ["/", ...DASHBOARDS.map((d) => `/dashboard?dashboard=${d}`), "/dashboard?arrange=1"]) {
      await page.goto(path);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${path} at ${width}`).toBeLessThanOrEqual(0);
    }
  }
});
