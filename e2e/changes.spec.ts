import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { pickTemplate, signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asTech = (page: Page) => signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
const asRequester = (page: Page) => signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);

async function createChange(page: Page, title: string, opts: { type?: string; cab?: string; start?: string; end?: string } = {}) {
  await page.goto("/changes/new");
  await page.getByLabel("Title").fill(title);
  if (opts.type) await page.getByLabel("Change type").selectOption({ label: opts.type });
  if (opts.cab) await page.getByLabel("CAB", { exact: true }).selectOption({ label: opts.cab });
  if (opts.start) await page.getByLabel("Scheduled start").fill(opts.start);
  if (opts.end) await page.getByLabel("Scheduled end").fill(opts.end);
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  return page.url();
}

test("a CAB member who only uses the portal approves a change from the approvals page", async ({ page, browser }) => {
  await asAdmin(page);
  await page.goto("/admin/cabs/new");
  await page.getByLabel("Name").fill("E2E board");
  await page.getByRole("combobox", { name: "Add a member" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E board" })).toBeVisible();

  const url = await createChange(page, "E2E Replace the core switch", { type: "Major", cab: "E2E board" });
  await page.getByRole("button", { name: "Move to Planning" }).click();
  await expect(page.locator("[aria-current=step]")).toHaveText("Planning");
  await page.getByRole("button", { name: "Move to CAB evaluation" }).click();
  await expect(page.locator("[aria-current=step]")).toHaveText("CAB evaluation");
  await expect(page.getByText("Waiting for CAB").first()).toBeVisible();
  // Cannot skip the CAB.
  await page.getByRole("button", { name: "Move to Implementation" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "has not approved" })).toBeVisible();

  const ctx = await browser.newContext();
  const member = await ctx.newPage();
  await asRequester(member);
  await member.goto("/approvals");
  const card = member.locator("div", { hasText: "E2E Replace the core switch" }).filter({ has: member.getByRole("button", { name: "Submit decision" }) }).last();
  await expect(card.getByText(/CAB decision \(E2E board\)/)).toBeVisible();
  await card.getByLabel("Decision").selectOption("REJECTED");
  await card.getByRole("button", { name: "Submit decision" }).click();
  await expect(member.getByText("Say why you reject the change.").first()).toBeVisible();
  await card.getByLabel("Decision").selectOption("APPROVED");
  await card.getByRole("button", { name: "Submit decision" }).click();
  await expect(member.getByText("E2E Replace the core switch")).toHaveCount(0);
  // The console change page stays closed to them.
  await member.goto(url);
  await expect(member).toHaveURL(/\/portal/);
  await ctx.close();

  await page.goto(url);
  await expect(page.getByText("CAB approved").first()).toBeVisible();
  await page.getByRole("button", { name: "Move to Implementation" }).click();
  await expect(page.locator("[aria-current=step]")).toHaveText("Implementation");
  await page.goto(`${url}?tab=cab`);
  await expect(page.getByText("Round 1 · E2E board")).toBeVisible();
  await expect(page.getByRole("cell", { name: "E2E Requester" })).toBeVisible();
});

test("a change scheduled in a freeze window is flagged and shows on the calendar", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/change-windows/new");
  await page.getByLabel("Name").fill("E2E new year freeze");
  await page.getByLabel("First start").fill("2031-01-04T00:00");
  await page.getByLabel("Length (hours)").fill("48");
  await page.getByLabel("Time zone").selectOption("Asia/Kolkata");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E new year freeze" })).toBeVisible();

  const url = await createChange(page, "E2E Patch the mail servers", { type: "Minor", start: "2031-01-04T12:00", end: "2031-01-04T14:00" });
  await expect(page.getByRole("alert").filter({ hasText: "freeze window: E2E new year freeze" })).toBeVisible();

  // An emergency change is never flagged.
  await createChange(page, "E2E Emergency mail fix", { type: "Emergency", start: "2031-01-04T12:00", end: "2031-01-04T14:00" });
  await expect(page.getByRole("alert").filter({ hasText: "freeze window" })).toHaveCount(0);
  await expect(page.getByText("Also scheduled at the same time:")).toBeVisible();
  expect(url).toMatch(/changes\/\d+/);
});

test("a technician runs a standard change: stage tasks gate the move, then it closes", async ({ page }) => {
  test.setTimeout(120_000);
  await asTech(page);
  // Picking the Standard type no longer skips CAB; the pre-approved template does.
  await page.goto("/changes/new");
  await page.getByLabel("Title").fill("E2E Type alone keeps CAB");
  await page.getByLabel("Change type").selectOption({ label: "Standard" });
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Type alone keeps CAB" })).toBeVisible();
  await expect(page.locator("ol[aria-label=Stages] li")).toContainText(["CAB evaluation"]);

  await page.goto("/changes/new");
  await pickTemplate(page, "Restart a service (standard change)");
  await page.getByLabel("Title").fill("E2E Rotate the web certificates");
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Rotate the web certificates" })).toBeVisible();
  const url = page.url();
  await expect(page.locator("ol[aria-label=Stages] li")).toHaveText(["Submission", "Implementation", "Close"]);
  await page.getByRole("button", { name: "Move to Implementation" }).click();
  await expect(page.locator("[aria-current=step]")).toHaveText("Implementation");

  await page.goto(`${url}?tab=stages`);
  const impl = page.locator("div.rounded-lg", { hasText: "Implementation notes" });
  await impl.locator("#task-implementation-title").fill("Install the new certificate");
  await impl.getByRole("button", { name: "Add task" }).click();
  await expect(impl.getByText("Install the new certificate")).toBeVisible();
  await page.getByRole("button", { name: "Move to Close" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Finish the Implementation tasks first." })).toBeVisible();
  // The template brought two Implementation tasks of its own; finish all of them.
  const complete = impl.getByRole("button", { name: "Complete" });
  await expect(complete).toHaveCount(3);
  for (let left = 3; left > 0; left--) {
    await complete.first().click();
    await expect(complete).toHaveCount(left - 1);
  }
  await page.getByRole("button", { name: "Move to Close" }).click();
  await expect(page.locator("[aria-current=step]")).toHaveText("Close");
  // Technicians finish their own changes.
  await page.getByLabel("Status in Close").selectOption({ label: "Completed" });
  await page.getByRole("button", { name: "Update status" }).click();
  await expect(page.getByText("Completed", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Update status" })).toHaveCount(0);
});

test("settings selects show the saved value after saving", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/itsm-settings");
  const rule = page.getByLabel("CAB decision");
  const before = await rule.inputValue();
  const other = before === "ALL" ? "ANY" : "ALL";
  await rule.selectOption(other);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  await expect(rule).toHaveValue(other);
  await page.reload();
  await expect(rule).toHaveValue(other);
  await rule.selectOption(before);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  await expect(rule).toHaveValue(before);
});

test("change admin pages and the calendar render", async ({ page }) => {
  test.setTimeout(120_000);
  await asAdmin(page);
  for (const path of [
    "/changes",
    "/changes?view=cab",
    "/changes/calendar?days=90",
    "/admin/change-statuses",
    "/admin/change-roles",
    "/admin/change-roles/new",
    "/admin/release-roles",
    "/admin/release-roles/new",
    "/admin/change-workflows",
    "/admin/change-workflows/new",
    "/admin/cabs",
    "/admin/change-windows",
    "/admin/lookups/change-types",
    "/admin/lookups/change-risks",
  ]) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(200);
  }
  await page.goto("/admin/change-statuses");
  await expect(page.getByText("Waiting for CAB")).toBeVisible();
  await page.goto("/admin/lookups/change-types");
  // Type defaults always include CAB evaluation.
  await expect(page.getByRole("cell", { name: "Emergency change" })).toBeVisible();
  // The whole cell: the description of the type Standard speaks of "a standard change template".
  await expect(page.getByRole("cell", { name: "Standard change", exact: true })).toHaveCount(0);
});
