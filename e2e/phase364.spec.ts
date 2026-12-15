// Phase 364: a requester with the right raises a change in the portal and follows it. An
// administrator ticks the Changes tab in Setup > Portal settings and "May raise changes in the
// portal" on the requester's own form; the requester then has the tab, raises a change on the short
// form, finds it in their list and reads its page. The console stays closed to them, a technician
// sees the change with the requester named, another requester has neither the tab nor the page, and
// once the right is taken away the requester still reads what they raised but raises no more.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Two requesters of this run alone: neither is the requester of any change yet, and a retry gets new people.
const tag = Date.now().toString(36);
const raiserEmail = `e2e-p364a-${tag}${E2E_DOMAIN}`;
const onlookerEmail = `e2e-p364b-${tag}${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;
const title = `E2E P364 ${tag} More storage for the archive`;
const description = `E2E P364 ${tag}: the archive share is full, and the scanners stop on Friday.`;

function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p364", ...args], { encoding: "utf8", env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P364 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

type Made = { raiser: { id: string; name: string }; onlooker: { id: string; name: string } };

test.afterAll(() => {
  // Puts the portal's tabs back and removes the run's changes, should the test stop half way.
  task("off");
});

const modules = (page: Page) => page.getByRole("navigation", { name: "Modules" });
const changesTab = (page: Page) => modules(page).getByRole("link", { name: "Changes" });

test("a requester given the right raises a change in the portal and follows it there", async ({ page, browser }) => {
  test.setTimeout(480_000);
  const made = task<Made>("start", raiserEmail, onlookerEmail);

  // Before anything is ticked: no tab, and the form's address refuses.
  await signIn(page, raiserEmail, password);
  await page.goto("/portal");
  await expect(modules(page).getByRole("link", { name: "Home" })).toBeVisible({ timeout: 60_000 });
  await expect(changesTab(page)).toHaveCount(0);
  await page.goto("/portal/changes/new");
  await expect(page.getByRole("heading", { name: "You don't have access to this page" })).toBeVisible({ timeout: 60_000 });

  // The administrator ticks the tab. Ticked alone it shows to nobody who may not raise changes.
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto("/admin/portal-settings");
  const tabBox = admin.getByLabel("Changes", { exact: true });
  await expect(tabBox).not.toBeChecked({ timeout: 60_000 });
  await tabBox.check();
  await admin.locator("form").filter({ has: tabBox }).getByRole("button", { name: "Save" }).click();
  await expect(admin.getByText("Settings saved.").first()).toBeVisible({ timeout: 60_000 });
  await page.goto("/portal");
  await expect(modules(page).getByRole("link", { name: "Home" })).toBeVisible({ timeout: 60_000 });
  await expect(changesTab(page)).toHaveCount(0);

  // The right is a box on the requester's own form; a technician's roles do not offer it.
  await admin.goto(`/admin/users/${made.raiser.id}`);
  const rightBox = admin.getByLabel("May raise changes in the portal");
  await expect(rightBox).not.toBeChecked({ timeout: 60_000 });
  await rightBox.check();
  await admin.locator("form").filter({ has: rightBox }).getByRole("button", { name: "Save" }).click();
  await expect(admin).toHaveURL(/\/admin\/users\?type=REQUESTER&saved=/, { timeout: 60_000 });
  await admin.goto(`/admin/users/${made.raiser.id}`);
  await expect(admin.getByLabel("May raise changes in the portal")).toBeChecked({ timeout: 60_000 });
  await admin.goto("/admin/users/new");
  await expect(admin.getByLabel("Technician", { exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(admin.getByLabel("Change requester")).toHaveCount(0);
  await expect(admin.getByLabel("May raise changes in the portal")).toHaveCount(0);

  // The requester now has the tab, with an empty list and the button.
  await page.goto("/portal");
  await expect(changesTab(page)).toBeVisible({ timeout: 60_000 });
  await changesTab(page).click();
  await expect(page.getByRole("heading", { level: 1, name: "My changes" })).toBeVisible({ timeout: 60_000 });
  await expect(changesTab(page)).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("You have raised no changes yet.")).toBeVisible();
  await page.getByRole("link", { name: "Raise a change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Raise a change" })).toBeVisible({ timeout: 60_000 });

  // The short form: nothing of the console's (no owner, template, workflow or approvers).
  for (const label of ["Change owner", "Workflow", "Priority", "Risk", "Select template", "Requester"]) await expect(page.getByLabel(label, { exact: true })).toHaveCount(0);
  // Sent empty, it says what is missing beside the field and keeps the person on the form.
  await expect(async () => {
    await page.getByRole("button", { name: "Raise change" }).click();
    await expect(page.getByText("Enter a title.")).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 60_000 });
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Description").fill(description);
  await page.getByLabel("Change type").selectOption({ label: "Minor" });
  await page.getByLabel("Reason for change").selectOption({ label: "Upgrade" });
  // The end before the start is refused by the change's own rule.
  await page.getByLabel("Planned start").fill("2031-03-04T11:00");
  await page.getByLabel("Planned end").fill("2031-03-04T09:30");
  await page.getByRole("button", { name: "Raise change" }).click();
  await expect(page.getByText("The end must be after the start.").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByLabel("Title")).toHaveValue(title);
  await page.getByLabel("Planned start").fill("2031-03-04T09:30");
  await page.getByLabel("Planned end").fill("2031-03-04T11:00");
  await page.getByRole("button", { name: "Raise change" }).click();

  // Its own page, to read: what was asked and where it stands.
  await expect(page).toHaveURL(/\/portal\/changes\/\d+$/, { timeout: 60_000 });
  const number = page.url().match(/(\d+)$/)![1];
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 60_000 });
  const main = page.getByRole("main");
  await expect(main).toContainText(description);
  await expect(main).toContainText("Minor");
  await expect(main).toContainText("Upgrade");
  await expect(main).toContainText("Submission");
  await expect(main).toContainText(new RegExp(`[A-Z]+-${number}(?!\\d)`));
  // Nothing to change, and nothing of the desk's own work.
  await expect(main.getByRole("button")).toHaveCount(0);
  await expect(main.getByRole("textbox")).toHaveCount(0);
  for (const hidden of ["Work log", "Notes", "Tasks", "Change owner", "Attachments", "History"]) await expect(main.getByText(hidden, { exact: true })).toHaveCount(0);

  // In the list, under its reference, with its type, status, stage and day; the link opens the page.
  await page.getByRole("link", { name: "Back to my changes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "My changes" })).toBeVisible({ timeout: 60_000 });
  const row = page.getByRole("row").filter({ hasText: title });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(new RegExp(`[A-Z]+-${number}(?!\\d)`));
  await expect(row).toContainText("Minor");
  await expect(row).toContainText("Submission");
  await row.getByRole("link", { name: title }).click();
  await expect(page).toHaveURL(new RegExp(`/portal/changes/${number}$`), { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 60_000 });

  // The console stays closed to them: the change's page there, the list and the new-change form.
  for (const address of [`/changes/${number}`, "/changes", "/changes/new", `/changes/${number}/edit`]) {
    await page.goto(address);
    await expect(page, address).toHaveURL(/\/portal$/, { timeout: 60_000 });
  }

  // A technician sees the change in the console, raised by the requester.
  const tech = await (await browser.newContext()).newPage();
  await signIn(tech, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await tech.goto(`/changes/${number}`);
  await expect(tech.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 60_000 });
  await expect(tech.getByText(`Requested by ${made.raiser.name}`)).toBeVisible();
  await tech.context().close();

  // Another requester: no tab, nothing in their list, and the change's portal address is not found.
  const other = await (await browser.newContext()).newPage();
  await signIn(other, onlookerEmail, password);
  await other.goto("/portal");
  await expect(modules(other).getByRole("link", { name: "Home" })).toBeVisible({ timeout: 60_000 });
  await expect(changesTab(other)).toHaveCount(0);
  expect((await other.goto(`/portal/changes/${number}`))?.status()).toBe(404);
  await expect(other.getByText(title)).toHaveCount(0);
  await other.goto("/portal/changes");
  await expect(other.getByRole("heading", { level: 1, name: "My changes" })).toBeVisible({ timeout: 60_000 });
  await expect(other.getByText("You have raised no changes.")).toBeVisible();
  await expect(other.getByRole("link", { name: "Raise a change" })).toHaveCount(0);
  await expect(other.getByText(title)).toHaveCount(0);
  await other.context().close();

  // The right taken away again (unticked on their form): they still read what they raised, and raise no more.
  await admin.goto(`/admin/users/${made.raiser.id}`);
  const again = admin.getByLabel("May raise changes in the portal");
  await expect(again).toBeChecked({ timeout: 60_000 });
  await again.uncheck();
  await admin.locator("form").filter({ has: again }).getByRole("button", { name: "Save" }).click();
  await expect(admin).toHaveURL(/\/admin\/users\?type=REQUESTER&saved=/, { timeout: 60_000 });
  await admin.context().close();
  expect(task<{ revoked: number }>("revoke", raiserEmail).revoked).toBe(0);
  await page.goto("/portal/changes");
  await expect(page.getByRole("row").filter({ hasText: title })).toHaveCount(1, { timeout: 60_000 });
  await expect(changesTab(page)).toBeVisible();
  await expect(page.getByRole("link", { name: "Raise a change" })).toHaveCount(0);
  await page.goto(`/portal/changes/${number}`);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 60_000 });
  await page.goto("/portal/changes/new");
  await expect(page.getByRole("heading", { name: "You don't have access to this page" })).toBeVisible({ timeout: 60_000 });

  // On a phone the list and the page read without anything wider than the screen.
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`/portal/changes/${number}`);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 60_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
