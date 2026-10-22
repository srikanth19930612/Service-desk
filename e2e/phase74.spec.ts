// Phase 74: a business rule that runs on delete and aborts it.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openActions, signIn } from "./helpers";

test("a rule on delete keeps a request, with its message", async ({ page }) => {
  test.setTimeout(120_000);
  page.on("dialog", (d) => d.accept());
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/business-rules/new");
  await page.getByLabel("Name").fill("E2E P74 Keep audit requests");
  await page.getByLabel("Run when a request is created").uncheck();
  await page.getByLabel(/^Run when a request is deleted/).check();
  await page.getByRole("button", { name: "+ Add condition" }).click();
  await page.getByLabel("Field", { exact: true }).selectOption({ label: "Subject" });
  await page.getByLabel("Operator").selectOption({ label: "contains" });
  await page.getByLabel("Value", { exact: true }).fill("e2e-p74-audit");
  await page.getByRole("button", { name: "+ Abort" }).click();
  await page.getByLabel("Abort message").fill("Audit requests are kept for a year.");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E P74 Keep audit requests" })).toBeVisible();

  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E e2e-p74-audit firewall review");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E e2e-p74-audit firewall review" })).toBeVisible();
  const path = new URL(page.url()).pathname;

  await openActions(page);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("Audit requests are kept for a year.")).toBeVisible();
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: "E2E e2e-p74-audit firewall review" })).toBeVisible();
  await expect(page.getByText("In trash")).toHaveCount(0);
});
