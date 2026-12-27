// Phase 357: which requests a requester may view in the portal, set per requester. An admin picks
// "All requests of their site" on the requester's page; the requester then gets "My site's requests"
// (never a "department" label), opens a neighbour's request read-only, and finds it by search; with
// "Their own requests only" the view and the request are gone again.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

/** Runs the p357 database task and returns what it printed after "P357 ". */
function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p357", ...args], { encoding: "utf8", shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P357 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

type Made = { tag: string; requesterId: string; neighbour: string; site: { number: number; subject: string }; dept: { number: number; subject: string }; note: string };
const FIELD = "Requests they may view in the portal";
const views = (page: Page) => page.getByRole("navigation", { name: "Request views" });

/** The admin picks a choice on the requester's page and saves; the stored value and its audit entry are read back. */
async function choose(admin: Page, requesterId: string, label: string) {
  await admin.goto(`/admin/users/${requesterId}`);
  await admin.getByLabel(FIELD).selectOption({ label });
  await admin.getByRole("button", { name: "Save", exact: true }).click();
  await admin.waitForURL(/\/admin\/users\?type=REQUESTER&saved=/, { timeout: 60_000 });
  return task<{ scope: string | null; audited: unknown; action: string | null }>("state");
}

test("an admin sets which requests one requester may view, and the portal follows it", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const r = task<Made>("make");
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  try {
    await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    // Setup says where the switch stops applying; a technician's form has no such choice.
    await admin.goto("/admin/portal-settings");
    await expect(admin.getByText(/For one requester, the choice under Requests they may view in the portal .* takes the place of this switch\./)).toBeVisible();
    await admin.goto("/admin/users/new");
    await expect(admin.getByRole("heading", { level: 1, name: "New technician" })).toBeVisible();
    await expect(admin.getByLabel(FIELD)).toHaveCount(0);

    // The requester's page: not set at first, the four choices of the reference, and the customer's (Phase 500).
    await admin.goto(`/admin/users/${r.requesterId}`);
    const field = admin.getByLabel(FIELD);
    await expect(field).toHaveValue("");
    await expect(field.locator("option")).toHaveText([
      "Follow the portal setting",
      "Their own requests only",
      "Their department's requests at their site",
      "Their department's requests at all sites",
      "All requests of their site",
      "All requests of their customer (the whole company)",
    ]);

    // Not set, with the desk-wide switch off: the requester has no view of colleagues' requests.
    await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await page.goto("/portal/requests?tab=site");
    await expect(page.getByRole("heading", { level: 1, name: "My open requests" })).toBeVisible();
    expect((await page.goto(`/portal/requests/${r.site.number}`))?.status()).toBe(404);

    // The site scope, saved and audited with the form's other fields.
    expect(await choose(admin, r.requesterId, "All requests of their site")).toEqual({ scope: "site", audited: "site", action: "update" });
    await admin.goto(`/admin/users/${r.requesterId}`);
    await expect(admin.getByLabel(FIELD)).toHaveValue("site");

    // The requester: a view named after the site, none named after the department.
    await page.goto("/portal/requests");
    await openDetails(page.locator('details[data-menu="views"]'));
    await expect(views(page).getByRole("link", { name: "My site's requests" })).toBeVisible();
    await expect(views(page).getByRole("link", { name: /department/i })).toHaveCount(0);
    await views(page).getByRole("link", { name: "My site's requests" }).click();
    await expect(page).toHaveURL(/tab=site/);
    await expect(page.getByRole("heading", { level: 1, name: "My site's requests" })).toBeVisible();
    // The neighbour's request at the site, with who raised it; not the department's request at no site.
    const row = page.getByRole("row").filter({ hasText: r.site.subject });
    await expect(row).toContainText(r.neighbour);
    await expect(page.getByRole("row").filter({ hasText: r.dept.subject })).toHaveCount(0);
    // The department's address gives no such view to someone with the site scope.
    await page.goto("/portal/requests?tab=department");
    await expect(page.getByRole("heading", { level: 1, name: "My open requests" })).toBeVisible();

    // Read, not act: no message box, no actions; the internal note stays hidden.
    await page.goto("/portal/requests?tab=site");
    await page.getByRole("link", { name: r.site.subject }).click();
    await expect(page.getByRole("heading", { level: 1, name: r.site.subject })).toBeVisible();
    await expect(page.getByText("You can read this request because it was raised at your site.")).toBeVisible();
    await expect(page.getByText(/raised in your department/)).toHaveCount(0);
    await expect(page.getByLabel("Add a message")).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Record actions" })).toHaveCount(0);
    await expect(page.getByText(r.note)).toHaveCount(0);
    // Its edit page is the requester's own only.
    expect((await page.goto(`/portal/requests/${r.site.number}/edit`))?.status()).toBe(404);
    // The department's request at no site is not readable under the site scope.
    expect((await page.goto(`/portal/requests/${r.dept.number}`))?.status()).toBe(404);

    // Search goes by the same scope.
    await page.goto(`/portal/search?q=${encodeURIComponent(`E2E P357 ${r.tag}`)}`);
    await expect(page.getByRole("link", { name: r.site.subject })).toBeVisible();
    await expect(page.getByRole("link", { name: r.dept.subject })).toHaveCount(0);

    // Their department across all sites: the other request, under the department's name.
    expect((await choose(admin, r.requesterId, "Their department's requests at all sites")).scope).toBe("department");
    await page.goto("/portal/requests?tab=department");
    await expect(page.getByRole("heading", { level: 1, name: "My department's requests" })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: r.dept.subject })).toHaveCount(1);
    await expect(page.getByRole("row").filter({ hasText: r.site.subject })).toHaveCount(0);
    await page.getByRole("link", { name: r.dept.subject }).click();
    await expect(page.getByText("You can read this request because it was raised in your department.")).toBeVisible();

    // Their own only: the views and both requests are gone.
    expect(await choose(admin, r.requesterId, "Their own requests only")).toEqual({ scope: "own", audited: "own", action: "update" });
    await page.goto("/portal/requests?tab=site");
    await expect(page.getByRole("heading", { level: 1, name: "My open requests" })).toBeVisible();
    await openDetails(page.locator('details[data-menu="views"]'));
    await expect(views(page).getByRole("link", { name: /site|department/i })).toHaveCount(0);
    expect((await page.goto(`/portal/requests/${r.site.number}`))?.status()).toBe(404);
    expect((await page.goto(`/portal/requests/${r.dept.number}`))?.status()).toBe(404);

    // Back to the portal setting: stored as not set.
    expect(await choose(admin, r.requesterId, "Follow the portal setting")).toEqual({ scope: null, audited: null, action: "update" });
  } finally {
    task("off", r.tag);
    await adminCtx.close();
  }
});
