// Phase 143: the workflow execution view of a change and of a release (Start, each stage with
// its statuses, End; the current status marked, the executed path highlighted on request), and
// the release page's Scheduler and Workflow buttons.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("changes and releases show their workflow execution", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // A release scheduled in a far-off week, moved on to Planning.
  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P143 Directory upgrade");
  await page.getByLabel("Scheduled start").fill("2031-08-05T09:00");
  await page.getByLabel("Scheduled end").fill("2031-08-06T18:00");
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P143 Directory upgrade" })).toBeVisible();
  const releaseUrl = page.url().split("?")[0];
  await page.getByRole("button", { name: /^Move to / }).click();
  await expect(page.getByText("Moved to the next stage.")).toBeVisible();

  // Scheduler opens the release calendar on the release's week.
  await page.getByRole("link", { name: "Scheduler" }).click();
  await expect(page).toHaveURL(/\/releases\/calendar\?view=week&date=2031-08-05/);
  await expect(page.getByRole("region", { name: /^Releases, / }).getByRole("link", { name: /E2E P143 Directory upgrade/ })).toBeVisible();

  // Workflow lists the stages and opens the execution view.
  await page.goto(releaseUrl);
  await page.locator("details[data-menu=workflow] summary").click();
  await page.getByRole("link", { name: "View workflow execution" }).click();
  await expect(page.getByRole("heading", { name: "Release workflow execution" })).toBeVisible();
  const workflow = page.getByRole("list", { name: "Workflow" });
  await expect(workflow.getByRole("region")).toHaveCount(9);
  await expect(workflow.getByRole("region", { name: "Stage 2: Planning" })).toHaveAttribute("aria-current", "step");
  await expect(workflow.getByRole("region", { name: "Stage 2: Planning" }).locator("[aria-current=true]")).toHaveCount(1);

  // The executed path: Submission and Planning stand out, Testing is faded.
  const toggle = page.getByRole("switch", { name: "Highlight executed path" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await toggle.click();
  await expect(page.getByRole("switch", { name: "Highlight executed path" })).toHaveAttribute("aria-checked", "true");
  await expect(workflow.getByRole("region", { name: "Stage 4: Testing" })).toHaveClass(/opacity-30/);
  await expect(workflow.getByRole("region", { name: "Stage 1: Submission" })).not.toHaveClass(/opacity-30/);
  await page.getByRole("link", { name: "Close the workflow" }).click();
  await expect(page).toHaveURL(releaseUrl);

  // A change shows its own workflow's stages.
  await page.goto("/changes/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P143 Rotate keys");
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P143 Rotate keys" })).toBeVisible();
  await page.locator("details[data-menu=workflow] summary").click();
  await page.getByRole("link", { name: "View workflow execution" }).click();
  await expect(page.getByRole("heading", { name: "Change workflow execution" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Workflow" }).getByRole("region", { name: "Stage 1: Submission" })).toHaveAttribute("aria-current", "step");
});
