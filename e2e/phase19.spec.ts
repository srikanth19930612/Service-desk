import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openMenuItem, pickAndWait, pickTemplate, signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("users are imported from a CSV after a check", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/users/import");
  const csv = "name,email,type,job title\nE2E Imported Person,e2e-imported@e2e.test,requester,Analyst\n";
  await page.getByLabel("CSV file").setInputFiles({ name: "people.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(page.getByText("All 1 rows look fine. Press Import to write them.")).toBeVisible();
  await page.getByRole("button", { name: "Import" }).click();
  await expect(page.getByText("Imported 1 rows: 1 new, 0 updated.")).toBeVisible();
  await page.goto("/admin/users?type=REQUESTER&q=E2E%20Imported");
  await expect(page.getByText("E2E Imported Person").first()).toBeVisible();
});

test("text size, dashboard filter, mailbox, problem print and reminders, solution templates", async ({ page }) => {
  await asAdmin(page);
  // The size of a real piece of text, not only the setting, must grow.
  const tabSize = async () => parseFloat(await page.getByRole("link", { name: "My work", exact: true }).first().evaluate((e) => getComputedStyle(e).fontSize));
  // Start from normal: the organisation's own default may be another size.
  await page.goto("/account");
  await page.getByLabel("Text size").selectOption("normal");
  await page.getByRole("button", { name: "Save appearance" }).click();
  await expect(page.getByText("Appearance saved.")).toBeVisible();
  await page.goto("/");
  const normalSize = await tabSize();
  await page.goto("/account");
  await page.getByLabel("Text size").selectOption("large");
  await page.getByRole("button", { name: "Save appearance" }).click();
  await expect(page.getByText("Appearance saved.")).toBeVisible();
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-font", "large");
  expect(await tabSize()).toBeGreaterThan(normalSize);
  await page.goto("/account");
  await page.getByLabel("Text size").selectOption("normal");
  await page.getByRole("button", { name: "Save appearance" }).click();
  await expect(page.getByText("Appearance saved.")).toBeVisible();

  await page.goto("/dashboard");
  // The Site filter sends itself when it changes.
  await pickAndWait(page, page.getByLabel("Site"), "Head Office", /site=/);
  await expect(page.getByRole("link", { name: "Clear" })).toBeVisible();
  await expect(page.getByText("Awaiting my update")).toBeVisible();

  await page.goto("/admin/mailbox?tab=sent");
  await expect(page.getByRole("heading", { level: 1, name: "Mailbox" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Mailbox folders" }).getByRole("link", { name: /Failed/ })).toBeVisible();

  await page.goto("/problems/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E Printable problem");
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Printable problem" })).toBeVisible();
  await openMenuItem(page, "reminder");
  await page.locator('details[data-item="reminder"]').getByLabel("Summary").fill("E2E check the problem");
  await page.getByRole("button", { name: "Remind me" }).click();
  await expect(page.getByText("Reminder set.")).toBeVisible();
  const printHref = await page.getByRole("link", { name: "Print" }).getAttribute("href");
  await page.goto(printHref!);
  await expect(page.getByRole("heading", { level: 1, name: "E2E Printable problem" })).toBeVisible();

  await page.goto("/solutions/new");
  await pickTemplate(page, "How-to article");
  // A rich-text editor since Phase 169: its text, not a value.
  await expect(page.getByLabel("Solution", { exact: true })).toHaveText(/Symptoms:/);
});
