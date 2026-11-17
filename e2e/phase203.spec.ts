// Phase 203: a release's stage and Planning file boxes, as the reference has them: a Planning
// section's box and Testing's Test cases taking files that stay out of the release's own
// Attachments, the history naming the box, and Copy release bringing a stage's boxes (global setup
// removes the "E2E " releases).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openActions, signIn } from "./helpers";

const txt = (name: string, text: string) => ({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
const box = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

async function attach(page: Page, name: string, fileName: string, text: string) {
  await page.getByLabel(`Files to attach to ${name}`).setInputFiles(txt(fileName, text));
  await box(page, name).getByRole("button", { name: "Attach", exact: true }).click();
  await expect(box(page, name).getByRole("link", { name: fileName })).toBeVisible({ timeout: 15_000 });
}

test("a release's stage and Planning file boxes", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const title = `E2E P203 ${run} Directory upgrade`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  const releaseUrl = page.url().split("?")[0];

  // Planning: each section's own box, under the plan.
  await page.goto(`${releaseUrl}?tab=planning`);
  const planning = page.getByRole("group", { name: "Planning files" });
  expect(await planning.locator("[data-box]").evaluateAll((els) => els.map((e) => e.getAttribute("data-box")))).toEqual(["planning.impactDetails", "planning.rolloutPlan", "planning.backoutPlan", "planning.checklist"]);
  await attach(page, "Planning: Impact details", "e2e-p203-impact.txt", "Impact");
  // Not in the release's own Attachments.
  await expect(page.getByRole("region", { name: "Attachments (0)" })).toContainText("No files attached.");

  // Testing: Test cases and Issues found; a file in Test cases downloads as it went in.
  await page.goto(`${releaseUrl}?tab=stages`);
  await expect(box(page, "Testing: Test cases")).toBeVisible();
  await expect(box(page, "Testing: Issues found")).toBeVisible();
  await expect(box(page, "UAT: Test plans")).toBeVisible();
  await expect(page.locator("#stage-submission [data-box]")).toHaveCount(0);
  await attach(page, "Testing: Test cases", "e2e-p203-cases.txt", "Cases");
  const href = await box(page, "Testing: Test cases").getByRole("link", { name: "e2e-p203-cases.txt" }).getAttribute("href");
  expect(await (await page.request.get(href!)).text()).toBe("Cases");
  await expect(box(page, "Testing: Issues found")).toContainText("No files attached.");

  // The history names the box.
  await page.goto(`${releaseUrl}?tab=history`);
  await expect(page.getByText("Testing: Test cases: e2e-p203-cases.txt").first()).toBeVisible();

  // Copy release: each stage's Attachments ticked to start with; the copy keeps each file in its box.
  await page.goto(releaseUrl);
  await openActions(page);
  await page.locator('details[data-menu="actions"]').getByRole("link", { name: "Copy release", exact: true }).click();
  await expect(page.getByLabel("Testing: Attachments")).toBeChecked();
  await page.getByLabel("Planning: Attachments").uncheck();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New release" })).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Title", { exact: true }).fill(`${title} (copy)`);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `${title} (copy)` })).toBeVisible({ timeout: 30_000 });
  const copyUrl = page.url().split("?")[0];
  await page.goto(`${copyUrl}?tab=stages`);
  await expect(box(page, "Testing: Test cases").getByRole("link", { name: "e2e-p203-cases.txt" })).toBeVisible();
  await page.goto(`${copyUrl}?tab=planning`);
  await expect(box(page, "Planning: Impact details")).toContainText("No files attached.");
});
