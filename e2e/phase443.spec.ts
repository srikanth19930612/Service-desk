// Phase 443: an administrator moves the approval that waits on someone who has left, from their page
// in Setup > Users; and Closure rules is found with the Helpdesk pages.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_EDITOR_EMAIL } from "./fixtures";
import { pickPerson, signIn } from "./helpers";

test("the approvals of someone who has left are moved to another approver", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const tag = Date.now().toString(36).slice(-6);
  const email = `p443-${tag}@e2e.local`;
  const subject = `E2E P443 ${tag} Monitor`;

  await page.goto("/admin/users/new?type=TECHNICIAN");
  await page.getByLabel("Full name").fill(`E2E P443 ${tag}`);
  await page.getByRole("textbox", { name: "Email", exact: true }).fill(email);
  await page.getByLabel("Email an invitation to set a password").uncheck();
  await page.getByRole("button", { name: "Save" }).first().click();
  await page.waitForURL(/[?&]saved=/, { timeout: 60_000 });
  await page.goto(`/admin/users?type=TECHNICIAN&q=${tag}`);
  await page.getByRole("link", { name: `E2E P443 ${tag}` }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: `E2E P443 ${tag}` })).toBeVisible({ timeout: 30_000 });
  const person = page.url();
  // While they can still decide, there is nothing to move.
  await expect(page.getByRole("button", { name: "Move approvals" })).toHaveCount(0);

  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  const number = page.url().split("/").pop()!.split("?")[0];
  await page.goto(`/requests/${number}?tab=approvals`);
  await pickPerson(page, "Stage 1 approvers", email);
  await page.getByRole("button", { name: "Send for approval" }).click();
  await expect(page.getByText("waiting for decisions")).toBeVisible();

  await page.goto(person);
  await page.getByLabel("Active", { exact: true }).uncheck();
  await page.getByRole("button", { name: "Save" }).first().click();
  await page.waitForURL(/[?&]saved=/, { timeout: 60_000 });
  await page.goto(person);
  const card = page.getByRole("region", { name: "Still with this person" });
  await expect(card.getByText("Approvals waiting on them: 1")).toBeVisible({ timeout: 30_000 });
  await card.getByLabel("New approver's email address").fill(E2E_ADMIN_EMAIL);
  await card.getByRole("button", { name: "Move approvals" }).click();
  await expect(card.getByText("you cannot give these approvals to yourself")).toBeVisible({ timeout: 30_000 });
  await card.getByLabel("New approver's email address").fill(E2E_EDITOR_EMAIL);
  await card.getByRole("button", { name: "Move approvals" }).click();
  await expect(card.getByText(/^1 moved to /)).toBeVisible({ timeout: 30_000 });
  await expect(card.getByText("Nothing waits on their approval.")).toBeVisible();

  await page.goto(`/requests/${number}?tab=history`);
  await expect(page.getByText("Approval moved to someone else").first()).toBeVisible({ timeout: 30_000 });
});

test("Closure rules is in the Helpdesk section of Setup", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/closure-rules");
  await expect(page.getByRole("heading", { level: 1, name: "Closure rules" })).toBeVisible({ timeout: 30_000 });
});