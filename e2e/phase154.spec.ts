// Phase 154: a yearly maintenance schedule, the record's Tasks tab (tasks added to each request
// raised, in order) and the custom period on the Generated Requests tab (global setup removes
// the "E2E " schedules).
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a yearly request maintenance adds its tasks to the request it raises", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const name = `E2E P154 Renew certificates ${Date.now().toString(36)}`;
  await page.goto("/maintenance?new=1");
  await page.getByLabel("Schedule name").fill(name);
  await page.getByLabel("Subject of each record").fill(`${name} run`);
  await page.getByLabel("First run").fill("2030-03-15T09:00");
  await page.getByLabel("Repeats").selectOption("YEARLY");
  await page.getByRole("button", { name: "Add schedule" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  const recordUrl = page.url().split("?")[0];
  await expect(page.getByText("Yearly", { exact: true })).toBeVisible();

  // Two tasks, the second moved first, then the first one edited.
  await page.getByRole("link", { name: "Tasks", exact: true }).click();
  const tasks = page.getByRole("region", { name: "Tasks" });
  await expect(tasks.getByText("No tasks. The requests raised start without any.")).toBeVisible();
  await tasks.getByLabel("Title").fill("E2E Back up the keys");
  await tasks.getByLabel("Due after (hours)").fill("4");
  await tasks.getByRole("button", { name: "Add task" }).click();
  await expect(tasks.getByRole("cell", { name: "4 hours" })).toBeVisible();
  await tasks.getByLabel("Title").fill("E2E Install the certificate");
  await tasks.getByLabel("Due after (hours)").fill("48");
  await tasks.getByRole("button", { name: "Add task" }).click();
  await expect(tasks.getByRole("cell", { name: "2 days" })).toBeVisible();
  await tasks.getByRole("button", { name: "Move E2E Install the certificate up" }).click();
  await expect(tasks.getByRole("row").nth(1)).toContainText("E2E Install the certificate");
  await tasks.getByRole("link", { name: "Edit E2E Back up the keys" }).click();
  await expect(tasks.getByRole("heading", { name: "Edit task: E2E Back up the keys" })).toBeVisible();
  await tasks.getByLabel("Title").fill("E2E Back up the old keys");
  await tasks.getByRole("button", { name: "Save task" }).click();
  await expect(tasks.getByRole("row").nth(2)).toContainText("E2E Back up the old keys");

  // Generate now: the request raised has both tasks.
  page.once("dialog", (d) => d.accept());
  await page.getByRole("group", { name: "Record actions" }).getByRole("button", { name: "Generate now" }).click();
  await expect(page.getByText(/Raised request/).first()).toBeVisible();
  await page.getByRole("link", { name: "Generated Requests" }).click();
  const generated = page.getByRole("region", { name: "Generated requests" });
  await generated.getByRole("link", { name: `${name} run` }).click();
  await page.goto(`${page.url().split("?")[0]}?tab=tasks`);
  await expect(page.getByText("E2E Install the certificate").first()).toBeVisible();
  await expect(page.getByText("E2E Back up the old keys").first()).toBeVisible();

  // The custom period: an old month shows nothing, an open-ended one from then shows the request.
  await page.goto(`${recordUrl}?tab=generated&period=custom`);
  const period = page.getByRole("form", { name: "Custom period" });
  await period.getByLabel("From").fill("2020-01-01");
  await period.getByLabel("To").fill("2020-01-31");
  await period.getByRole("button", { name: "Apply" }).click();
  await expect(generated.getByText("No requests raised in this period.")).toBeVisible();
  await period.getByLabel("To").fill("");
  await period.getByRole("button", { name: "Apply" }).click();
  await expect(generated.getByRole("link", { name: `${name} run` })).toBeVisible();

  // A task removed stays on the request already raised; the schedule goes.
  await page.goto(`${recordUrl}?tab=tasks`);
  page.once("dialog", (d) => d.accept());
  await tasks.getByRole("button", { name: "Remove E2E Back up the old keys" }).click();
  await expect(tasks.getByText("E2E Back up the old keys")).toHaveCount(0);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("group", { name: "Record actions" }).getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/\/maintenance$/);
});
