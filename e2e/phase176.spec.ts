// Phase 176: a project's Milestones tab, as the reference has it: its views, the cards and the
// List view, Quick add, Close, Pick up and Delete on the selected milestones, and the milestone
// order (global setup removes the "E2E " projects).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Days in the desk's time zone (the dev server's default), as the tab counts them.
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: process.env.APP_TIME_ZONE || "Asia/Kolkata" });

async function addMilestone(page: Page, title: string, due: string) {
  await page.getByLabel("Milestone", { exact: true }).fill(title);
  await page.getByLabel("Due", { exact: true }).fill(due);
  await page.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("link", { name: title })).toBeVisible();
}

test("the Milestones tab: views, cards and list, quick add, close, pick up, delete and order", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P176 Office move");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /E2E P176 Office move/ })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];

  await page.goto(`${projectUrl}?tab=plan`);
  await addMilestone(page, "E2E Pack the boxes", inDays(-2));
  await addMilestone(page, "E2E Move the desks", inDays(10));

  // The tab's views: one milestone two days late, one on track.
  await page.goto(`${projectUrl}?tab=milestones`);
  const views = page.getByRole("navigation", { name: "Milestone views" });
  await expect(views.getByRole("link", { name: /^All milestones 2$/ })).toHaveAttribute("aria-current", "page");
  const card = (title: string) => page.getByRole("row").filter({ hasText: title });
  await expect(card("E2E Pack the boxes")).toContainText("(2 days delay)");
  await expect(card("E2E Move the desks")).toContainText("(On schedule)");
  await expect(card("E2E Move the desks")).toContainText("Milestone order");
  await views.getByRole("link", { name: /^Overdue 1$/ }).click();
  await expect(page.getByRole("link", { name: "E2E Pack the boxes", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E Move the desks", exact: true })).toHaveCount(0);

  // Quick add: a title only.
  await views.getByRole("link", { name: /^All milestones/ }).click();
  await page.getByLabel("Quick add a milestone").fill("E2E Unpack");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("Milestone added.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("link", { name: "E2E Unpack", exact: true })).toBeVisible();

  // Close the late one: it moves to Completed with delay.
  await card("E2E Pack the boxes").getByRole("checkbox").check();
  await page.getByRole("button", { name: "Close selected milestones" }).click();
  await expect(page.getByText("1 milestone(s) closed.")).toBeVisible({ timeout: 15_000 });
  await views.getByRole("link", { name: /^Completed with delay 1$/ }).click();
  await expect(page.getByRole("link", { name: "E2E Pack the boxes", exact: true })).toBeVisible();

  // Pick up: the manager takes the milestone.
  await views.getByRole("link", { name: /^All milestones/ }).click();
  await card("E2E Move the desks").getByRole("checkbox").check();
  await page.getByRole("button", { name: "Pick up selected milestones" }).click();
  await expect(page.getByText("1 milestone(s) picked up.")).toBeVisible({ timeout: 15_000 });
  await expect(card("E2E Move the desks")).toContainText("E2E Admin");

  // The order: Unpack moves up one place, before Move the desks.
  await page.getByRole("button", { name: "Move E2E Unpack up" }).click();
  await expect(page.locator("tbody tr").getByRole("link", { name: /^E2E / })).toHaveText(["E2E Pack the boxes", "E2E Unpack", "E2E Move the desks"]);

  // The List view: title, status, priority, owner, schedule end and tasks.
  await page.getByRole("navigation", { name: "Milestone layout" }).getByRole("link", { name: "List view" }).click();
  await expect(page).toHaveURL(/mlayout=table/);
  for (const name of ["Title", "Status", "Priority", "Owned by", "Schedule end", "Tasks"]) await expect(page.getByRole("columnheader", { name, exact: true })).toBeVisible();
  await expect(card("E2E Pack the boxes")).toContainText("Closed");

  // Delete asks first; the milestone goes (to the trash, Phase 190).
  page.on("dialog", (d) => d.accept());
  await card("E2E Unpack").getByRole("checkbox").check();
  await page.getByRole("button", { name: "Delete selected milestones" }).click();
  await expect(page.getByText("1 milestone(s) moved to the trash.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("link", { name: "E2E Unpack", exact: true })).toHaveCount(0);
});
