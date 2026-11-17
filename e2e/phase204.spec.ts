// Phase 204: a change's stage and Planning file boxes, and Actions > Enter impact details, rollout
// plan, backout plan and checklist, as the reference has them (global setup removes the "E2E " changes).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openActions, signIn } from "./helpers";

const menu = (page: Page) => page.locator('details[data-menu="actions"] > div');
const box = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const boxes = (page: Page, within: string) => page.locator(`${within} [data-box]`).evaluateAll((els) => els.map((e) => e.getAttribute("data-box")));

async function createChange(page: Page, title: string, workflow: string) {
  await page.goto("/changes/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Workflow").selectOption({ label: workflow });
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  return page.url().split("?")[0];
}

async function attach(page: Page, name: string, fileName: string) {
  await page.getByLabel(`Files to attach to ${name}`).setInputFiles({ name: fileName, mimeType: "text/plain", buffer: Buffer.from(fileName) });
  await box(page, name).getByRole("button", { name: "Attach", exact: true }).click();
  await expect(box(page, name).getByRole("link", { name: fileName })).toBeVisible({ timeout: 15_000 });
}

test("a change's stage and Planning file boxes", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const url = await createChange(page, `E2E P204 ${run} Rotate keys`, "Normal change");

  // Actions: Enter impact details, rollout plan, backout plan and checklist, before Enter review details.
  await openActions(page);
  const text = await menu(page).innerText();
  const at = ["Send notification", "Enter impact details", "Enter rollout plan", "Enter backout plan", "Enter checklist", "Enter review details"].map((n) => text.indexOf(n));
  expect(at.every((i) => i >= 0)).toBe(true);
  expect([...at].sort((a, b) => a - b)).toEqual(at);
  await menu(page).getByRole("link", { name: "Enter checklist", exact: true }).click();
  await expect(page).toHaveURL(/tab=planning#plan-checklist/);
  await expect(page.getByRole("textbox", { name: "Checklist" })).toBeVisible();

  // Planning: each section's own box.
  expect(await boxes(page, '[role="group"][aria-label="Planning files"]')).toEqual(["planning.impactDetails", "planning.rolloutPlan", "planning.backoutPlan", "planning.checklist"]);
  await attach(page, "Planning: Checklist", "e2e-p204-checklist.txt");

  // The stages' boxes: none on Submission or CAB evaluation; UAT's Test plans takes a file kept out of the change's own Attachments.
  await page.goto(`${url}?tab=stages`);
  for (const name of ["Implementation: Attachments", "UAT: Test plans", "UAT: Issues", "Release: Issues", "Review: Attachments", "Close: Attachments"]) await expect(box(page, name)).toBeVisible();
  await expect(page.locator("#stage-submission [data-box], #stage-cab [data-box]")).toHaveCount(0);
  await attach(page, "UAT: Test plans", "e2e-p204-plans.txt");
  await expect(page.getByRole("region", { name: "Attachments (0)" })).toContainText("No files attached.");

  // The history names the box.
  await page.goto(`${url}?tab=history`);
  await expect(page.getByText("UAT: Test plans: e2e-p204-plans.txt").first()).toBeVisible();

  // A Standard change: no Planning, so no Enter items, and only its own stages' boxes.
  const standard = await createChange(page, `E2E P204 ${run} Restart a service`, "Standard change");
  await openActions(page);
  await expect(menu(page).getByRole("link", { name: "Enter impact details" })).toHaveCount(0);
  await page.goto(`${standard}?tab=stages`);
  expect(await boxes(page, "main")).toEqual(["implementation.attachments", "close.attachments"]);
});
