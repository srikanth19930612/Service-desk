import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 254: the reference's six portal scopes: "All requesters" offers requesters only, "All
// users" technicians too. The settings are put back afterwards.

const ON_BEHALF = "Requesters can raise requests for other people";

test("a requesters scope leaves technicians out of Request for, a users scope lets them in", async ({ page, browser }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/portal-settings");
  const scope = () => page.getByLabel("Raise requests on behalf of", { exact: true });
  await expect(scope().locator("option")).toHaveText(["Requesters in same department", "Requesters in same site", "Requesters of the same customer", "All requesters", "Users in same department", "Users in same site", "All users"]);
  await expect(page.getByLabel("People they can add", { exact: true }).locator("option")).toHaveCount(7);
  const before = { on: await page.getByLabel(ON_BEHALF).isChecked(), scope: await scope().inputValue() };
  const save = async (on: boolean, value: string) => {
    await page.goto("/admin/portal-settings");
    await page.getByLabel(ON_BEHALF).setChecked(on);
    await scope().selectOption(value);
    await page.getByRole("button", { name: "Save" }).first().click();
    await expect(page.getByText("Settings saved.").first()).toBeVisible();
  };

  const context = await browser.newContext();
  const portal = await context.newPage();
  await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  const offered = async () => {
    await portal.goto("/portal/catalog?q=install");
    await portal.getByRole("link", { name: /Install software/ }).click();
    const select = portal.getByLabel("Request for");
    // The colleague is offered either way: once they show, the list is complete.
    await expect(select.locator("option", { hasText: "E2E Colleague" })).toHaveCount(1);
    return select.locator("option").allTextContents();
  };
  try {
    await save(true, "requesters_all");
    const requesters = await offered();
    expect(requesters).toContain("E2E Colleague");
    expect(requesters).not.toContain("E2E Editor");

    await save(true, "all");
    const users = await offered();
    expect(users).toContain("E2E Colleague");
    expect(users).toContain("E2E Editor");
  } finally {
    await context.close();
    await save(before.on, before.scope);
  }
});
