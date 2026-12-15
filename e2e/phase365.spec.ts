// Phase 365: a requester who is a member of a project follows it in the portal. An administrator
// ticks the Projects tab in Setup > Portal settings and adds the requester to a project in its
// Members tab (the person picker offers requesters as it offers anyone); the requester then has the
// tab, their list and the project's read-only page with its milestone and tasks, their own task
// marked. The console stays closed to them, another requester has neither the tab nor the page,
// and once the member is on the bench the tab and the page are gone.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Two requesters of this run alone: neither is a member of any project yet, and a retry gets new people.
const tag = Date.now().toString(36);
const memberEmail = `e2e-p365a-${tag}${E2E_DOMAIN}`;
const onlookerEmail = `e2e-p365b-${tag}${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;

function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p365", ...args], { encoding: "utf8", env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P365 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

type Made = {
  member: { id: string; name: string };
  onlooker: { id: string; name: string };
  manager: string;
  status: string;
  project: { id: string; number: number; code: string };
  title: string;
  milestone: string;
  mine: string;
  theirs: string;
  comment: string;
};

test.afterAll(() => {
  // Puts the portal's tabs back and removes the run's project, should the test stop half way.
  task("off");
});

const modules = (page: Page) => page.getByRole("navigation", { name: "Modules" });
const projectsTab = (page: Page) => modules(page).getByRole("link", { name: "Projects" });
const home = (page: Page) => modules(page).getByRole("link", { name: "Home" });

test("a requester added to a project follows it in the portal, as their project role shows it", async ({ page, browser }) => {
  test.setTimeout(480_000);
  const made = task<Made>("start", memberEmail, onlookerEmail);
  const address = `/portal/projects/${made.project.number}`;
  const reference = new RegExp(`[A-Z]+-${made.project.number}(?!\\d)`);

  // Before anything: no tab, and the project's address is not found.
  await signIn(page, memberEmail, password);
  await page.goto("/portal");
  await expect(home(page)).toBeVisible({ timeout: 60_000 });
  await expect(projectsTab(page)).toHaveCount(0);
  expect((await page.goto(address))?.status()).toBe(404);

  // The administrator ticks the tab. Ticked alone it shows to nobody who is not a member of a project.
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto("/admin/portal-settings");
  const tabBox = admin.getByLabel("Projects", { exact: true });
  await expect(tabBox).not.toBeChecked({ timeout: 60_000 });
  await tabBox.check();
  await admin.locator("form").filter({ has: tabBox }).getByRole("button", { name: "Save" }).click();
  await expect(admin.getByText("Settings saved.").first()).toBeVisible({ timeout: 60_000 });
  await page.goto("/portal");
  await expect(home(page)).toBeVisible({ timeout: 60_000 });
  await expect(projectsTab(page)).toHaveCount(0);
  expect((await page.goto(address))?.status()).toBe(404);

  // The requester becomes a member in the project's Members tab, picked as anyone is, with a project role.
  await admin.goto(`/projects/${made.project.id}?tab=members`);
  await expect(admin.getByRole("heading", { level: 1, name: made.title })).toBeVisible({ timeout: 60_000 });
  await expect(async () => {
    await admin.getByRole("combobox", { name: "Person" }).fill(made.member.name);
    await admin.getByRole("option").filter({ hasText: memberEmail }).first().getByRole("button").click({ timeout: 5000 });
  }).toPass({ timeout: 60_000 });
  await admin.getByLabel("Role", { exact: true }).selectOption({ label: "Stakeholder" });
  await admin.getByRole("button", { name: "Add or change member" }).click();
  const memberRow = admin.getByRole("row").filter({ hasText: made.member.name });
  await expect(memberRow).toBeVisible({ timeout: 60_000 });
  await expect(memberRow).toContainText("Stakeholder");
  await expect(memberRow).toContainText("Active");
  await admin.context().close();

  // The requester now has the tab and the project in their list.
  await page.goto("/portal");
  await expect(projectsTab(page)).toBeVisible({ timeout: 60_000 });
  await projectsTab(page).click();
  await expect(page.getByRole("heading", { level: 1, name: "My projects" })).toBeVisible({ timeout: 60_000 });
  await expect(projectsTab(page)).toHaveAttribute("aria-current", "page");
  const row = page.getByRole("row").filter({ hasText: made.title });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(reference);
  await expect(row).toContainText(made.project.code);
  await expect(row).toContainText(made.status);
  await expect(row).toContainText(made.manager);
  await expect(row).toContainText("0%");
  await row.getByRole("link", { name: made.title }).click();

  // The project's page, to read: the project, its milestone and its tasks, their own task marked.
  await expect(page).toHaveURL(new RegExp(`${address}$`), { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1, name: made.title })).toBeVisible({ timeout: 60_000 });
  const main = page.getByRole("main");
  await expect(main).toContainText(reference);
  await expect(main).toContainText(`E2E P365 ${tag}: everyone moves to the fourth floor.`);
  await expect(main).toContainText(made.manager);
  await expect(main).toContainText("Stakeholder");
  await expect(main.getByRole("row").filter({ hasText: made.milestone }).first()).toBeVisible();
  const mine = main.getByRole("row").filter({ hasText: made.mine });
  const theirs = main.getByRole("row").filter({ hasText: made.theirs });
  await expect(mine).toContainText("Your task");
  await expect(mine).toContainText(made.member.name);
  await expect(mine).toContainText(made.milestone);
  await expect(mine).toContainText("Open");
  await expect(theirs).toHaveCount(1);
  await expect(theirs).not.toContainText("Your task");
  await expect(theirs).toContainText(made.manager);
  // Nothing to change, and nothing of the team's own work: comments, costs, the other members.
  await expect(main.getByRole("button")).toHaveCount(0);
  await expect(main.getByRole("textbox")).toHaveCount(0);
  await expect(main.getByRole("checkbox")).toHaveCount(0);
  await expect(main).not.toContainText(made.comment);
  await expect(main).not.toContainText("98765");
  await expect(main).not.toContainText("98,765");
  for (const hidden of ["Members", "Comments", "Notes", "Attachments", "History", "Time sheet", "Estimated cost", "Gantt"]) await expect(main.getByText(hidden, { exact: true })).toHaveCount(0);

  // On a phone the page reads without anything wider than the screen.
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(address);
  await expect(page.getByRole("heading", { level: 1, name: made.title })).toBeVisible({ timeout: 60_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1280, height: 720 });

  // The console stays closed to them: the project's page there, its Members tab, the list and the new-project form.
  for (const consoleAddress of [`/projects/${made.project.id}`, `/projects/${made.project.id}?tab=members`, "/projects", "/projects/new"]) {
    await page.goto(consoleAddress);
    await expect(page, consoleAddress).toHaveURL(/\/portal$/, { timeout: 60_000 });
  }

  // Another requester: no tab, nothing in their list, and the project's portal address is not found.
  const other = await (await browser.newContext()).newPage();
  await signIn(other, onlookerEmail, password);
  await other.goto("/portal");
  await expect(home(other)).toBeVisible({ timeout: 60_000 });
  await expect(projectsTab(other)).toHaveCount(0);
  expect((await other.goto(address))?.status()).toBe(404);
  await expect(other.getByText(made.title)).toHaveCount(0);
  await other.goto("/portal/projects");
  await expect(other.getByRole("heading", { level: 1, name: "My projects" })).toBeVisible({ timeout: 60_000 });
  await expect(other.getByText("You are not a member of any project.")).toBeVisible();
  await expect(other.getByText(made.title)).toHaveCount(0);
  await other.context().close();

  // On the bench (the Members tab's user status "Inactive"): the tab and the page are gone.
  expect(task<{ benched: number }>("bench", memberEmail).benched).toBe(1);
  await page.goto("/portal");
  await expect(home(page)).toBeVisible({ timeout: 60_000 });
  await expect(projectsTab(page)).toHaveCount(0);
  expect((await page.goto(address))?.status()).toBe(404);
  await expect(page.getByText(made.title)).toHaveCount(0);
  await page.goto("/portal/projects");
  await expect(page.getByText("You are not a member of any project.")).toBeVisible({ timeout: 60_000 });
});
