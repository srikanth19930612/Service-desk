// Phase 433: Setup > Evidence pack, as an administrator uses it. The pack downloads as one ZIP,
// holds the files it should and no password hash, and the page then lists it with the SHA-256 of
// the very file that was downloaded. Someone without the rights gets neither the page nor the file.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("an administrator makes an evidence pack, and the page records it by its SHA-256", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin");
  await page.getByRole("link", { name: "Evidence pack", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/evidence$/);
  await expect(page.getByRole("heading", { level: 1, name: "Evidence pack" })).toBeVisible();
  // The period starts as the last 90 days, ending today.
  const form = page.getByRole("form", { name: "Make an evidence pack" });
  const to = await form.getByLabel("To", { exact: true }).inputValue();
  const from = await form.getByLabel("From", { exact: true }).inputValue();
  expect(to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)).toBe(89);

  const [download] = await Promise.all([page.waitForEvent("download"), form.getByRole("button", { name: "Make the pack" }).click()]);
  expect(download.suggestedFilename()).toBe(`evidence-${from}-to-${to}.zip`);
  const bytes = readFileSync((await download.path())!);
  // A ZIP whose files are stored as they are, so their names and text can be looked for.
  expect(bytes.subarray(0, 2).toString("latin1")).toBe("PK");
  for (const name of ["00-README.txt", "manifest.csv", "01-system.csv", "03-accounts.csv", "07-sign-ins.csv", "08-access-and-settings-changes.csv", "15-password-vault-use.csv"]) {
    expect(bytes.includes(Buffer.from(name)), name).toBe(true);
  }
  expect(bytes.includes(Buffer.from(E2E_ADMIN_EMAIL))).toBe(true);
  expect(bytes.includes(Buffer.from(`Period: ${from} to ${to}`))).toBe(true);
  // The administrator's own sign-in a moment ago is in it; no password hash or sealed value is.
  expect(bytes.includes(Buffer.from(",login,User,"))).toBe(true);
  const text = bytes.toString("latin1");
  expect(text).not.toMatch(/\$2[aby]\$\d\d\$/);
  expect(text).not.toMatch(/vk[12]:/);

  // The page records it: this very file, by its SHA-256.
  const sha = createHash("sha256").update(bytes).digest("hex");
  await page.reload();
  const row = page.locator(`tr[data-pack="${sha}"]`);
  await expect(row).toBeVisible();
  await expect(row).toContainText(`${from} to ${to}`);

  // A period that is none is refused in plain words, and no pack is made.
  const refused = await page.request.post("/admin/evidence/pack", { form: { from: "2026-12-10", to: "2026-12-01" } });
  expect(refused.status()).toBe(400);
  expect(await refused.text()).toBe("The period ends before it starts.");
  // A link cannot make one: only the form's own POST does, and not when another site sends it.
  expect((await page.request.get(`/admin/evidence/pack?from=${from}&to=${to}`)).status()).toBe(405);
  expect((await page.request.post("/admin/evidence/pack", { form: { from, to }, headers: { "sec-fetch-site": "cross-site" } })).status()).toBe(403);
  await page.reload();
  await expect(page.locator("tr[data-pack]")).toHaveCount(1);

  // A technician without the Setup rights has neither the page nor the file.
  const context = await browser.newContext();
  const other = await context.newPage();
  await signIn(other, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await other.goto("/admin/evidence");
  await expect(other).toHaveURL(/\/forbidden/);
  expect((await other.request.post("/admin/evidence/pack", { form: { from, to } })).status()).toBe(403);
  await context.close();

  // Nobody signed in: nothing.
  const outside = await browser.newContext();
  expect((await outside.request.post("/admin/evidence/pack", { form: { from, to }, maxRedirects: 0 })).status()).not.toBe(200);
  await outside.close();
});
