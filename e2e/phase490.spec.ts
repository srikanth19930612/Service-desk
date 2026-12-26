// Phase 490: the requester's dropdowns, as a requester and an administrator use them. The portal's
// form offers the sub categories of the category, the issue types of the sub category and the makes
// of the category; what must be picked is asked for; the technician sees it. In Setup the values are
// renamed, reordered and switched off, and the form follows.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

const run = randomBytes(4).toString("hex");
const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/p490-tasks.ts", ...args], { env: process.env, shell: true, encoding: "utf8" });
const choices = (page: Page, label: string) => page.getByLabel(label).locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).label).filter((l) => !/^(—|Choose)/.test(l)));
const DOORS = `E2E P490 ${run} Doors`;
const LIFTS = `E2E P490 ${run} Lifts`;
let made: { templateId: string; categoryId: string };

test.beforeAll(() => {
  made = JSON.parse(task("on", run).split("\n").find((l) => l.startsWith("P490 "))!.slice(5));
});
test.afterAll(() => {
  task("off");
});

test("a requester picks from lists that follow each other, and Setup changes them", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext();
  const portal = await context.newPage();
  await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await portal.goto(`/portal/new/${made.templateId}`);

  // Nothing to pick from until the category is picked; what is mandatory is asked for.
  await expect(portal.getByLabel("Sub category")).toBeDisabled();
  await expect(portal.getByLabel("E2E P490 Make")).toBeHidden();
  await portal.getByLabel("Subject *").fill(`E2E P490 ${run} Front door`);
  await portal.getByRole("button", { name: "Submit request" }).click();
  await expect(portal.getByText("Fill in the required fields.")).toBeVisible();
  await expect(portal.getByText("Required.", { exact: true })).toHaveCount(3);

  // The lists follow the category and the sub category; only incidents' items are offered.
  await portal.getByLabel(/^Category/).selectOption({ label: DOORS });
  expect(await choices(portal, "Sub category")).toEqual(["Locks", "Gates"]);
  expect(await choices(portal, "E2E P490 Make")).toEqual(["Bolt", "Acme"]);
  await portal.getByLabel("Sub category").selectOption({ label: "Locks" });
  expect(await choices(portal, "Issue type")).toEqual(["Jammed", "Worn"]);
  // A sub category with nothing for incidents has no issue type to ask for, and a category with no makes no make.
  await portal.getByLabel("Sub category").selectOption({ label: "Gates" });
  await expect(portal.getByLabel("Issue type")).toBeHidden();
  await portal.getByLabel("E2E P490 Make").selectOption({ label: "Bolt" });
  await portal.getByLabel(/^Category/).selectOption({ label: LIFTS });
  await expect(portal.getByLabel("E2E P490 Make")).toBeHidden();
  await portal.getByLabel(/^Category/).selectOption({ label: DOORS });
  await expect(portal.getByLabel("E2E P490 Make")).toHaveValue("");

  await portal.getByLabel("Sub category").selectOption({ label: "Locks" });
  await portal.getByLabel("Issue type").selectOption({ label: "Jammed" });
  await portal.getByLabel("E2E P490 Make").selectOption({ label: "Acme" });
  await portal.getByRole("button", { name: "Submit request" }).click();
  await expect(portal).toHaveURL(/\/portal\/requests\/\d+/);
  const number = portal.url().match(/requests\/(\d+)/)![1];

  // The technician sees what was picked.
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto(`/requests/${number}?tab=details`);
  for (const text of [`${DOORS} › Locks › Jammed`, "Acme"]) await expect(page.getByText(text, { exact: true }).filter({ visible: true }).first()).toBeVisible();

  // Setup: rename one issue type, switch the other off, and take a make out.
  await page.goto(`/admin/categories/${made.categoryId}`);
  await openDetails(page.locator("details", { hasText: "Edit these items" }).first());
  await page.getByLabel("Name of Jammed").fill("Jammed shut");
  await page.getByLabel("Worn is active").uncheck();
  await page.getByRole("button", { name: "Save items" }).first().click();
  await expect(page.getByText("Jammed shut").first()).toBeVisible();
  await page.getByLabel("E2E P490 Make").fill("Acme\nCato");
  await page.getByRole("button", { name: "Save E2E P490 Make" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("E2E P490 Make")).toHaveValue("Acme\nCato");

  await portal.goto(`/portal/new/${made.templateId}`);
  await portal.getByLabel(/^Category/).selectOption({ label: DOORS });
  await portal.getByLabel("Sub category").selectOption({ label: "Locks" });
  expect(await choices(portal, "Issue type")).toEqual(["Jammed shut"]);
  expect(await choices(portal, "E2E P490 Make")).toEqual(["Acme", "Cato"]);
  await context.close();
});

test("the template page makes a field mandatory for requesters", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto(`/admin/templates/${made.templateId}`);
  await expect(page.getByLabel("Category mandatory for requesters", { exact: true })).toBeChecked();
  await page.getByLabel("Description mandatory for requesters").check();
  await page.getByLabel("Item mandatory for requesters", { exact: true }).uncheck();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/templates$/);
  await page.goto(`/admin/templates/${made.templateId}`);
  await expect(page.getByLabel("Description mandatory for requesters")).toBeChecked();
  await expect(page.getByLabel("Item mandatory for requesters", { exact: true })).not.toBeChecked();
});
