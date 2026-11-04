// Phase 144: the solution list's actions on the selected solutions, as in the reference: Share
// with technician groups, Approve or Reject, Move to a topic, and Delete (Restore in the trash).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function draft(page: Page, title: string, submit = false) {
  await page.goto("/solutions/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Solution", { exact: true }).fill("Steps for the E2E P144 test.");
  if (submit) await page.getByRole("button", { name: /submit/i }).click();
  else await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

const row = (page: Page, title: string) => page.getByRole("row").filter({ hasText: title });
const select = (page: Page, title: string) => row(page, title).getByRole("checkbox").check();

test("solutions are shared, moved, approved, rejected and deleted from the list", async ({ page, browser }) => {
  test.setTimeout(240_000);
  // The technician writes two solutions and sends them for approval.
  const ctx = await browser.newContext();
  const tech = await ctx.newPage();
  await signIn(tech, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await draft(tech, "E2E P144 Clear the print queue", true);
  await draft(tech, "E2E P144 Reset the badge reader", true);
  await ctx.close();

  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/solutions?view=pending&q=E2E P144");
  await expect(row(page, "E2E P144 Clear the print queue")).toBeVisible();

  // Move both to a topic and share them with a group.
  await select(page, "E2E P144 Clear the print queue");
  await select(page, "E2E P144 Reset the badge reader");
  await page.locator("summary").filter({ hasText: "Move" }).click();
  await page.getByLabel("Move to topic").selectOption({ label: "Printing" });
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.getByText("2 solution(s) updated.")).toBeVisible();
  await expect(row(page, "E2E P144 Clear the print queue")).toContainText("Printing");

  await select(page, "E2E P144 Clear the print queue");
  await page.locator("summary").filter({ hasText: "Share" }).click();
  await page.getByRole("group", { name: "Share with technician groups" }).getByLabel("Network", { exact: true }).check();
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await expect(page.getByText("1 solution(s) updated.")).toBeVisible();
  await expect(row(page, "E2E P144 Clear the print queue")).toContainText("Shared to");
  await expect(row(page, "E2E P144 Clear the print queue")).toContainText("Network");
  await expect(row(page, "E2E P144 Reset the badge reader")).toContainText("All technicians");

  // Approve one; rejecting needs a reason.
  await select(page, "E2E P144 Clear the print queue");
  await page.locator("summary").filter({ hasText: "Approve actions" }).click();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByText("1 solution(s) updated.")).toBeVisible();
  await expect(row(page, "E2E P144 Clear the print queue")).toHaveCount(0);

  await select(page, "E2E P144 Reset the badge reader");
  await page.locator("summary").filter({ hasText: "Approve actions" }).click();
  await page.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Say why the solutions are rejected." })).toBeVisible();
  await page.getByLabel("Reason for rejecting").fill("Add the reader model.");
  await page.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(page.getByText("1 solution(s) updated.")).toBeVisible();

  await page.goto("/solutions?view=published&q=E2E P144");
  await expect(row(page, "E2E P144 Clear the print queue")).toBeVisible();
  await page.goto("/solutions?view=rejected&q=E2E P144");
  await expect(row(page, "E2E P144 Reset the badge reader")).toBeVisible();

  // Delete, then restore from the trash.
  page.on("dialog", (d) => d.accept());
  await select(page, "E2E P144 Reset the badge reader");
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("1 solution(s) updated.")).toBeVisible();
  await page.goto("/solutions?view=trash&q=E2E P144");
  await select(page, "E2E P144 Reset the badge reader");
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByText("1 solution(s) updated.")).toBeVisible();
  await expect(row(page, "E2E P144 Reset the badge reader")).toHaveCount(0);
});
