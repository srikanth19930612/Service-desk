import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("a person moves a tab under More, then goes back to the organisation's tabs; notifications have do not disturb", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/account");
  await page.getByLabel("Reports under More").check();
  await page.getByRole("button", { name: "Save tabs" }).click();
  await expect(page.getByText("Tabs saved.")).toBeVisible();
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Modules" });
  await expect(nav.getByRole("link", { name: "Reports", exact: true })).toBeHidden();
  await nav.getByText("More", { exact: true }).click();
  await expect(nav.getByRole("link", { name: "Reports", exact: true })).toBeVisible();

  await page.goto("/account");
  await page.getByLabel("Go back to the organisation's tabs").check();
  await page.getByRole("button", { name: "Save tabs" }).click();
  await expect(page.getByText("Back to the organisation's tabs.")).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Modules" }).getByRole("link", { name: "Reports", exact: true })).toBeVisible();

  await page.goto("/notifications");
  await page.getByRole("button", { name: "Do not disturb" }).click();
  await expect(page.getByText(/Do not disturb is on/)).toBeVisible();
  await page.getByRole("button", { name: "Turn off do not disturb" }).click();
  await expect(page.getByText(/Do not disturb is on/)).toHaveCount(0);

  await page.goto("/admin/appearance");
  await expect(page.getByRole("heading", { level: 1, name: "Appearance and navigation" })).toBeVisible();
  await expect(page.getByLabel("Let people choose their own look and tabs")).toBeChecked();
});
