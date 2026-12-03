import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 328: a service request's answers are changed in the requester's edit form in the portal and
// in the console's Edit resources. A page opened before the other side changed an answer put the old
// answer back without a word. Both now refuse, naming the change, until the person saves anyway.
// Global setup removes "E2E " records.

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "stale-answers", ...args], { encoding: "utf8", shell: true });
const answersOf = (number: string) => JSON.parse(/P328 (\{.*\})/.exec(task("read", number))![1]) as Record<string, string>;
const refusal = (page: Page) => page.getByRole("region", { name: "Changed since you opened this page" });

async function setEditOwn(admin: Page, value: "both" | "none") {
  await admin.goto("/admin/portal-settings");
  await admin.getByLabel("Requesters edit their open requests").selectOption(value);
  await admin.getByRole("button", { name: "Save" }).first().click();
  await expect(admin.getByText("Settings saved.").first()).toBeVisible();
}

/** The console's Edit resources on the request's Details tab, opened. */
async function openResources(admin: Page, number: string) {
  await admin.goto(`/requests/${number}?tab=details`);
  await admin.locator('[data-item="resources"] summary').click();
  await expect(admin.getByLabel("Laptop model *")).toBeVisible();
}

test.describe.configure({ mode: "serial" });

test.describe("a service request's answers changed on two pages", () => {
  let admin: Page;
  test.beforeAll(async ({ browser }) => {
    admin = await (await browser.newContext()).newPage();
    await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await setEditOwn(admin, "both");
  });
  test.afterAll(async () => {
    await setEditOwn(admin, "none");
    await admin.context().close();
  });

  test("the portal's edit form opened before a technician changed an answer asks before putting it back", async ({ page }) => {
    test.setTimeout(240_000);
    const number = /P328 (\d+)/.exec(task())![1];
    // The requester opens the edit form and changes the justification.
    await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await page.goto(`/portal/requests/${number}/edit`);
    await expect(page.getByLabel("Laptop model *")).toHaveValue("Small");
    await page.getByLabel("Justification").fill("E2E P328 moving desks");

    // Meanwhile the technician changes the model in the request's resources.
    await openResources(admin, number);
    await admin.getByLabel("Laptop model *").selectOption("Large");
    await admin.getByRole("button", { name: "Save resources" }).click();
    await expect(admin.getByText("Resources saved.")).toBeVisible({ timeout: 15_000 });

    // The requester's save would put Small back: refused, naming the change; what was typed stays.
    await page.getByRole("button", { name: "Save changes" }).click();
    const box = refusal(page);
    await expect(box).toBeVisible({ timeout: 15_000 });
    await expect(box).toContainText("Laptop model: changed to Large by E2E Admin");
    await expect(page.getByLabel("Justification")).toHaveValue("E2E P328 moving desks");
    expect(answersOf(number)).toEqual({ model: "Large", why: "E2E P328 new starter" });

    // Saved anyway: the requester's answers.
    await box.getByLabel("Save anyway, replacing those changes with the values here").check();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(new RegExp(`/portal/requests/${number}$`), { timeout: 30_000 });
    expect(answersOf(number)).toEqual({ model: "Small", why: "E2E P328 moving desks" });
  });

  test("Edit resources opened before the requester changed an answer asks before putting it back", async ({ page }) => {
    test.setTimeout(240_000);
    const number = /P328 (\d+)/.exec(task())![1];
    // The technician opens Edit resources and changes the justification.
    await openResources(admin, number);
    await admin.getByLabel("Justification").fill("E2E P328 budget approved");

    // Meanwhile the requester changes the model in the portal.
    await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await page.goto(`/portal/requests/${number}/edit`);
    await page.getByLabel("Laptop model *").selectOption("Large");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(new RegExp(`/portal/requests/${number}$`), { timeout: 30_000 });

    // The technician's save would put Small back: refused, naming the change.
    await admin.getByRole("button", { name: "Save resources" }).click();
    const box = refusal(admin);
    await expect(box).toBeVisible({ timeout: 15_000 });
    await expect(box).toContainText("Laptop model: changed to Large by E2E Requester");
    await expect(admin.getByText("This request was changed after you opened this page.")).toBeVisible();
    await expect(box.getByRole("link", { name: "See it as it is now" })).toHaveAttribute("href", `/requests/${number}`);
    expect(answersOf(number)).toEqual({ model: "Large", why: "E2E P328 new starter" });

    // Saved anyway.
    await box.getByLabel("Save anyway, replacing those changes with the values here").check();
    await admin.getByRole("button", { name: "Save resources" }).click();
    await expect(admin.getByText("Resources saved.")).toBeVisible({ timeout: 15_000 });
    expect(answersOf(number)).toEqual({ model: "Small", why: "E2E P328 budget approved" });

    // A second save from the same open form is not refused for the person's own first save
    // (the page's mark is drawn again after each save).
    await admin.getByLabel("Justification").fill("E2E P328 budget approved twice");
    await admin.getByRole("button", { name: "Save resources" }).click();
    await expect.poll(() => answersOf(number).why, { timeout: 15_000 }).toBe("E2E P328 budget approved twice");
    await expect(refusal(admin)).toHaveCount(0);
  });
});
