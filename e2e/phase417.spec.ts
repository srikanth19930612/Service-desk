import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 417: Setup > Access review lists who can do more than a requester, flags what to look at,
// and records that an administrator looked. Global setup removes reviews whose note starts "E2E ".

test("an administrator looks through who has access and records the review", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/access-review");
  await expect(page.getByRole("heading", { name: "Access review", level: 1 })).toBeVisible();

  // The administrator's own account is in the list, with the Setup areas their role opens.
  const own = page.getByRole("row").filter({ hasText: E2E_ADMIN_EMAIL });
  await expect(own).toContainText("Technician");
  await expect(own).toContainText("Administrator");
  await expect(own).toContainText("Users");
  await expect(own).toContainText("Password");

  // The list as a file, for the reviewer's own records.
  const csv = await page.request.get("/admin/access-review/export");
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("text/csv");
  const text = await csv.text();
  expect(text).toContain("Name,Email,Type,Roles,Setup rights,Signs in with,Two-factor,Last sign-in (UTC),Created (UTC),To look at");
  expect(text).toContain(E2E_ADMIN_EMAIL);

  // Nothing is recorded until the box is ticked.
  const record = page.locator("form").filter({ has: page.getByRole("button", { name: "Record this review" }) });
  const note = `E2E review ${Date.now().toString(36)}`;
  await record.getByLabel("Note (optional)").fill(note);
  await record.getByRole("button", { name: "Record this review" }).click();
  await expect(page.getByText("Tick the box once you have looked through the lists.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Earlier reviews" })).not.toContainText(note);

  await record.getByLabel("Note (optional)").fill(note);
  await record.getByLabel("I have looked through every account and API key on this page").check();
  await record.getByRole("button", { name: "Record this review" }).click();
  await expect(page.getByText("Review recorded.")).toBeVisible();
  const state = page.getByTestId("access-review-state");
  await expect(state).toHaveAttribute("data-due", "no");
  await expect(state).toContainText("The next one is due in 90 days.");
  const earlier = page.getByRole("region", { name: "Earlier reviews" }).getByRole("row").filter({ hasText: note });
  await expect(earlier).toContainText("E2E Admin");

  // System status knows.
  await page.goto("/admin/system-status");
  await expect(page.locator('tr[data-check="accessReview"]')).toContainText("Reviewed today");

  // Only the flagged accounts, when there are any to look at.
  await page.goto("/admin/access-review?show=flagged");
  await expect(page.locator('tr[data-flagged="no"]')).toHaveCount(0);
});

test("a technician without Setup > Users cannot open the review or its file", async ({ page }) => {
  await signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await page.goto("/admin/access-review");
  await expect(page).toHaveURL(/\/forbidden/);
  expect((await page.request.get("/admin/access-review/export")).status()).toBe(403);
});