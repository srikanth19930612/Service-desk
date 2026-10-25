// Phase 98: the organisation's date and time format, chosen in Instance settings and shown on
// the pages; put back afterwards.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function choose(page: Page, format: string) {
  await page.goto("/admin/instance");
  await page.getByLabel("Date and time format").selectOption(format);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Instance settings saved.")).toBeVisible();
}

test("dates follow the organisation's date and time format", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/instance");
  const before = await page.getByLabel("Date and time format").inputValue();
  try {
    await choose(page, "yyyy-MM-dd HH:mm:ss");
    await page.goto("/requests");
    await expect(page.getByRole("cell", { name: /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/ }).first()).toBeVisible();
  } finally {
    await choose(page, before);
  }
  await page.goto("/requests");
  await expect(page.getByRole("cell", { name: /^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{1,2}:\d{2} [ap]m$/ }).first()).toBeVisible();
});
