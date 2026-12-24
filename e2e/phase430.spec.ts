import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 430: an API key made in Setup shows in the access review, with what it may do and what to
// look at, until it is revoked; the review's file of keys has only the start of each key.

const name = `E2E P430 ${randomBytes(4).toString("hex")}`;

test("a working API key is part of the access review until it is revoked", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  await page.goto("/admin/api-keys");
  const form = page.locator("[data-key-form]");
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Acts as").selectOption({ label: await form.getByLabel("Acts as").locator("option", { hasText: E2E_ADMIN_EMAIL }).first().innerText() });
  await form.getByLabel("Lasts").selectOption({ label: "No end date" });
  await form.getByLabel("Read requests").check();
  await form.getByRole("button", { name: "Create key" }).click();
  const key = await page.locator("[data-new-key]").getByLabel("The new key").inputValue();
  const prefix = key.slice(0, 12);

  // The review lists it with the person it acts as, what it may do, and why it deserves a look.
  await page.goto("/admin/access-review");
  const keys = page.getByRole("region", { name: "API keys" });
  const row = keys.locator(`tr[data-review-key="${prefix}"]`);
  await expect(row).toContainText(name);
  await expect(row).toContainText("E2E Admin");
  await expect(row).toContainText("Read requests");
  await expect(row).toContainText("Never");
  await expect(row).toHaveAttribute("data-key-flagged", "yes");
  await expect(row.getByText("No end date").first()).toBeVisible();
  await expect(page.getByTestId("access-review-keys")).toContainText("to look at");
  // The key itself is nowhere on the page.
  expect(await page.content()).not.toContain(key);

  // Only what needs a look.
  await page.goto("/admin/access-review?show=flagged");
  await expect(page.locator(`tr[data-review-key="${prefix}"]`)).toBeVisible();
  await expect(page.locator('tr[data-key-flagged="no"]')).toHaveCount(0);

  // The keys as a file.
  const csv = await page.request.get("/admin/access-review/export?list=keys");
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-disposition"]).toContain("access-review-api-keys-");
  const text = await csv.text();
  expect(text).toContain("Name,Starts with,Acts as,May,Made (UTC),Made by,Last used (UTC),Ends (UTC),To look at");
  expect(text).toContain(`${name},${prefix},`);
  expect(text).not.toContain(key);

  // Revoked: it opens nothing, so the review no longer lists it.
  await page.goto("/admin/api-keys");
  const made = page.locator(`[data-api-key="${prefix}"]`);
  page.once("dialog", (d) => d.accept());
  await made.getByRole("button", { name: "Revoke" }).click();
  await expect(made).toContainText("Revoked");
  await page.goto("/admin/access-review");
  await expect(page.getByRole("region", { name: "API keys" })).toBeVisible();
  await expect(page.locator(`tr[data-review-key="${prefix}"]`)).toHaveCount(0);
});

test("a technician without Setup > Users cannot fetch the review's file of keys", async ({ page }) => {
  await signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  expect((await page.request.get("/admin/access-review/export?list=keys")).status()).toBe(403);
});
