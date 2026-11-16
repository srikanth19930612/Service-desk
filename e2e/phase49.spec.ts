// Phase 49: the reference's project notification rules, the milestone page and project comments.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const said = (page: Page, text: string) => page.getByRole("paragraph").filter({ hasText: text });

test("the project rules list the reference's project and milestone events", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/notifications?module=project");
  for (const label of [
    "Project given to its owner",
    "Project moved to a new owner",
    "Comment on a project",
    "Project comment reply edited",
    "Project from a change closed or canceled",
    "Milestone given to its owner",
    "Milestone closed",
    "All milestones closed",
    "Milestone rescheduled",
    "Your milestone rescheduled",
    "Milestone projected end changed",
    "Reply to a milestone comment",
  ]) {
    await expect(page.getByRole("link", { name: label, exact: true })).toBeVisible();
  }
});

test("a milestone has its own page with details, comments and history, and can be closed and deleted", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/projects/new");
  await page.getByLabel("Title").fill("E2E P49 Branch network refresh");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P49 Branch network refresh" })).toBeVisible();
  const projectUrl = new URL(page.url()).pathname;

  await page.getByRole("link", { name: "New milestone with all its details" }).click();
  await page.getByLabel("Title").fill("E2E P49 Core switches");
  await page.getByLabel("Description").fill("Swap the core switches at the head office.");
  await page.getByLabel("Schedule start").fill("2026-11-02");
  await page.getByLabel("Schedule end").fill("2026-11-06");
  await page.getByLabel("Estimated hours").fill("24");
  await page.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P49 Core switches" })).toBeVisible();
  await expect(page.getByText("Swap the core switches at the head office.")).toBeVisible();
  await expect(page.getByRole("definition").filter({ hasText: "2026-11-06" })).toBeVisible();

  // Rescheduling shows in the milestone's own history.
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await page.getByLabel("Schedule end").fill("2026-11-09");
  await page.getByLabel("Projected end").fill("2026-11-10");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("definition").filter({ hasText: "2026-11-09" })).toBeVisible();
  const milestoneUrl = new URL(page.url()).pathname;
  await page.goto(`${milestoneUrl}?tab=history`);
  await expect(page.getByText("Schedule end").first()).toBeVisible();

  // Comments on the milestone, with a reply.
  await page.goto(`${milestoneUrl}?tab=comments`);
  await page.getByRole("textbox", { name: "Comment" }).fill("E2E P49 Maintenance window is booked.");
  await page.getByRole("button", { name: "Add comment" }).click();
  await expect(page.getByText("Comment added.")).toBeVisible();
  await page.reload();
  const thread = page.getByRole("listitem").filter({ hasText: "E2E P49 Maintenance window is booked." }).first();
  await thread.getByText("Reply", { exact: true }).click();
  await thread.getByRole("textbox", { name: "Comment" }).fill("E2E P49 Spares are on site.");
  await thread.getByRole("button", { name: "Add reply" }).click();
  await expect(page.getByText("Reply added.")).toBeVisible();
  await expect(said(page, "E2E P49 Spares are on site.")).toBeVisible();
  // No requester lock on project comments.
  await expect(page.getByLabel("Show this comment to requesters")).toHaveCount(0);

  // The project's own comments are separate.
  await page.goto(`${projectUrl}?tab=comments`);
  await expect(said(page, "E2E P49 Maintenance window is booked.")).toHaveCount(0);
  await page.getByRole("textbox", { name: "Comment" }).fill("E2E P49 Kick-off on Monday.");
  await page.getByRole("button", { name: "Add comment" }).click();
  await expect(said(page, "E2E P49 Kick-off on Monday.")).toBeVisible();

  // Close, then delete, from the milestone page.
  await page.goto(milestoneUrl);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reopen", exact: true })).toBeVisible();
  await expect(page.locator("aside").getByText("Closed", { exact: true })).toBeVisible();
  // Phase 197: Delete milestone is a header button, as in the reference.
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete milestone" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P49 Branch network refresh" })).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E P49 Core switches" })).toHaveCount(0);
});

test("a change linked to a project says whether it started the project, and only one does", async ({ page }) => {
  await asAdmin(page);
  const numbers: string[] = [];
  for (const title of ["E2E P49 Order the storage", "E2E P49 Move the backups"]) {
    await page.goto("/changes/new");
    await page.getByLabel("Title").fill(title);
    await page.getByRole("button", { name: "Create change" }).click();
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    numbers.push(new URL(page.url()).pathname.split("/").pop()!);
  }
  await page.goto("/projects/new");
  await page.getByLabel("Title").fill("E2E P49 Storage upgrade");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P49 Storage upgrade" })).toBeVisible();
  await page.goto(`${new URL(page.url()).pathname}?tab=associations`);
  await expect(page.getByLabel("Relationship")).toHaveValue("CAUSED");
  await page.getByLabel("Change number").fill(numbers[0]);
  await page.getByLabel("Relationship").selectOption("INITIATED");
  await page.getByRole("button", { name: "Link change" }).click();
  await expect(page.getByRole("row").filter({ hasText: "E2E P49 Order the storage" }).getByRole("cell", { name: "Started this project" })).toBeVisible();
  // A second change cannot also have started it.
  await page.getByLabel("Change number").fill(numbers[1]);
  await page.getByLabel("Relationship").selectOption("INITIATED");
  await page.getByRole("button", { name: "Link change" }).click();
  await expect(page.getByText("Another change already started this project. Detach it first.")).toBeVisible();
  await page.getByLabel("Relationship").selectOption("CAUSED");
  await page.getByRole("button", { name: "Link change" }).click();
  await expect(page.getByRole("row").filter({ hasText: "E2E P49 Move the backups" }).getByRole("cell", { name: "Caused by this project" })).toBeVisible();
});
