// Phase 95: a business rule on the To address an email was sent to (one support address per
// group), saved through the condition editor and read back.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a business rule routes mail sent to one address", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/business-rules/new");
  await page.getByLabel("Name").fill("E2E P95 sales mailbox");
  await page.getByRole("button", { name: "+ Add condition" }).click();
  await page.getByLabel("Field").selectOption({ label: "To (email address)" });
  // Address lists take only the list operators.
  await expect(page.getByLabel("Operator").locator("option")).toHaveText(["is", "is not", "is empty", "is not empty"]);
  await page.getByLabel("Value", { exact: true }).fill("e2e-p95-sales@example.com");
  await page.getByRole("button", { name: "+ Set a field" }).click();
  await page.getByLabel("Field to set").selectOption({ label: "Group" });
  await page.getByLabel("Value", { exact: true }).last().selectOption({ label: "E2E Group A" });
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("link", { name: "E2E P95 sales mailbox" }).click();
  await expect(page.getByLabel("Field").first()).toHaveValue("to");
  await expect(page.getByLabel("Operator").first()).toHaveValue("is");
  await expect(page.getByLabel("Value", { exact: true }).first()).toHaveValue("e2e-p95-sales@example.com");
});
