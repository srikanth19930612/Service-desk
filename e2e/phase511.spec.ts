// Phase 511: on a laptop the purchase list shows the total cost, and the team chart the whole month.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";

const run = randomBytes(4).toString("hex");
const password = `P511-${randomBytes(12).toString("hex")}`;
const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/p508-tasks.ts", ...args], { env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true, encoding: "utf8" });
let made: { email: string; order: string };

test.beforeAll(() => {
  made = JSON.parse(task("on", run).split("\n").find((l) => l.startsWith("P508 "))!.slice(5));
});
test.afterAll(() => {
  task("off");
});

/** How far a table reaches out of the box it scrolls in. */
const hidden = (page: Page, table: string) =>
  page.locator(table).first().evaluate((t) => {
    let box = t.parentElement!;
    while (getComputedStyle(box).overflowX === "visible" && box.parentElement) box = box.parentElement;
    return Math.max(0, Math.round(t.getBoundingClientRect().right - box.getBoundingClientRect().right));
  });

test("the total cost of an order and the last day of the month are in sight on a laptop", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page, made.email, password);
  await page.goto(`/purchases?view=all&q=${encodeURIComponent("E2E P508")}`);
  await expect(page.getByRole("columnheader", { name: "Total cost" })).toBeInViewport({ ratio: 1 });
  expect(await hidden(page, "main table")).toBe(0);

  await page.goto("/scheduler?tab=team&mode=month&month=2027-01");
  const chart = page.getByRole("table", { name: "Technician availability" });
  await expect(chart.getByRole("columnheader", { name: "31", exact: true })).toBeInViewport({ ratio: 1 });
  expect(await hidden(page, 'table[aria-label="Technician availability"]')).toBe(0);
  // The little menu of a late day opens inside the chart.
  const last = chart.locator('td[data-day="2027-01-31"] details').first();
  await last.locator("summary").click();
  await expect(last.getByRole("link", { name: "View details" })).toBeInViewport({ ratio: 1 });
});
