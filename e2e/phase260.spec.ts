import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 260: the reference's Delegate Approvals on the Delegation page: take no action, or to an
// organization role, which must be chosen. Put back afterwards.

test("the Delegation page sends an absent approver's approvals to an organization role", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/delegation");
  const group = page.getByRole("group", { name: "Approvals of an approver on leave" });
  await expect(group).toBeVisible();
  const role = group.getByLabel("Organization role", { exact: true });
  const before = { orgRole: await group.getByRole("radio", { name: "To organization role" }).isChecked(), role: await role.inputValue() };
  const save = async () => {
    await page.getByRole("button", { name: "Save" }).first().click();
  };
  try {
    // A role must be chosen.
    await group.getByRole("radio", { name: "To organization role" }).check();
    await role.selectOption("");
    await save();
    await expect(page.getByText("Choose an active organization role.")).toBeVisible();
    // With one, it is kept.
    const options = await role.locator("option").allTextContents();
    expect(options.length).toBeGreaterThan(1);
    await role.selectOption({ index: 1 });
    const picked = await role.inputValue();
    await save();
    await expect(page.getByText("Delegation settings saved.")).toBeVisible();
    await page.reload();
    await expect(group.getByRole("radio", { name: "To organization role" })).toBeChecked();
    await expect(role).toHaveValue(picked);
  } finally {
    await page.goto("/admin/delegation");
    await group.getByRole("radio", { name: before.orgRole ? "To organization role" : "Take no action" }).check();
    await role.selectOption(before.role);
    await save();
    await expect(page.getByText("Delegation settings saved.")).toBeVisible();
  }
});