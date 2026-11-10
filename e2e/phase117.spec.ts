// Phase 117: a new additional field made from the designers. The template page adds a request
// field and lists it in both designers; a task layout page adds a task field and lists it. The
// request field is switched off afterwards (global setup removes the task field).
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("the designers add a new additional field and list it to place", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // The template page: a request field, shown to requesters, as a row in both designers.
  await page.goto("/admin/templates/new");
  await page.getByLabel("Field label").fill("E2E P117 Badge");
  await page.getByLabel("Field type").selectOption("TEXT");
  await page.getByLabel("Show to requesters in the self-service portal").check();
  await page.getByRole("button", { name: "Add field" }).click();
  await expect(page).toHaveURL(/\/admin\/templates\/new$/);
  try {
    const row = "E2E P117 Badge (additional field)";
    await expect(page.getByLabel(`Section of ${row}`, { exact: true })).toHaveValue("");
    await expect(page.getByLabel(`Requester section of ${row}`, { exact: true })).toHaveValue("");
    await page.goto("/admin/custom-fields");
    await expect(page.getByRole("link", { name: "E2E P117 Badge" })).toBeVisible();

    // A task layout page: a pick list for tasks.
    await page.goto("/admin/task-layouts/standard");
    await page.getByLabel("Field label").fill("E2E P117 Crew");
    await page.getByLabel("Field type").selectOption("SELECT");
    await page.getByLabel("Options (pick lists, one per line)").fill("Day shift\nNight shift");
    await page.getByRole("button", { name: "Add field" }).click();
    await expect(page).toHaveURL(/\/admin\/task-layouts\/standard$/);
    await expect(page.getByLabel("Section of E2E P117 Crew (additional field)")).toHaveValue("");
    // A pick list without options is refused.
    await page.getByLabel("Field label").fill("E2E P117 Empty");
    await page.getByLabel("Field type").selectOption("SELECT");
    await page.getByRole("button", { name: "Add field" }).click();
    await expect(page.getByText("Add at least one option, one per line.")).toBeVisible();
  } finally {
    await page.goto("/admin/custom-fields");
    await page.getByRole("link", { name: "E2E P117 Badge" }).click();
    await page.getByLabel("Active").uncheck();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/\/admin\/custom-fields$/);
  }
});
