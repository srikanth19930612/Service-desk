import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_EDITOR_EMAIL, E2E_REQUESTER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function asAdmin(page: Page) {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await expect(page.getByRole("link", { name: "Admin", exact: true })).toBeVisible();
}

async function pickRequester(page: Page, text: string) {
  await page.getByRole("combobox", { name: "Requester" }).fill(text);
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
}

test("create a request, reply, note, and resolve it", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/requests/new");
  await pickRequester(page, "E2E Requester");
  await page.getByLabel("Subject *").fill("E2E printer jammed on floor 3");
  await page.getByLabel("Description").fill("Paper stuck in tray 2.");
  await page.getByRole("button", { name: "Create request" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "E2E printer jammed on floor 3" })).toBeVisible();
  await expect(page.getByText("Paper stuck in tray 2.")).toBeVisible();

  // Reply (emails the requester) then an internal note. The composer opens from "Reply all".
  await page.getByRole("link", { name: "Reply all", exact: true }).click();
  await page.getByLabel("Message").fill("We are sending someone over.");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Reply sent.")).toBeVisible();
  await expect(page.getByText("We are sending someone over.")).toBeVisible();

  await page.getByLabel("Add a note").check();
  await page.getByLabel("Message").fill("Tray 2 roller looks worn.");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Tray 2 roller looks worn.")).toBeVisible();
  await expect(page.getByText("· internal")).toBeVisible();

  // Resolving without a resolution is refused, then succeeds with one.
  await page.getByRole("link", { name: "Details" }).click();
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("Add a resolution before resolving or closing.").first()).toBeVisible();
  await page.getByLabel("Resolution", { exact: true }).fill("Replaced the roller.");
  await page.getByRole("button", { name: "Apply" }).click();
  // Once resolved, the form is replaced by the read-only resolution and the SLA panel shows the time.
  await expect(page.getByText("Replaced the roller.")).toBeVisible();
  // The SLA card's "Resolved" row (the inline Status select in the properties card has an option of that name too).
  await expect(page.locator("aside span").filter({ hasText: /^Resolved$/ })).toBeVisible();

  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByText("Request created")).toBeVisible();
  await expect(page.getByText("Reply sent")).toBeVisible();
});

test("quick update changes status and SLA pauses on hold", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/requests/new");
  await pickRequester(page, "E2E Requester");
  await page.getByLabel("Subject *").fill("E2E hold me");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E hold me" })).toBeVisible();

  await page.locator("aside").getByLabel("Status", { exact: true }).selectOption({ label: "On Hold" });
  await page.getByRole("button", { name: "Update" }).click();
  await expect(page.getByText("SLA paused")).toBeVisible();
});

test("request list views, search and bulk pick up", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/requests?view=all&q=E2E%20visible");
  await expect(page.getByRole("link", { name: "E2E visible to group A" })).toBeVisible();
  await expect(async () => {
    await page.getByRole("checkbox", { name: "Select all" }).check();
    await expect(page.getByText("1 selected")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.getByRole("button", { name: "Pick up", exact: true }).click();
  await expect(page.getByText(/request\(s\) updated/)).toBeVisible();
  await page.goto("/requests?view=mine&q=E2E%20visible");
  await expect(page.getByRole("link", { name: "E2E visible to group A" })).toBeVisible();
});

test("CSV export downloads", async ({ page }) => {
  await asAdmin(page);
  const res = await page.request.get("/requests/export?view=all&q=E2E");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/csv");
  expect(await res.text()).toContain("E2E visible to group A");
});

test("group-scoped technicians cannot open other groups' requests", async ({ page }) => {
  await signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  // Search for both seeded subjects only: a plain "E2E" search pages them off the first 25 rows
  // once earlier specs have added their own E2E requests.
  await page.goto("/requests?view=all&q=group%20A");
  await expect(page.getByRole("link", { name: "E2E visible to group A" })).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E hidden from group A" })).toHaveCount(0);

  // Find the hidden request's number via the admin-only CSV? No: guess by direct URL instead.
  const visibleHref = await page.getByRole("link", { name: "E2E visible to group A" }).getAttribute("href");
  const visibleNumber = Number(visibleHref!.split("/").pop());
  const res = await page.goto(`/requests/${visibleNumber + 1}`);
  expect(res?.status()).toBe(404);
  const exportText = await (await page.request.get("/requests/export?view=all&q=E2E")).text();
  expect(exportText).not.toContain("E2E hidden from group A");
});

const ADMIN_PAGES = [
  ["/admin/categories", "Categories"],
  ["/admin/lookups/statuses", "Statuses"],
  ["/admin/lookups/priorities", "Priorities"],
  ["/admin/priority-matrix", "Priority matrix"],
  ["/admin/request-settings", "Request settings"],
  ["/admin/templates", "Request templates"],
  ["/admin/response-templates", "Reply and resolution templates"],
  ["/admin/custom-fields", "Additional request fields"],
  ["/admin/form-rules", "Form rules"],
  ["/admin/change-templates", "Change templates"],
  ["/search", "Search"],
  ["/notifications", "Notifications"],
  ["/activities", "Activities"],
  ["/reminders", "All reminders"],
  ["/maintenance/calendar", "Maintenance calendar"],
  ["/admin/work-templates", "Checklists and task templates"],
  ["/admin/problem-templates", "Problem templates"],
  ["/admin/release-templates", "Release templates"],
  ["/assets/consumables", "Consumables"],
  ["/activities/new", "New activity"],
  ["/admin/record-fields", "Additional fields for problems, changes, releases, assets and CIs"],
  ["/admin/operations-templates", "Project, purchase order and contract templates"],
  ["/assets/groups", "Asset groups"],
  ["/scheduler", "Scheduler"],
  ["/scheduler?tab=team", "Scheduler"],
  ["/timesheets", "My timesheet"],
  ["/requests?layout=board", "Open requests"],
  ["/requests?layout=templates", "Open requests"],
  ["/requests?layout=card", "Open requests"],
  ["/requests?layout=split", "Open requests"],
  ["/requests?view=my_pending", "My pending requests or tasks"],
  ["/requests?view=reportees", "Raised by my direct reportees"],
  ["/requests?view=approved_by_me", "Approved by me"],
  ["/requests?view=updated_by_me", "Updated by me"],
  ["/requests?view=from_maintenance", "From maintenance"],
  ["/problems?layout=board", "Open"],
  ["/changes?layout=board", "Open"],
  ["/dashboard/customise", "Customise your dashboard"],
  ["/requests?view=shared", "Shared with me"],
  ["/admin/purchase-approvals", "Purchase approval levels"],
  ["/admin/life-cycles", "Life cycles"],
  ["/admin/life-cycles?module=problem", "Life cycles"],
  ["/admin/life-cycles?module=asset", "Life cycles"],
  ["/admin/life-cycles/problem/new", "New problem life cycle"],
  ["/admin/life-cycles/asset/new", "New asset life cycle"],
  ["/admin/closure-rules", "Closure rules"],
  ["/admin/closure-rules?tab=change", "Closure rules"],
  ["/admin/life-cycles/new", "New life cycle"],
  ["/requests?view=archived", "Archived requests"],
  ["/team", "Team"],
  ["/admin/mailbox", "Mailbox"],
  ["/admin/mail-filter", "Mail filter"],
  ["/admin/org-roles", "Organization roles"],
  ["/admin/appearance", "Appearance and navigation"],
  ["/assets/acknowledgements", "Asset acknowledgements"],
  ["/assets/allocation", "Asset allocation"],
  ["/assets/replenishment", "Replenishment"],
  ["/admin/org-roles/new", "New organization role"],
  ["/admin/lookups/project-types", "Project types"],
  ["/admin/lookups/project-statuses", "Project statuses"],
  ["/admin/project-roles", "Project roles"],
  ["/admin/project-roles/new", "New project role"],
  ["/admin/lookups/announcement-templates", "Announcement templates"],
  ["/admin/import", "Import data"],
  ["/admin/import?module=requests", "Import data"],
  ["/admin/import-history", "Import history"],
  ["/admin/backups", "Backups"],
  ["/admin/retention", "Data retention"],
  ["/admin/malware-scan", "Malware scan"],
  ["/admin/evidence", "Evidence pack"],
  ["/admin/dashboards/alerts", "Dashboard alert levels"],
  ["/admin/users/import", "Import users"],
  ["/admin/lookups/announcement-types", "Announcement types"],
  ["/admin/lookups/solution-templates", "Solution templates"],
  ["/requests?view=awaiting", "Awaiting update"],
  ["/admin/operations-settings", "Contract, purchase and project settings"],
  ["/admin/lookups/unavailability-types", "Unavailability types"],
  ["/admin/purchase-approvals/new", "New approval level"],
  ["/assets/audits", "Physical audits"],
  ["/projects/resources", "Project resources"],
  ["/admin/slas", "Service level agreements"],
  ["/admin/business-rules", "Business rules"],
  ["/admin/auto-assign", "Technician auto-assign"],
  ["/admin/notifications", "Notification rules"],
  ["/admin/notifications?module=change", "Notification rules"],
  ["/admin/custom-actions", "Custom actions"],
  ["/admin/custom-actions/new?kind=WEBHOOK", "New webhook"],
  ["/admin/custom-actions/new?kind=TIMER", "New timer"],
  ["/admin/triggers", "Triggers"],
  ["/admin/triggers/new", "New trigger"],
  ["/admin/custom-menu", "Custom menu"],
  ["/admin/leave", "Technician leave"],
  ["/admin/system-status", "System status"],
  ["/approvals", "My pending approvals"],
  ["/", "Good "],
  ["/dashboard", "Helpdesk Dashboard"],
] as const;

for (const [path, heading] of ADMIN_PAGES) {
  test(`page ${path} renders`, async ({ page }) => {
    await asAdmin(page);
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  });
}

test("a business rule routes new requests to a group", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/business-rules/new");
  await page.getByLabel("Name").fill("E2E route VPN");
  await page.getByRole("button", { name: "+ Add condition" }).click();
  await page.getByLabel("Field").selectOption({ label: "Subject" });
  await page.getByLabel("Operator").selectOption({ label: "contains" });
  await page.getByLabel("Value", { exact: true }).fill("e2e-vpn");
  await page.getByRole("button", { name: "+ Set a field" }).click();
  await page.getByLabel("Field to set").selectOption({ label: "Group" });
  await page.getByLabel("Value", { exact: true }).last().selectOption({ label: "E2E Group A" });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E route VPN" })).toBeVisible();

  await page.goto("/requests/new");
  await pickRequester(page, "E2E Requester");
  await page.getByLabel("Subject *").fill("E2E e2e-vpn will not connect");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E e2e-vpn will not connect" })).toBeVisible();
  await expect(page.locator("aside").getByLabel("Group")).toHaveValue(/.+/);
  await expect(page.locator("aside").getByLabel("Group").locator("option:checked")).toHaveText("E2E Group A");
});

test("edit permission alone cannot resolve a request", async ({ page }) => {
  await signIn(page, E2E_EDITOR_EMAIL, process.env.E2E_EDITOR_PASSWORD!);
  await page.goto("/requests?view=all&q=E2E%20visible");
  await page.getByRole("link", { name: "E2E visible to group A" }).click();
  await page.locator("aside").getByLabel("Status", { exact: true }).selectOption({ label: "Closed" });
  await page.getByRole("button", { name: "Update" }).click();
  await expect(page.getByText("You do not have permission to resolve or close requests.")).toBeVisible();
});

test("a requester approver decides on the approvals page", async ({ page }) => {
  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await page.goto("/approvals");
  await expect(page.getByRole("heading", { level: 1, name: "My pending approvals" })).toBeVisible();
  await expect(page.getByText("E2E needs approval")).toBeVisible();
  await page.getByLabel("Comment").fill("Looks fine.");
  await page.getByRole("button", { name: "Submit decision" }).click();
  // The decided approval leaves the pending list.
  await expect(page.getByText("Nothing to approve right now.")).toBeVisible();
});
