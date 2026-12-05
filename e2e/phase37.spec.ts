// Phase 37: the requester portal on the console's frame.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_OTHER_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asRequester = (page: Page) => signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asOther = (page: Page) => signIn(page, E2E_OTHER_EMAIL, process.env.E2E_OTHER_PASSWORD!);

/** Raises "Install software" from the catalog and returns the new request's number. */
async function raiseSoftwareRequest(page: Page, subject: string) {
  await page.goto("/portal/catalog?q=install");
  await page.getByRole("link", { name: /Install software/ }).click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByLabel("Software name and version *").fill("Diagram editor 4.2");
  await page.getByLabel("Do you already have a licence? *").selectOption("no");
  await page.getByRole("button", { name: "Submit request" }).click();
  // A run's first portal save can take longer than the usual wait on the dev server.
  await expect(page.getByText(/your request .* has been received/)).toBeVisible({ timeout: 15_000 });
  return page.url().match(/requests\/(\d+)/)![1];
}

test("the portal sits on the console's frame: module rail, top bar, tiles and widgets", async ({ page }) => {
  await asRequester(page);
  await expect(page).toHaveURL(/\/portal$/);
  const rail = page.getByRole("navigation", { name: "Modules" });
  await expect(rail.getByRole("link", { name: "Home", exact: true })).toHaveAttribute("aria-current", "page");
  for (const name of ["Requests", "Catalog", "Solutions", "Assets"]) await expect(rail.getByRole("link", { name, exact: true })).toBeVisible();
  // Requester modules only, and the bell stays the one way to the notifications.
  await expect(rail.getByRole("link", { name: "Problems" })).toHaveCount(0);
  await expect(rail.getByRole("link", { name: /Notifications/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New", exact: true })).toHaveCount(0);
  await page.getByLabel("Account menu").click();
  await expect(page.getByRole("link", { name: "My account" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Technician console" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // The hero: search, then the tiles; the widgets under it.
  await expect(page.getByRole("search", { name: "Portal search" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Something not working/ })).toHaveAttribute("href", /^\/portal\/new\/[^/?]+$/);
  await expect(page.getByRole("link", { name: /^Need something new/ })).toHaveAttribute("href", "/portal/catalog");
  await expect(page.getByRole("link", { name: /^Need quick answers/ })).toHaveAttribute("href", "/portal/solutions");
  await expect(page.getByRole("region", { name: "My summary" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Announcements" })).toBeVisible();
  await expect(page.getByRole("region", { name: "My assets" })).toBeVisible();

  // "/" jumps to the top bar's search (pressed again if the scripts were still loading), which searches the portal.
  await expect(async () => {
    await page.keyboard.press("/");
    await expect(page.getByLabel("Search everything")).toBeFocused({ timeout: 1000 });
  }).toPass();
  await page.keyboard.type("software");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/portal\/search\?q=software/);

  // Announcements sit in the tab row with the rest: requesters have no More menu.
  await expect(rail.getByText("More", { exact: true })).toHaveCount(0);
  await rail.getByRole("link", { name: "Announcements" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Announcements" })).toBeVisible();
});

test("every portal tab is in the row, reachable on wide screens and on phones", async ({ page }) => {
  await asRequester(page);
  // A laptop, a short window and a phone (where the row scrolls sideways).
  for (const size of [{ width: 1440, height: 900 }, { width: 1366, height: 420 }, { width: 375, height: 812 }]) {
    await page.setViewportSize(size);
    await page.goto("/portal");
    const rail = page.getByRole("navigation", { name: "Modules" });
    await expect(rail.getByText("More", { exact: true })).toHaveCount(0);
    const link = rail.getByRole("link", { name: "Announcements" });
    await link.scrollIntoViewIfNeeded();
    await expect(link).toBeVisible();
    // Seen by a person, not only by the test: nothing clips or covers the link at its centre.
    const onTop = await link.evaluate((a) => {
      const r = a.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit === a || a.contains(hit);
    });
    expect(onTop, `Announcements tab at ${size.width}px`).toBe(true);
  }
});

test("the rail follows the portal tabs, and a tab switched off stays reachable by its address", async ({ page, browser }) => {
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await asAdmin(admin);
  const assetsTab = async (on: boolean) => {
    await admin.goto("/admin/portal-settings");
    const box = admin.getByRole("group", { name: "Portal navigation (Home always shows)" }).getByLabel("Assets", { exact: true });
    if (on) await box.check();
    else await box.uncheck();
    await admin.getByRole("button", { name: "Save" }).first().click();
    await expect(admin.getByText("Settings saved.").first()).toBeVisible();
  };
  await assetsTab(false);
  try {
    await asRequester(page);
    const rail = page.getByRole("navigation", { name: "Modules" });
    await expect(rail.getByRole("link", { name: "Requests", exact: true })).toBeVisible();
    await expect(rail.getByRole("link", { name: "Assets", exact: true })).toHaveCount(0);
    // The home drops the tab's widget with it.
    await expect(page.getByRole("region", { name: "My summary" })).toBeVisible();
    await expect(page.getByRole("region", { name: "My assets" })).toHaveCount(0);
    await page.goto("/portal/assets");
    await expect(page.getByRole("heading", { level: 1, name: "My assets" })).toBeVisible();
  } finally {
    await assetsTab(true);
    await adminCtx.close();
  }
});

test("approvals and My account open inside the portal for requesters and inside the console for technicians", async ({ page, browser }) => {
  await asRequester(page);
  const rail = page.getByRole("navigation", { name: "Modules" });
  await page.goto("/approvals");
  await expect(rail.getByRole("link", { name: /^Approvals/ })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 1, name: "My pending approvals" })).toBeVisible();
  // The portal's own top bar (Phase 339: its title, or the instance name).
  await expect(page.locator('header a[href="/portal"]')).toBeVisible();
  await page.goto("/account");
  await expect(page.getByRole("heading", { level: 1, name: "My account" })).toBeVisible();
  await expect(rail.locator('a[href="/portal"]')).toHaveCount(1);

  const ctx = await browser.newContext();
  const tech = await ctx.newPage();
  await asAdmin(tech);
  const techRail = tech.getByRole("navigation", { name: "Modules" });
  await tech.goto("/approvals");
  await expect(tech.getByRole("heading", { level: 1, name: "My pending approvals" })).toBeVisible();
  await expect(techRail.locator('a[href="/requests"]')).toHaveCount(1);
  await expect(techRail.locator('a[href="/portal"]')).toHaveCount(0);
  // A technician visiting the portal finds the way back in the account menu.
  await tech.goto("/portal");
  await tech.getByLabel("Account menu").click();
  await tech.getByRole("link", { name: "Technician console" }).click();
  await expect(tech).toHaveURL(/^https?:\/\/[^/]+\/$/);
  await expect(techRail.locator('a[href="/portal"]')).toHaveCount(0);
  await ctx.close();
});

test("My summary opens the requester's own requests filtered, and nobody else reaches them", async ({ page, browser }) => {
  await asRequester(page);
  const subject = `E2E p37 summary ${Date.now()}`;
  const number = await raiseSoftwareRequest(page, subject);
  await page.goto("/portal");
  await page.getByRole("region", { name: "My summary" }).getByRole("link", { name: /Pending/ }).click();
  await expect(page).toHaveURL(/filter=pending/);
  await expect(page.getByRole("link", { name: subject })).toBeVisible();
  await expect(page.getByRole("link", { name: "Clear the Pending filter" })).toBeVisible();
  // A filter of the closed tab leaves the open request out.
  await page.goto("/portal/requests?tab=closed&filter=done");
  await expect(page.getByRole("heading", { level: 1, name: "My closed requests" })).toBeVisible();
  await expect(page.getByRole("link", { name: subject })).toHaveCount(0);

  // A colleague in the same department (department view off) neither lists nor opens it.
  const ctx = await browser.newContext();
  const other = await ctx.newPage();
  await asOther(other);
  await other.goto("/portal/requests?tab=open&filter=pending");
  await expect(other.getByRole("heading", { level: 1, name: "My open requests" })).toBeVisible();
  await expect(other.getByRole("link", { name: subject })).toHaveCount(0);
  expect((await other.goto(`/portal/requests/${number}`))?.status()).toBe(404);
  await ctx.close();
});

test("the request page offers only the requester's actions, and Reopen brings a fixed request back", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await asRequester(page);
  const number = await raiseSoftwareRequest(page, "E2E p37 actions");
  const actions = page.getByRole("group", { name: "Record actions" });
  await expect(page.getByRole("link", { name: "Back to my requests" })).toBeVisible();
  await expect(actions.getByText("Cancel", { exact: true })).toBeVisible();
  // With the default settings: no editing, no closing from the group and no Actions menu.
  await expect(actions.getByText("Edit", { exact: true })).toHaveCount(0);
  await expect(actions.getByText("Close", { exact: true })).toHaveCount(0);
  await expect(page.locator('details[data-menu="actions"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy the request ID" })).toBeVisible();

  // A technician resolves it.
  const ctx = await browser.newContext();
  const tech = await ctx.newPage();
  await asAdmin(tech);
  await tech.goto(`/requests/${number}?tab=details`);
  await tech.getByLabel("Resolution", { exact: true }).fill("E2E p37 reinstalled the editor.");
  await tech.getByRole("button", { name: "Apply" }).click();
  // Wait for the save, not the editor's own text (see portal.spec): the editor goes once resolved.
  await expect(tech.getByLabel("Resolution", { exact: true })).toHaveCount(0, { timeout: 15_000 });
  await expect(tech.getByText("E2E p37 reinstalled the editor.")).toBeVisible();
  await ctx.close();

  // The requester sees the fix, cannot cancel any more, and reopens it.
  await page.goto(`/portal/requests/${number}`);
  await expect(page.getByText("We think this is fixed.")).toBeVisible();
  await expect(actions.getByText("Cancel", { exact: true })).toHaveCount(0);
  await actions.getByText("Reopen", { exact: true }).click();
  await page.getByLabel("What is still wrong?").fill("E2E p37 the editor crashes again.");
  await page.getByRole("button", { name: "Reopen request" }).click();
  await expect(page.getByText("E2E p37 the editor crashes again.")).toBeVisible();
  await expect(page.getByText("We think this is fixed.")).toHaveCount(0);
  await expect(actions.getByText("Reopen", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Add a message")).toBeVisible();
});

test("Report an issue from My assets raises an incident linked to that asset, for its owner only", async ({ page, browser }) => {
  const name = `E2E p37 laptop ${Date.now()}`;
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await asAdmin(admin);
  await admin.goto("/assets/new");
  await admin.getByLabel("Name", { exact: true }).fill(name);
  await admin.getByLabel("Product").selectOption({ label: "Standard business laptop 14-inch (Laptop)" });
  await admin.getByLabel("Serial number").fill(`E2E-P37-${Date.now()}`);
  await admin.getByRole("combobox", { name: "Assigned to" }).fill("E2E Requester");
  await admin.getByRole("option", { name: /E2E Requester/ }).getByRole("button").click();
  await admin.getByRole("button", { name: "Add asset" }).click();
  await expect(admin.getByRole("heading", { level: 1, name })).toBeVisible();

  await asRequester(page);
  await page.goto("/portal/assets");
  await page.getByRole("link", { name: `Report an issue with ${name}` }).click();
  await expect(page).toHaveURL(/\/portal\/new\/[^/?]+\?asset=/);
  const formUrl = page.url();
  const assetId = new URL(formUrl).searchParams.get("asset")!;
  await expect(page.getByText(/^Asset : E2E p37 laptop/)).toBeVisible();
  await expect(page.getByLabel("Subject *")).toHaveValue(`Problem with ${name}`);
  await page.getByRole("button", { name: "Submit request" }).click();
  await expect(page.getByText(/your request .* has been received/)).toBeVisible();
  const number = page.url().match(/requests\/(\d+)/)![1];

  // The technicians find the asset linked on the request.
  await admin.goto(`/requests/${number}?tab=details`);
  // The asset shows in the request's Assets panel (the side panel holds another, folded link).
  await expect(admin.locator(`a[href="/assets/${assetId}"]`).filter({ visible: true }).first()).toBeVisible();
  await adminCtx.close();

  // On anyone else's form the same address ignores the asset.
  const otherCtx = await browser.newContext();
  const other = await otherCtx.newPage();
  await asOther(other);
  await other.goto(formUrl);
  await expect(other.getByLabel("Subject *")).toBeVisible();
  await expect(other.getByLabel("Subject *")).not.toHaveValue(/Problem with/);
  await expect(other.getByText(/^Asset :/)).toHaveCount(0);
  await otherCtx.close();
});

test("long numbers in portal searches and addresses match nothing instead of failing", async ({ page }) => {
  await asRequester(page);
  for (const url of ["/portal/search?q=12345678901", "/portal/requests?q=INC-12345678901"]) {
    expect((await page.goto(url))?.status(), url).toBe(200);
  }
  for (const url of ["/portal/requests/12345678901", "/portal/solutions/99999999999"]) {
    expect((await page.goto(url))?.status(), url).toBe(404);
  }
});

test("the service catalog is a tree of categories beside the services", async ({ page }) => {
  await asRequester(page);
  await page.goto("/portal/catalog");
  const tree = page.getByRole("navigation", { name: "Service categories" });
  await expect(tree.getByRole("link", { name: /^All services/ }).last()).toHaveAttribute("aria-current", "page");
  await tree.getByRole("link", { name: /^Software/ }).last().click();
  await expect(page).toHaveURL(/category=/);
  await expect(page.getByRole("heading", { level: 1, name: "Software" })).toBeVisible();
  // The category's description from Setup sits above its services.
  await expect(page.getByText("Installing and licensing applications")).toBeVisible();
  await expect(page.getByRole("link", { name: "Install software" })).toBeVisible();
  // The rail keeps Catalog current on the catalog and on the request form it opens.
  const catalog = page.getByRole("navigation", { name: "Modules" }).getByRole("link", { name: "Catalog", exact: true });
  await expect(catalog).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Install software" }).click();
  await expect(page).toHaveURL(/\/portal\/new\//);
  await expect(catalog).toHaveAttribute("aria-current", "page");
});
