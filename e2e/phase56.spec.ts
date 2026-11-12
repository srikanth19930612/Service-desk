// Phase 56: preceding tasks, time on tasks, and Close / Pick up / Delete on the task page.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

async function pickRequester(page: Page, text: string) {
  await page.getByRole("combobox", { name: "Requester" }).fill(text);
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
}

test("a task waits on another, takes time, closes, and is picked up from its page", async ({ page }) => {
  test.setTimeout(120_000);
  await asAdmin(page);
  await page.goto("/requests/new");
  await pickRequester(page, "E2E Requester");
  await page.getByLabel("Subject *").fill("E2E P56 New starter kit");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P56 New starter kit" })).toBeVisible();
  const requestUrl = new URL(page.url()).pathname;
  for (const title of ["E2E P56 Order laptop", "E2E P56 Set up laptop"]) {
    await page.goto(`${requestUrl}?tab=tasks`);
    // The tasks already there have (hidden) edit forms with their own Title.
    await page.getByLabel("Title").filter({ visible: true }).fill(title);
    await page.getByRole("button", { name: "Add task" }).click();
    await expect(page.getByRole("link", { name: title })).toBeVisible();
  }

  // The second waits on the first.
  await page.getByRole("link", { name: "E2E P56 Set up laptop" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P56 Set up laptop" })).toBeVisible();
  const second = new URL(page.url()).pathname;
  await page.goto(`${second}?tab=dependency`);
  await page.getByLabel("Preceding task").selectOption({ label: "E2E P56 Order laptop" });
  await page.getByRole("button", { name: "Add preceding task" }).click();
  await expect(page.getByRole("link", { name: "E2E P56 Order laptop" })).toBeVisible();

  // The first lists it as dependent; time is logged on it, then it is closed.
  await page.getByRole("link", { name: "E2E P56 Order laptop" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P56 Order laptop" })).toBeVisible();
  const first = new URL(page.url()).pathname;
  await page.goto(`${first}?tab=dependency`);
  await expect(page.getByRole("link", { name: "E2E P56 Set up laptop" })).toBeVisible();
  await page.goto(`${first}?tab=worklogs`);
  await page.getByLabel("Hours").fill("1.5");
  await page.getByRole("button", { name: "Add worklog" }).click();
  await expect(page.getByText("Time logged.")).toBeVisible();
  await expect(page.getByText(/Time spent: 1h 30m/)).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator("aside").getByText("Completed", { exact: true })).toBeVisible();

  // Pick up the second.
  await page.goto(second);
  await page.getByRole("button", { name: "Pick up" }).click();
  await expect(page.locator("aside").getByText("E2E Admin")).toBeVisible();

  // Delete it: back to the request.
  await page.locator("summary", { hasText: "Actions" }).click();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete task" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P56 New starter kit" })).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E P56 Set up laptop" })).toHaveCount(0);
});
