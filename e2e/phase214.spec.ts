import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 214: Table settings' Display density, as the reference has it: Compact or Comfort rows,
// kept for the person and apart for each list (Comfort, the rows lists always had, until chosen).

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

async function setDensity(page: Page, label: "Compact" | "Comfort") {
  await expect(async () => {
    await openDetails(menu(page, "table-settings"));
    await expect(menu(page, "table-settings").getByLabel("Display density")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await menu(page, "table-settings").getByLabel("Display density").selectOption({ label });
  await menu(page, "table-settings").getByRole("button", { name: "Save density" }).click();
  await expect(menu(page, "table-settings").getByText(`${label} rows.`)).toBeVisible({ timeout: 15_000 });
}

test("each list keeps its own display density for the person", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // The problem list's List view: Comfort until chosen, then Compact across a reload.
  await page.goto("/problems?view=all&layout=table");
  const table = page.locator("table").filter({ has: page.getByRole("columnheader", { name: "Problem ID" }) });
  await expect(table).not.toHaveAttribute("data-density", "compact");
  await setDensity(page, "Compact");
  await page.reload();
  await expect(table).toHaveAttribute("data-density", "compact");

  // The request list is a list of its own: still Comfort.
  await page.goto("/requests?view=all");
  await expect(page.locator("table").first()).not.toHaveAttribute("data-density", "compact");
  await setDensity(page, "Compact");
  await page.reload();
  await expect(page.locator("table").first()).toHaveAttribute("data-density", "compact");
  await setDensity(page, "Comfort");

  // Back to Comfort on the problem list too.
  await page.goto("/problems?view=all&layout=table");
  await setDensity(page, "Comfort");
  await page.reload();
  await expect(table).not.toHaveAttribute("data-density", "compact");
});
