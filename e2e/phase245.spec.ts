import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 245: the reference's Add Worklog: the owner, the executed time (with non-operational hours
// included here, so the time of day does not matter), the cost per hour, Tech and Total charges worked
// out as typed, and the tab's totals for technicians, others and the whole.

const daysBack = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

test("time logged for another technician over an executed time, with its charges", async ({ page }) => {
  test.setTimeout(180_000);
  const id = Date.now().toString(36).slice(-5);
  const subject = `E2E P245 ${id} Projector lamp`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  const url = page.url().split("?")[0];

  await page.goto(`${url}?tab=worklogs`);
  const form = page.locator("#log-time");
  await expect(form.getByLabel("Owner")).toHaveValue(/.+/);
  await form.getByLabel("Owner").selectOption({ label: "E2E Tech" });

  // The charges follow what is typed.
  await form.getByLabel("Cost per hour").fill("100");
  await form.getByLabel("Other charges").fill("50");
  await form.getByLabel("Hours", { exact: true }).fill("2");
  await expect(form.locator("[data-tech-charges]")).toContainText("200.00");
  await expect(form.locator("[data-total-charges]")).toContainText("250.00");
  await form.getByLabel("Hours", { exact: true }).fill("");
  await expect(form.locator("[data-tech-charges]")).toHaveText("worked out on saving");

  // An end before the start is refused.
  const day = daysBack(3);
  await form.getByLabel("Start", { exact: true }).fill(`${day}T11:30`);
  await form.getByLabel("End", { exact: true }).fill(`${day}T10:00`);
  await form.getByRole("button", { name: "Log time" }).click();
  await expect(form.getByText("The end must be after the start.")).toBeVisible();

  // Ninety minutes, every one counted: 1.5 hours at 100 an hour, plus 50.
  await form.getByLabel("Start", { exact: true }).fill(`${day}T10:00`);
  await form.getByLabel("End", { exact: true }).fill(`${day}T11:30`);
  await form.getByLabel("Include non operational hours").check();
  await form.getByRole("button", { name: "Log time" }).click();
  await expect(page.getByText("Time logged.", { exact: true })).toBeVisible({ timeout: 15_000 });

  const row = page.getByRole("row").filter({ hasText: "E2E Tech" }).filter({ hasText: "1h 30m" });
  await expect(row).toContainText("200.00");
  await expect(page.getByRole("row").filter({ hasText: /^Technicians/ })).toContainText("150.00");
  await expect(page.getByRole("row").filter({ hasText: /^Others/ })).toContainText("50.00");
  await expect(page.getByRole("row").filter({ hasText: /^Total/ })).toContainText("1h 30m");
  await expect(page.getByRole("row").filter({ hasText: /^Total/ })).toContainText("200.00");

  // History says on whose behalf.
  await page.goto(`${url}?tab=history`);
  await expect(page.locator('[data-history-entry="worklog.added"]')).toContainText("on behalf of E2E Tech");
});
