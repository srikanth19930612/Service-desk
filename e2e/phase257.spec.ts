import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 257: the reference's Delegation settings: with "Requesters can set up delegation" off, a
// requester's My account says so and offers no way to delegate. The setting is put back afterwards.

const REQUESTERS = "Requesters can set up delegation";

test("requesters lose the delegation form when they may not set one up", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/delegation");
  await expect(page.getByRole("heading", { name: "Delegation" })).toBeVisible();
  await expect(page.getByLabel("Enable delegation")).toBeVisible();
  await expect(page.getByLabel("Allow the original approver to act on delegated approvals")).toBeVisible();
  const before = await page.getByLabel(REQUESTERS).isChecked();
  const save = async (on: boolean) => {
    await page.goto("/admin/delegation");
    await page.getByLabel(REQUESTERS).setChecked(on);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Delegation settings saved.")).toBeVisible();
  };

  const context = await browser.newContext();
  const requester = await context.newPage();
  await signIn(requester, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  try {
    await save(true);
    await requester.goto("/account");
    await expect(requester.getByRole("button", { name: "Delegate approvals" })).toBeVisible();

    await save(false);
    await requester.goto("/account");
    await expect(requester.getByText("Requesters cannot set up delegation.")).toBeVisible();
    await expect(requester.getByRole("button", { name: "Delegate approvals" })).toHaveCount(0);
  } finally {
    await context.close();
    await save(before);
  }
});
