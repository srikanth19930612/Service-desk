// Phase 55: a task's own page, with comments and history.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const said = (page: Page, text: string) => page.getByRole("paragraph").filter({ hasText: text });

async function pickRequester(page: Page, text: string) {
  await page.getByRole("combobox", { name: "Requester" }).fill(text);
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
}

test("a task opens on its own page from the record and from Activities, and takes comments", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/requests/new");
  await pickRequester(page, "E2E Requester");
  await page.getByLabel("Subject *").fill("E2E P55 Printer jam");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P55 Printer jam" })).toBeVisible();
  const requestUrl = new URL(page.url()).pathname;
  await page.goto(`${requestUrl}?tab=tasks`);
  await page.getByLabel("Title").fill("E2E P55 Order toner");
  await page.getByRole("button", { name: "Add task" }).click();
  await page.getByRole("link", { name: "E2E P55 Order toner" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P55 Order toner" })).toBeVisible();
  await expect(page.getByRole("link", { name: /E2E P55|INC-|SR-/ }).first()).toBeVisible();
  const taskUrl = new URL(page.url()).pathname;
  expect(taskUrl).toMatch(/^\/tasks\/request\//);

  await page.goto(`${taskUrl}?tab=comments`);
  await page.getByRole("textbox", { name: "Comment" }).fill("E2E P55 Toner is on order.");
  await page.getByRole("button", { name: "Add comment" }).click();
  await expect(page.getByText("Comment added.")).toBeVisible();
  await page.reload();
  const thread = page.getByRole("listitem").filter({ hasText: "E2E P55 Toner is on order." }).first();
  await thread.getByText("Reply", { exact: true }).click();
  await thread.getByRole("textbox", { name: "Comment" }).fill("E2E P55 Arrives Friday.");
  await thread.getByRole("button", { name: "Add reply" }).click();
  await expect(page.getByText("Reply added.")).toBeVisible();
  await expect(said(page, "E2E P55 Arrives Friday.")).toBeVisible();

  await page.goto(`${taskUrl}?tab=history`);
  await expect(page.getByText("Task added")).toBeVisible();
  await expect(page.getByText("Reply added")).toBeVisible();

  // Activities lists it, the title opening the task and the record still one click away.
  await page.goto("/activities?view=all");
  const row = page.getByRole("row").filter({ hasText: "E2E P55 Order toner" });
  await expect(row.getByRole("link", { name: "E2E P55 Order toner" })).toHaveAttribute("href", taskUrl);
  await expect(row.getByRole("link", { name: /E2E P55 Printer jam/ })).toHaveAttribute("href", `${requestUrl}?tab=tasks`);
});
