// Phase 404: the Standard change request workflow. An administrator adds it from Setup > Change
// workflows for a change type; a change of that type then follows it: to Planning by itself,
// held back until it is complete, approved by the line manager and then by the CAB (both from My
// approvals), into Implementation, and on by its statuses to the review and to Completed. The
// workflow view shows the workflow's own statuses, the path taken and the steps. A second change
// is backed out: its review fails, and it is cancelled once someone confirms. A change on another
// workflow is left as it was.
import { execFileSync } from "node:child_process";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p404", ...args], { encoding: "utf8", shell: true });
// Removed again only when this run added it: a desk that already has the workflow keeps it.
let installed = false;

test.describe.configure({ mode: "serial" });
test.afterAll(() => {
  task("off", ...(installed ? ["installed"] : []));
});

/** A new change of the test's type, planned and sent to the line manager. */
async function submitForReview(page: Page, title: string) {
  await page.goto("/changes/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Change type").selectOption({ label: "E2E P404 Standard" });
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  const url = page.url().split("?")[0];
  // Requested led on to Planning by itself.
  await expect(page.locator("[aria-current=step]")).toHaveText("Planning");
  task("plan", url.split("/").pop()!);
  await page.goto(url);
  await page.getByLabel("Status in Planning").selectOption({ label: "Submitted for Review" });
  await page.getByRole("button", { name: "Update status" }).click();
  await expect(page.getByText("Waiting for Line Manager Approval.")).toBeVisible();
  return url;
}

/** The E2E technician approves as the line manager, then as the CAB, from My approvals. */
async function approveTwice(browser: Browser, title: string) {
  const ctx = await browser.newContext();
  const tech = await ctx.newPage();
  await signIn(tech, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await tech.goto("/approvals");
  const card = tech.locator("div").filter({ hasText: title }).filter({ has: tech.getByRole("button", { name: "Submit decision" }) }).last();
  await expect(card).toContainText("Line Manager Approval");
  await card.getByRole("button", { name: "Submit decision" }).click();
  await expect(card.getByText(/CAB decision \(E2E P404 board\)/)).toBeVisible();
  await card.getByLabel("Decision").selectOption("APPROVED");
  await card.getByRole("button", { name: "Submit decision" }).click();
  await expect(tech.getByText(title)).toHaveCount(0);
  await ctx.close();
}

test("the Standard change request workflow is added in Setup and a change follows it to Completed", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const { present } = JSON.parse(task("on").split("P404 ")[1]) as { present: boolean };
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  await page.goto("/admin/change-workflows");
  if (present) {
    await page.getByRole("link", { name: "Standard change request", exact: true }).click();
  } else {
    await page.getByLabel("Use it for changes of type").selectOption({ label: "E2E P404 Standard" });
    await page.getByRole("button", { name: "Add the workflow" }).click();
    // Ours to remove from here on, also when the page that follows is slow to arrive.
    installed = true;
    await expect(page.getByText("The workflow was added with its statuses. New changes of type E2E P404 Standard follow it.")).toBeVisible({ timeout: 30_000 });
  }
  await expect(page.getByRole("heading", { level: 1, name: "Edit Standard change request" })).toBeVisible();
  const steps = page.getByRole("list", { name: "Steps of this workflow" });
  await expect(steps).toContainText("Planning: Submitted for Review: Line Manager Approval: asks Line manager. Approved: CAB evaluation: Approval Pending. Rejected: Close: Cancelled.");
  await expect(steps).toContainText("Review: Failed: Waits for someone to move it to Close: Cancelled.");
  if (installed) await expect(steps.getByRole("listitem")).toHaveCount(8);
  // Added once: the list no longer offers it, and its statuses are marked as the workflow's own.
  await page.goto("/admin/change-workflows");
  await expect(page.getByRole("button", { name: "Add the workflow" })).toHaveCount(0);
  await page.goto("/admin/change-statuses");
  await expect(page.getByText("only in workflows that list it").first()).toBeVisible();

  const title = "E2E P404 Core switch";
  await page.goto("/changes/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Change type").selectOption({ label: "E2E P404 Standard" });
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  const url = page.url().split("?")[0];

  // Requested led on to Planning by itself, where only the workflow's statuses are offered.
  await expect(page.locator("[aria-current=step]")).toHaveText("Planning");
  await expect(page.getByLabel("Status in Planning").locator("option")).toHaveText(["Planning In Progress", "Approved", "Rejected", "Submitted for Review", "Requested for Information"]);
  await expect(page.getByText("In this workflow the status moves the change on.")).toBeVisible();

  // "Is the change request complete? Is there a backout plan?"
  await page.getByLabel("Status in Planning").selectOption({ label: "Submitted for Review" });
  await page.getByRole("button", { name: "Update status" }).click();
  const refusal = page.getByRole("alert").filter({ hasText: "Is the change request complete? Is there a backout plan? Fill in" });
  await expect(refusal).toBeVisible();
  // Added by this run, the workflow asks for all seven: each is named with where it is filled in (the plan is on the Planning tab).
  if (installed) await expect(refusal).toContainText("Fill in Description, Scheduled start, Scheduled end, CAB, Line manager (Edit) and Rollout plan, Backout plan (Planning tab) before Submitted for Review.");
  task("plan", url.split("/").pop()!);
  await page.goto(url);
  await page.getByLabel("Status in Planning").selectOption({ label: "Submitted for Review" });
  await page.getByRole("button", { name: "Update status" }).click();
  await expect(page.getByText("Waiting for Line Manager Approval.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Move to / })).toHaveCount(0);

  // The line manager approves; the change then waits for the CAB, who approves too.
  await approveTwice(browser, title);

  // CAB approved: Implementation started by itself, and is left by its statuses.
  await page.goto(url);
  await expect(page.locator("[aria-current=step]")).toHaveText("Implementation");
  await expect(page.locator("#stage-status option:checked")).toHaveText("In Progress");
  await expect(page.getByRole("button", { name: /^Move to / })).toHaveCount(0);
  await page.getByLabel("Status in Implementation").selectOption({ label: "Completed" });
  await page.getByRole("button", { name: "Update status" }).click();
  await expect(page.locator("[aria-current=step]")).toHaveText("Review");
  await page.getByLabel("Status in Review").selectOption({ label: "Completed" });
  await page.getByRole("button", { name: "Update status" }).click();
  await expect(page.locator("[aria-current=step]")).toHaveText("Close");
  await expect(page.getByLabel("Status in Close")).toHaveCount(0);

  // The workflow view: its own statuses, the path taken, and its steps.
  await page.goto(`${url}/workflow?path=1`);
  await expect(page.getByRole("heading", { name: "Change workflow execution" })).toBeVisible();
  const planning = page.getByRole("region", { name: "Stage 2: Planning" });
  await expect(planning.getByRole("listitem")).toHaveText(["Planning In Progress (passed)", "Approved", "Rejected", "Submitted for Review (passed)", "Requested for Information"]);
  await expect(page.getByRole("region", { name: "Stage 3: CAB evaluation" }).getByRole("listitem")).toHaveText(["Approval Pending (passed)", "Approved (passed)", "Rejected"]);
  await expect(page.getByRole("region", { name: "Stage 6: Close" }).locator("[aria-current=true]")).toHaveText("Completed");
  await expect(page.getByRole("region", { name: "Steps of this workflow" })).toContainText("Implementation: Completed: Moves by itself to Review: In Progress.");
});

test("a backed-out change fails its review and is cancelled once someone confirms", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const title = "E2E P404 Backed out";
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const url = await submitForReview(page, title);
  await approveTwice(browser, title);

  await page.goto(url);
  await page.getByLabel("Status in Implementation").selectOption({ label: "Back Out" });
  await page.locator("#status-comment").fill("The new switch dropped packets");
  await page.getByRole("button", { name: "Update status" }).click();
  // Back Out led to a failed review by itself; the cancel waits for a person.
  await expect(page.locator("[aria-current=step]")).toHaveText("Review");
  await expect(page.locator("#stage-status option:checked")).toHaveText("Failed");
  await expect(page.getByText("This step waits for someone to confirm it.")).toBeVisible();
  await page.getByRole("button", { name: "Move to Close: Cancelled" }).click();
  await expect(page.locator("[aria-current=step]")).toHaveText("Close");
  await expect(page.getByRole("button", { name: /^Move to / })).toHaveCount(0);
  await page.goto(`${url}/workflow?path=1`);
  await expect(page.getByRole("region", { name: "Stage 6: Close" }).locator("[aria-current=true]")).toHaveText("Cancelled");
  await expect(page.getByRole("region", { name: "Stage 5: Review" }).getByRole("listitem")).toHaveText(["In Progress", "Completed", "Failed (passed)"]);
});

test("a change on another workflow keeps its stage buttons and is offered none of these statuses", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/changes/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P404 Other workflow");
  await page.getByLabel("Change type").selectOption({ label: "Major" });
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P404 Other workflow" })).toBeVisible();
  await expect(page.locator("[aria-current=step]")).toHaveText("Submission");
  await page.getByRole("button", { name: "Move to Planning" }).click();
  await expect(page.locator("[aria-current=step]")).toHaveText("Planning");
  await expect(page.getByRole("button", { name: "Move to CAB evaluation" })).toBeVisible();
  await expect(page.locator("option", { hasText: "Submitted for Review" })).toHaveCount(0);
  await expect(page.locator("option", { hasText: "Planning In Progress" })).toHaveCount(0);
  await expect(page.getByText("In this workflow the status moves the change on.")).toHaveCount(0);
});
