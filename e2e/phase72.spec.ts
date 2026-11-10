// Phase 72: milestone order, and the project and milestone time sheets.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("milestones are reordered, and time shows per member on the time sheets", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title").fill("E2E P72 Office move");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P72 Office move" })).toBeVisible();
  const project = new URL(page.url()).pathname;

  for (const title of ["E2E P72 Pack", "E2E P72 Unpack"]) {
    await page.getByLabel("Milestone", { exact: true }).fill(title);
    await page.getByRole("button", { name: "Add milestone" }).click();
    await expect(page.getByRole("link", { name: title })).toBeVisible();
  }
  const list = page.locator("li").filter({ has: page.getByRole("link", { name: /^E2E P72 (Pack|Unpack)$/ }) });
  await expect(list.first()).toContainText("E2E P72 Pack");
  await page.getByRole("button", { name: "Move E2E P72 Unpack up" }).click();
  await expect(list.first()).toContainText("E2E P72 Unpack");

  // The milestone shows its place and has a time sheet.
  await page.getByRole("link", { name: "E2E P72 Unpack" }).click();
  await expect(page.getByText("Milestone order")).toBeVisible();
  await page.getByRole("link", { name: "Time sheet", exact: true }).click();
  await expect(page.getByRole("region", { name: "Time sheet" })).toContainText("No time logged.");

  // Time logged on the project shows per member, with a total.
  await page.goto(`${project}?tab=time`);
  await page.getByLabel("Hours").fill("1.5");
  await page.getByRole("button", { name: "Log time" }).click();
  const sheet = page.getByRole("region", { name: "Time sheet" });
  await expect(sheet.getByRole("row").filter({ hasText: "E2E Admin" })).toContainText("1h 30m");
  await expect(sheet.getByRole("row").filter({ has: page.getByRole("cell", { name: "Total", exact: true }) })).toContainText("1h 30m");
});
