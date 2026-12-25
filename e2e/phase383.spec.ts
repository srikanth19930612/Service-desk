// Phase 383: the Helpdesk key numbers (each against the 7 days before, opening what it counts),
// the "part of a whole" figures, a quiet line when nothing is about to miss its target, and the
// dark wall screen with its switch.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p383", ...args], { encoding: "utf8", shell: true });

test.afterAll(() => {
  task("off");
});

test("key numbers compare with the week before and open their requests; the wall screen is dark", async ({ page }) => {
  test.setTimeout(180_000);
  const out = task("on", Date.now().toString(36));
  const run = JSON.parse(out.slice(out.indexOf("P383 ") + 5).trim().split("\n")[0]) as { site: string; name: string };
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto(`/dashboard?site=${run.site}`);

  // Six numbers, each saying how it moved against the 7 days before.
  const numbers = page.getByRole("region", { name: "Key numbers" });
  await expect(numbers.getByRole("link")).toHaveCount(6);
  for (const name of [
    "Received: 2, up 100% on the 7 days before",
    "Resolved: 1, unchanged from the 7 days before",
    "Open backlog: 1, up 1 on the 7 days before",
    "Overdue: 1, up 1 on the 7 days before",
    "Within target: 100%, unchanged from the 7 days before",
    "Time to resolve: 30 min, down 98% on the 7 days before",
  ]) {
    await expect(numbers.getByRole("link", { name, exact: true })).toBeVisible();
  }

  // Parts of a whole, and the quiet line when nothing is about to miss its target.
  await expect(page.getByRole("link", { name: "SLA violated: 1" })).toHaveAttribute("href", `/requests?view=overdue&site=${run.site}&range=all`);
  await expect(page.getByRole("meter", { name: "Unassigned, share of open" })).toHaveAttribute("aria-valuenow", "100");
  await expect(page.getByText("No open request reaches its target in the next 3 hours.")).toBeVisible();

  // A number opens its requests: Received is the two raised in the last 7 days.
  await numbers.getByRole("link", { name: /^Received: 2/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("link", { name: "Go to list" }).click();
  await expect(page).toHaveURL(new RegExp(`/requests\\?view=all&created=\\d{4}-\\d{2}-\\d{2}\\.\\.\\d{4}-\\d{2}-\\d{2}&site=${run.site}&range=all$`));
  await expect(page.getByRole("link", { name: "Clear the received day filter" })).toHaveText(/^Received \d+ \w+ \d{4} to \d+ \w+ \d{4} ×$/);
  const subjects = await page.getByRole("link", { name: new RegExp(`^${run.name} `) }).allTextContents();
  expect([...new Set(subjects.map((s) => s.trim().split(" ").pop()))].sort()).toEqual(["late", "now"]);

  // The wall screen is dark, whatever the person's own theme; the switch keeps it in the address.
  await page.goto(`/wall?site=${run.site}`);
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-wall-theme", "dark");
  // The page's canvas: its lightness from 0 to 100, painted on a canvas to read it as RGB.
  const lightness = () =>
    page.evaluate(() => {
      const c = document.createElement("canvas").getContext("2d")!;
      c.fillStyle = getComputedStyle(document.querySelector("main")!).backgroundColor;
      c.fillRect(0, 0, 1, 1);
      const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
      return ((r + g + b) / 3 / 255) * 100;
    });
  expect(await lightness()).toBeLessThan(30);
  await expect(page.getByRole("region", { name: "Key numbers" })).toBeVisible();
  const dark = page.getByRole("button", { name: "Dark screen" });
  await expect(dark).toHaveAttribute("aria-pressed", "true");
  await dark.click();
  await expect(page).toHaveURL(/theme=own/);
  await expect(main).not.toHaveAttribute("data-wall-theme", "dark");
  await expect(dark).toHaveAttribute("aria-pressed", "false");
  expect(await lightness()).toBeGreaterThan(80);
  await dark.click();
  await expect(page).not.toHaveURL(/theme=/);
  await expect(main).toHaveAttribute("data-wall-theme", "dark");
});
