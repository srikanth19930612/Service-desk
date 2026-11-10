import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible();
}

async function selectAll(page: Page, count: number) {
  await expect(async () => {
    await page.getByRole("checkbox", { name: "Select all" }).check();
    await expect(page.getByText(`${count} selected`)).toBeVisible({ timeout: 1000 });
  }).toPass();
}

test("selected requests get a field set, then are merged into the oldest", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await newRequest(page, "E2E Bulk one");
  await newRequest(page, "E2E Bulk two");

  await page.goto("/requests?view=all&q=E2E%20Bulk");
  await selectAll(page, 2);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Field", { exact: true }).selectOption("priorityId");
  await page.getByLabel("Value", { exact: true }).selectOption({ label: "High" });
  await page.getByRole("button", { name: "Apply to selected" }).click();
  await expect(page.getByText("2 request(s) updated.")).toBeVisible();

  await page.goto("/requests?view=all&q=E2E%20Bulk");
  await selectAll(page, 2);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(page.getByText(/1 request\(s\) merged into #\d+\./)).toBeVisible();
});
