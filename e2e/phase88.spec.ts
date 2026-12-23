// Phase 88: the System log: filters and the CSV export. Phase 414: no entry can be deleted by hand.
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("the system log filters and exports, and offers no way to delete an entry", async ({ page }) => {
  test.setTimeout(120_000);
  page.on("dialog", (d) => d.accept());
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/system-log?module=E2E");
  await expect(page.locator("tbody tr[data-log]")).toHaveCount(2);

  // Errors only: the failed mail, with its probable cause.
  const form = page.getByRole("form", { name: "Filter the system log" });
  await form.getByLabel("Type").selectOption({ label: "Error" });
  await form.getByRole("button", { name: "Filter" }).click();
  await expect(page).toHaveURL(/type=ERROR/);
  await expect(page.locator("tbody tr[data-log]")).toHaveCount(1);
  await expect(page.locator('tr[data-log="ERROR"]')).toContainText("E2E 550 mailbox unavailable");

  // The export follows the filters.
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Export CSV" }).click()]);
  const csv = (await readFile(await download.path(), "utf8")).replace(/^﻿/, "");
  const lines = csv.trim().split(/\r?\n/);
  expect(lines[0]).toBe("Time of occurrence (UTC),Message,Module,Sub module,Action,Type,Probable cause,Performed by");
  expect(lines).toHaveLength(2);
  expect(lines[1]).toContain("E2E system log error: mail failed");

  // Phase 414: entries go when their days are over, never by hand: no tick boxes, no delete buttons.
  await page.goto("/admin/system-log?module=E2E");
  await expect(page.locator("tbody tr[data-log]")).toHaveCount(2);
  await expect(page.getByText("nobody can delete an entry sooner", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: /Delete/ })).toHaveCount(0);
  await expect(page.locator('tbody input[type="checkbox"]')).toHaveCount(0);
});
