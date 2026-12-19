// Phase 394: choosing several things without Ctrl, one date style, and the audit log in words.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("several choices are ticked, and a plain click picks several in Setup", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/contracts/new");
  const list = page.getByRole("group", { name: "Also remind", exact: true });
  const boxes = list.getByRole("checkbox");
  await expect(boxes.first()).toBeVisible();
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await expect(list.getByRole("checkbox", { checked: true })).toHaveCount(2);
  const find = list.getByRole("searchbox", { name: "Find a choice" });
  if (await find.count()) {
    await expect(list.getByText("2 chosen")).toBeVisible();
    // Narrowing the list keeps what is ticked, and Enter there does not send the form.
    await find.fill("no one has this name");
    await expect(list.getByText("No choice has these words.")).toBeVisible();
    await find.press("Enter");
    await expect(page).toHaveURL(/\/contracts\/new/);
    await find.fill("");
    await expect(list.getByRole("checkbox", { checked: true })).toHaveCount(2);
  }

  // A Setup list: one click adds, another takes off. Nothing is saved.
  await page.goto("/admin/auto-assign");
  const select = page.locator("#excludeTechnicianIds");
  const options = select.locator("option");
  expect(await options.count()).toBeGreaterThan(1);
  const before = await select.evaluate((s: HTMLSelectElement) => s.selectedOptions.length);
  const states = await options.evaluateAll((os) => os.slice(0, 2).map((o) => (o as HTMLOptionElement).selected));
  await options.nth(0).click();
  await options.nth(1).click();
  expect(await options.evaluateAll((os) => os.slice(0, 2).map((o) => (o as HTMLOptionElement).selected))).toEqual(states.map((s) => !s));
  await options.nth(0).click();
  await options.nth(1).click();
  expect(await select.evaluate((s: HTMLSelectElement) => s.selectedOptions.length)).toBe(before);
});

test("days read in the desk's date style, and the audit log in words", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/contracts/new");
  const name = `E2E P394 ${Date.now()}`;
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Starts", { exact: true }).fill("2031-02-03");
  await page.getByLabel("Ends", { exact: true }).fill("2032-02-02");
  await page.getByRole("button", { name: "Add contract" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByText(/2031-02-03/)).toHaveCount(0);
  await expect(page.getByText(/3 Feb,? 2031/).first()).toBeVisible();

  await page.goto("/admin/audit-log?q=Contract+created&range=today");
  const operation = page.locator("tbody tr:not([data-day]) td:nth-child(3)");
  await expect(operation.first()).toHaveText("Contract created");
  await expect(operation.first()).toHaveAttribute("title", "contract.created");
  await expect(page.getByLabel("Record type").locator("option", { hasText: /^Contract$/ })).toHaveAttribute("value", "Contract");

  // The helpdesk's Home starts a request from the menu and the top bar; its own button is gone.
  await page.goto("/");
  await expect(page.locator("main").getByRole("link", { name: "New", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New", exact: true })).toBeVisible();
});
