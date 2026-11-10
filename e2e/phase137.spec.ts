// Phase 137: a change's first stage gets an approval level; the change cannot move on until the
// approver (the E2E technician) approves it from My approvals.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a change stage waits for its approval level, decided from My approvals", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/changes/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P137 Approved change");
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P137 Approved change" })).toBeVisible();
  const url = page.url().split("?")[0];

  await page.goto(`${url}?tab=stages`);
  const approvals = page.getByRole("region", { name: "Submission approvals" });
  await approvals.locator("summary").filter({ hasText: "Add approval level" }).click();
  await approvals.getByLabel("Approval level name").fill("E2E P137 Security");
  await approvals.getByLabel("Approvers").selectOption([{ label: `E2E Tech (${E2E_TECH_EMAIL})` }]);
  await approvals.getByRole("button", { name: "Save and send" }).click();
  await expect(page.getByText("Approval level saved.")).toBeVisible();

  await page.goto(url);
  await page.getByRole("button", { name: /^Move to / }).click();
  await expect(page.getByText(/waits for its approvals/)).toBeVisible();

  const ctx = await browser.newContext();
  const tech = await ctx.newPage();
  await signIn(tech, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await tech.goto("/approvals");
  const card = tech.locator("div").filter({ hasText: "E2E P137 Approved change" }).filter({ has: tech.getByRole("button", { name: "Submit decision" }) }).last();
  await card.getByRole("button", { name: "Submit decision" }).click();
  await expect(tech.getByText("E2E P137 Approved change")).toHaveCount(0);
  await ctx.close();

  await page.goto(url);
  await page.getByRole("button", { name: /^Move to / }).click();
  await expect(page.getByText("Moved to the next stage.")).toBeVisible();
});
