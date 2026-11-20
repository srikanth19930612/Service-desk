import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("the report library is grouped in folders and its new reports open", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/reports");
  for (const folder of ["Request metrics", "Time spent", "Asset loans", "Projects", "SLA violated requests"]) {
    // Exact: other folders' names hold these words too ("Request time spent").
    await expect(page.getByRole("heading", { level: 3, name: folder, exact: true })).toBeVisible();
  }
  await page.getByRole("link", { name: "First-call resolution by technician" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "First-call resolution by technician" })).toBeVisible();
  await page.goto("/reports");
  await page.getByRole("link", { name: "Estimated against actual hours" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Estimated against actual hours" })).toBeVisible();
});
