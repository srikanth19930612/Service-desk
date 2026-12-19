// Phase 393: on a phone each row of a list is a card; on a wide screen the list is the table it was.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a list shows its rows as cards on a phone, ticks included", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const title = `E2E P393 ${Date.now()}`;
  for (const n of [1, 2]) {
    await page.goto("/problems/new");
    await page.getByLabel("Title", { exact: true }).fill(`${title} ${n}`);
    await page.getByRole("button", { name: "Create problem" }).click();
    await expect(page.getByRole("heading", { level: 1, name: `${title} ${n}` })).toBeVisible();
  }
  await page.goto(`/problems?view=all&q=${encodeURIComponent(title)}`);
  const rows = page.locator("table.sd-cards > tbody > tr");
  await expect(rows).toHaveCount(2);
  // Wide: a table, with its heads.
  expect(await rows.first().evaluate((r) => getComputedStyle(r).display)).toBe("table-row");
  await expect(page.locator("table.sd-cards > thead th").nth(2)).toBeVisible();

  await page.setViewportSize({ width: 375, height: 812 });
  const card = rows.first();
  expect(await card.evaluate((r) => getComputedStyle(r).display)).toBe("flex");
  await expect(page.locator("table.sd-cards > thead th").nth(2)).toBeHidden();
  // The title has a line of its own, the width of the card, and the other columns their names.
  const look = await card.evaluate((r) => {
    const inner = r.getBoundingClientRect();
    const t = r.closest("table")!;
    const cell = r.children[Number(t.dataset.title) - 1].getBoundingClientRect();
    const named = [...r.children].map((c) => getComputedStyle(c, "::before").content).filter((c) => c !== "none" && c !== "normal");
    return { share: cell.width / inner.width, right: inner.right, named };
  });
  expect(look.share).toBeGreaterThan(0.85);
  expect(look.right).toBeLessThanOrEqual(375);
  expect(look.named).toContain('"Status"');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  // "Select all" and the cards' own boxes are the same ones the list's actions read.
  await page.getByRole("checkbox", { name: "Select all problems" }).check();
  await expect(rows.locator('td:first-child input[type="checkbox"]:checked')).toHaveCount(2);
  await page.getByRole("link", { name: new RegExp(`${title} 1`) }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: `${title} 1` })).toBeVisible();
});
