import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible();
  return Number(page.url().match(/requests\/(\d+)/)![1]);
}

test("the request board shows columns by status and moves a card", async ({ page }) => {
  await asAdmin(page);
  const number = await newRequest(page, "E2E board card to move");
  await page.goto("/requests?view=all&q=E2E%20board%20card");
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "Board" }).click();
  await expect(page).toHaveURL(/layout=board/);
  const open = page.getByRole("region", { name: /^Open: \d+ requests$/ });
  await expect(open.getByRole("link", { name: "E2E board card to move" })).toBeVisible();

  const move = page.getByRole("combobox", { name: new RegExp(`^Move .*${number} to$`) });
  await move.selectOption({ label: "On Hold" });
  await page.getByRole("button", { name: "Move", exact: true }).first().click();
  await expect(page.getByRole("region", { name: /^On Hold: \d+ requests$/ }).getByRole("link", { name: "E2E board card to move" })).toBeVisible();

  // The list remembers nothing of the board; the layout is part of the address only.
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "List" }).click();
  await expect(page.getByRole("link", { name: "E2E board card to move" })).toBeVisible();
});

test("the scheduler shows my week and the team's availability", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/scheduler");
  await expect(page.getByRole("heading", { level: 1, name: "Scheduler" })).toBeVisible();
  await page.getByRole("link", { name: "Next week →" }).click();
  await expect(page).toHaveURL(/week=\d{4}-\d{2}-\d{2}/);
  await page.getByRole("navigation", { name: "Scheduler views" }).getByRole("link", { name: "Team availability" }).click();
  await expect(page.getByRole("rowheader", { name: "E2E Admin" })).toBeVisible();
});

test("my timesheet lists logged time and exports it", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/timesheets");
  await expect(page.getByRole("heading", { level: 1, name: /timesheet/i })).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Export CSV" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^timesheet-\d{4}-\d{2}-\d{2}\.csv$/);
});

test("saved reports are filed in folders", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/reports/lib/created-per-month");
  await page.getByRole("link", { name: "Customise" }).click();
  await page.getByRole("button", { name: "Show report" }).click();
  await page.getByLabel("Report name").fill("E2E Filed report");
  await page.getByRole("button", { name: "Save report" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Filed report" })).toBeVisible();
  await page.goto("/reports");
  await page.getByText("New folder", { exact: true }).click();
  await page.getByLabel("New folder name").fill("E2E Monthly");
  await page.getByRole("button", { name: "Add folder" }).click();
  await expect(page.getByRole("heading", { name: "E2E Monthly" })).toBeVisible();
  await page.getByLabel("Folder for E2E Filed report").selectOption({ label: "E2E Monthly" });
  // Wait for the move to be saved: the select shows the choice at once, and a reload too soon cuts the save off.
  const moved = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/reports"));
  await page.getByLabel("Folder for E2E Filed report").locator("xpath=..").getByRole("button", { name: "Move" }).click();
  await moved;
  // The report re-renders under its folder, so check where it is now, after a reload too.
  await expect(page.getByLabel("Folder for E2E Filed report")).not.toHaveValue("");
  await page.reload();
  await expect(page.getByLabel("Folder for E2E Filed report")).not.toHaveValue("");
});
