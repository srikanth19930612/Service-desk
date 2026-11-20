import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function asAdmin(page: Page) {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
}

async function pickRequester(page: Page, text: string) {
  await page.getByRole("combobox", { name: "Requester" }).fill(text);
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
}

/** Ticks or unticks the task closure rule's "Estimated effort" box and saves. */
async function setTaskRule(page: Page, on: boolean) {
  await page.goto("/admin/closure-rules?tab=task");
  const box = page.getByLabel("Estimated effort");
  if (on) await box.check();
  else await box.uncheck();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Closure rules saved.")).toBeVisible();
}

test("closure rules have a tab per module, and a task needs its mandatory fields before completing", async ({ page }) => {
  test.setTimeout(120_000);
  await asAdmin(page);
  await page.goto("/admin/closure-rules");
  for (const tab of ["Request", "Problem", "Change", "Release", "Purchase order", "Task"]) {
    await expect(page.getByRole("link", { name: `${tab} closure rules` })).toBeVisible();
  }
  await expect(page.getByText("Mandatory fields for closing a request")).toBeVisible();
  await page.getByRole("link", { name: "Change closure rules" }).click();
  await expect(page.getByText("Mandatory fields for the Planning stage")).toBeVisible();

  await setTaskRule(page, true);
  try {
    await page.goto("/requests/new");
    await pickRequester(page, "E2E Requester");
    await page.getByLabel("Subject *").fill("E2E p34 task closure");
    await page.getByRole("button", { name: "Create request" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "E2E p34 task closure" })).toBeVisible();
    await page.goto(`${page.url()}?tab=tasks`);
    await page.getByLabel("Title").fill("E2E p34 swap the toner");
    await page.getByRole("button", { name: "Add task" }).click();
    await expect(page.getByText("Task saved.")).toBeVisible();
    await page.getByRole("button", { name: "Complete" }).click();
    await expect(page.getByText(/Fill in Estimated effort before completing this task/)).toBeVisible();
    const row = page.getByRole("row").filter({ hasText: "E2E p34 swap the toner" });
    await row.getByText("Edit details").click();
    await row.getByLabel("Effort hours").fill("2");
    await row.getByRole("button", { name: "Save task" }).click();
    await expect(page.getByText("Effort 2h")).toBeVisible();
    await page.getByRole("button", { name: "Complete" }).click();
    await expect(page.getByText("Completed", { exact: true })).toBeVisible();
  } finally {
    await setTaskRule(page, false);
  }
});

test("problem and asset life cycles are set up next to the request ones", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/life-cycles?module=problem");
  await expect(page.getByRole("heading", { level: 1, name: "Life cycles" })).toBeVisible();
  await page.getByRole("link", { name: "New life cycle" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New problem life cycle" })).toBeVisible();
  await page.getByLabel("Name").fill("E2E p34 analysis first");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E p34 analysis first" })).toBeVisible();
  await page.getByLabel("From", { exact: true }).selectOption({ label: "Open" });
  await page.getByLabel("To", { exact: true }).selectOption({ label: "In progress" });
  await page.getByLabel("Button text").fill("Analyse root cause");
  await page.getByRole("button", { name: "Add move" }).click();
  await expect(page.getByRole("cell", { name: "Analyse root cause" })).toBeVisible();

  await page.goto("/admin/life-cycles?module=asset");
  await page.getByRole("link", { name: "New life cycle" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New asset life cycle" })).toBeVisible();
  await expect(page.getByText("Applies to these product types")).toBeVisible();
});

test("form rules cover problems, changes and releases", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/form-rules?module=PROBLEM");
  await expect(page.getByRole("link", { name: "Problem", exact: true })).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "New form rule" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New problem form rule" })).toBeVisible();
  await expect(page.getByText("Execute on")).toBeVisible();
  await page.getByLabel("Name").fill("E2E p34 problem rule");
  await page.getByRole("combobox", { name: "Action 1", exact: true }).selectOption("require");
  await page.getByLabel("Field for action 1").selectOption({ label: "Group" });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/form-rules\?module=PROBLEM/);
  await expect(page.getByRole("link", { name: "E2E p34 problem rule" })).toBeVisible();
  // The problem form now asks for a group.
  await page.goto("/problems/new");
  await page.getByLabel("Title").fill("E2E p34 rule check");
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByText("Fill in the required fields.")).toBeVisible();
  // Remove the rule again so later tests can create problems without a group.
  page.on("dialog", (d) => d.accept());
  await page.goto("/admin/form-rules?module=PROBLEM");
  await page.getByRole("link", { name: "E2E p34 problem rule" }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/form-rules(\?|$)/);
});

test("request settings ask for status reasons and approval options", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/request-settings");
  await expect(page.getByLabel("Ask for a reason when the status changes")).toBeVisible();
  await expect(page.getByLabel(/Prevent adding worklogs to closed requests/)).toBeVisible();
  await expect(page.getByLabel(/Approve automatically when the approver is the requester/)).toBeVisible();
  await expect(page.getByLabel(/Remind pending approvers on this many consecutive operational days/)).toBeVisible();
  await page.goto("/admin/notifications");
  await expect(page.getByText("Junk notification filter")).toBeVisible();
  await page.goto("/requests?view=reportees");
  await expect(page.getByRole("heading", { name: "Raised by my direct reportees" })).toBeVisible();
});
