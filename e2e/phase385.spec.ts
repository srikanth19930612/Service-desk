// Phase 385: the dashboard's period and comparison: the key numbers follow the period chosen on
// Home (and its custom dates), compare with the period before, last year or nothing, and the
// widgets' own links keep the choice.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p385", ...args], { encoding: "utf8", shell: true });

test.afterAll(() => {
  task("off");
});

test("the key numbers follow the chosen period and comparison", async ({ page }) => {
  test.setTimeout(180_000);
  const out = task("on", Date.now().toString(36));
  const run = JSON.parse(out.slice(out.indexOf("P385 ") + 5).trim().split("\n")[0]) as { site: string; name: string; start: string; end: string };
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto(`/dashboard?site=${run.site}`);
  const numbers = page.getByRole("region", { name: "Key numbers" });

  // The last 7 days by default: "now" in them, "ten" in the 7 days before.
  await expect(page.getByLabel("Period", { exact: true })).toHaveValue("7d");
  await expect(numbers.getByRole("link", { name: "Received: 1, unchanged from the 7 days before", exact: true })).toBeVisible();

  // The last 30 days: "now" and "ten", against "forty" in the 30 days before.
  await page.getByLabel("Period", { exact: true }).selectOption("30d");
  await expect(page).toHaveURL(/period=30d/);
  await expect(numbers.getByRole("link", { name: "Received: 2, up 100% on the 30 days before", exact: true })).toBeVisible();
  await expect(numbers.getByRole("link", { name: /^Open backlog: 2/ })).toHaveAttribute("href", `/requests?view=open&site=${run.site}&range=all`);
  // The heatmap's menu keeps the period.
  await expect(page.getByRole("link", { name: "Requests raised", includeHidden: true })).toHaveAttribute("href", new RegExp(`period=30d.*heat=raised|heat=raised.*period=30d`));

  // Against last year: nothing then.
  await page.getByLabel("Compare with").selectOption("year");
  await expect(page).toHaveURL(/compare=year/);
  await expect(page).toHaveURL(/period=30d/);
  await expect(numbers.getByRole("link", { name: "Received: 2, up 2 on the same days last year", exact: true })).toBeVisible();

  // No comparison: the values alone.
  await page.getByLabel("Compare with").selectOption("none");
  await expect(numbers.getByRole("link", { name: "Received: 2", exact: true })).toBeVisible();
  await expect(numbers.getByText(/in the 30 days before|last year/)).toHaveCount(0);

  // Custom dates around "ten" (still with no comparison): received and resolved once; the backlog is read at the period's end
  // ("forty" was open then) and opens nothing, as no list shows a past day's open requests.
  await page.getByText("Custom dates", { exact: true }).click();
  const dates = page.getByRole("form", { name: "Custom dates" });
  await dates.getByLabel("From").fill(run.start);
  await dates.getByLabel("To").fill(run.end);
  await dates.getByRole("button", { name: "Show these dates" }).click();
  await expect(page).toHaveURL(new RegExp(`period=custom&start=${run.start}&end=${run.end}`));
  await expect(numbers.getByRole("link", { name: "Received: 1", exact: true })).toHaveAttribute("href", `/requests?view=all&created=${run.start}..${run.end}&site=${run.site}&range=all`);
  await expect(numbers.getByRole("link", { name: "Resolved: 1", exact: true })).toBeVisible();
  await expect(numbers.getByRole("group", { name: "Open backlog at the end of the period: 1", exact: true })).toBeVisible();
  await expect(numbers.getByRole("link", { name: /^Open backlog/ })).toHaveCount(0);
  // The period's own name in the picker, kept when the site changes.
  await expect(page.getByLabel("Period", { exact: true })).toHaveValue("custom");
});

test("the custom dates open clear of the module menu, wherever the filter bar wraps", async ({ page }) => {
  test.setTimeout(120_000);
  // A site with a long name: the bar is as wide as the page lets it be, and no wider.
  task("on", `${Date.now().toString(36)}-${"wide".repeat(15)}`);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const button = page.getByText("Custom dates", { exact: true });
  const dates = page.getByRole("form", { name: "Custom dates" });
  const starts: number[] = [];
  for (const width of [800, 900, 1024, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/dashboard");
    await expect(async () => {
      if (!(await dates.isVisible())) await button.click();
      await expect(dates).toBeVisible({ timeout: 2_000 });
      const menu = (await page.locator("#module-menu").boundingBox())!;
      const box = (await dates.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(menu.x + menu.width);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }).toPass({ timeout: 20_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    starts.push((await button.boundingBox())!.x);
    // Nothing lies over its button.
    await dates.getByRole("button", { name: "Show these dates" }).click({ trial: true });
  }
  // At one of these widths the bar wraps and the button stands near the menu, where the box went under it.
  expect(Math.min(...starts)).toBeLessThan(400);
});
