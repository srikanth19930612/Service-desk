// Phase 63: the reference's contract tabs.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

test("a contract's tabs: child contracts, renewals and associations", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const add = async (name: string) => {
    await page.goto("/contracts/new");
    await page.getByLabel("Name").fill(name);
    await page.getByLabel("Starts", { exact: true }).fill(inDays(-100));
    await page.getByLabel("Ends", { exact: true }).fill(inDays(20));
    await page.getByRole("button", { name: "Add contract" }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    return page.url().split("?")[0];
  };
  await add("E2E P63 Branch support");
  const master = await add("E2E P63 Head office support");
  const tabs = page.getByRole("navigation", { name: "Sections" });
  for (const label of ["Details", "Associations", "Renewals", "Contract Relationship", "Conversations", "Contract Usage", "History"]) {
    await expect(tabs.getByRole("link", { name: label, exact: true })).toBeVisible();
  }

  // Associate Child Contract.
  await tabs.getByRole("link", { name: "Contract Relationship" }).click();
  await page.getByLabel("Child contract").selectOption({ label: (await page.getByLabel("Child contract").locator("option", { hasText: "E2E P63 Branch support" }).first().textContent())! });
  await page.getByRole("button", { name: "Associate Child Contract" }).click();
  await expect(page.getByRole("cell", { name: /E2E P63 Branch support/ })).toBeVisible();

  // Renew, then the renewal lists in its Renewals tab.
  await page.goto(`${master}?tab=renewals`);
  await page.getByLabel("New end date").fill(inDays(400));
  await page.getByRole("button", { name: "Renew" }).click();
  await expect(page.getByText(/Renewal of/).first()).toBeVisible();
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Renewals" }).click();
  await expect(page.getByRole("cell", { name: "E2E P63 Head office support" }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "E2E Admin" })).toBeVisible();

  // Associations has its three lists.
  await page.goto(`${master}?tab=associations`);
  const sub = page.getByRole("navigation", { name: "Associations" });
  for (const label of ["Assets", "Software Licenses", "Purchase Orders"]) await expect(sub.getByRole("link", { name: label, exact: true })).toBeVisible();
  await page.goto(`${master}?tab=associations&sub=purchases`);
  await expect(page.getByText("No purchase orders associated.")).toBeVisible();
});
