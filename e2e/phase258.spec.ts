import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 258: the reference's Delegate Request Ownership on the Delegation page: take no action or
// move to unassigned, based on the created date, due date or assignment time. Put back afterwards.

test("the Delegation page saves what happens to requests of a technician on leave", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/delegation");
  // The approvals section (Phase 260) has its own "Take no action": stay inside the requests one.
  const requests = () => page.getByRole("group", { name: "Requests of a technician on leave" });
  const action = (label: string) => requests().getByRole("radio", { name: label, exact: true });
  const basis = (label: string) => page.getByRole("radiogroup", { name: "Based on" }).getByRole("radio", { name: label, exact: true });
  await expect(page.getByRole("group", { name: "Requests of a technician on leave" })).toBeVisible();
  const before = {
    action: (await action("Move to unassigned").isChecked()) ? "Move to unassigned" : "Take no action",
    basis: (await basis("Due date").isChecked()) ? "Due date" : (await basis("Assignment time").isChecked()) ? "Assignment time" : "Created date",
  };
  const save = async (a: string, b: string) => {
    await page.goto("/admin/delegation");
    await action(a).check();
    await basis(b).check();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Delegation settings saved.")).toBeVisible();
  };
  try {
    await save("Move to unassigned", "Due date");
    await page.reload();
    await expect(action("Move to unassigned")).toBeChecked();
    await expect(basis("Due date")).toBeChecked();
    await save("Take no action", "Assignment time");
    await page.reload();
    await expect(action("Take no action")).toBeChecked();
    await expect(basis("Assignment time")).toBeChecked();
  } finally {
    await save(before.action, before.basis);
  }
});