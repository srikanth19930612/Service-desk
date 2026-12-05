// Phase 341: the portal's Assets tab lists everything issued to the person: their assets with a
// receipt filter, loans, consumables and software licences (never the key).
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_REQUESTER_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

/** Runs the p341 database task and returns what it printed after "P341 ". */
function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p341", ...args], { encoding: "utf8", shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P341 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

test("a requester sees their assets by receipt, their consumables and their licences", async ({ page }) => {
  test.setTimeout(120_000);
  const r = task<{ tag: string; asset: string; toner: string; software: string; licence: string; key: string }>("make");
  try {
    await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await page.goto("/portal/assets");
    await expect(page.getByRole("heading", { level: 1, name: "My assets" })).toBeVisible();
    await expect(page.getByText(r.asset)).toBeVisible();

    // The receipt filter: the confirmed dock is under Confirmed, not under Waiting for you.
    const receipt = page.getByRole("navigation", { name: "Receipt" });
    await receipt.getByRole("link", { name: "Waiting for you" }).click();
    await expect(page).toHaveURL(/receipt=waiting/);
    await expect(page.getByText(r.asset)).toHaveCount(0);
    await receipt.getByRole("link", { name: "Confirmed" }).click();
    await expect(page.getByText(r.asset)).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: r.asset })).toContainText("You confirmed you have it.");

    // Consumables: the issue at the amount it gives now.
    await openDetails(page.locator('details[data-menu="views"]'));
    await page.getByRole("link", { name: "Consumables given to me" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Consumables given to me" })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: r.toner })).toContainText("3 cartridge");

    // Licences: the software and licence, never the key.
    await openDetails(page.locator('details[data-menu="views"]'));
    await page.getByRole("link", { name: "My software licences" }).click();
    const row = page.getByRole("row").filter({ hasText: r.software });
    await expect(row).toContainText(r.licence);
    await expect(row).toContainText("Does not expire");
    await expect(page.getByText(r.key)).toHaveCount(0);
    expect(await page.content()).not.toContain(r.key);
  } finally {
    task("off", r.tag);
  }
});
