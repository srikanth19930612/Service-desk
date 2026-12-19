import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asTech = (page: Page) => signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);

test("a group technician's report never counts other groups' requests", async ({ page, browser }) => {
  await asTech(page);
  await page.goto("/reports/lib/open-by-group");
  await expect(page.getByRole("heading", { level: 1, name: "Open requests by group" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "E2E Group A", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "E2E Group B", exact: true })).toHaveCount(0);
  await expect(page.getByRole("img", { name: /Bar chart/ })).toBeVisible();

  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await asAdmin(admin);
  await admin.goto("/reports/lib/open-by-group");
  await expect(admin.getByRole("cell", { name: "E2E Group B", exact: true })).toBeVisible();
  await ctx.close();
});

test("a technician builds, saves and exports a report", async ({ page }) => {
  await asTech(page);
  await page.goto("/reports/new");
  await page.getByLabel("Data").selectOption("requests");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByLabel("Report type").selectOption("summary");
  await page.getByLabel("Group by (summary, matrix rows)").selectOption("priority");
  await page.getByLabel("Period").selectOption("all");
  await page.getByRole("button", { name: "Show report" }).click();
  await expect(page.getByRole("columnheader", { name: "Priority" })).toBeVisible();
  await page.getByLabel("Report name").fill("E2E Requests by priority");
  await page.getByRole("button", { name: "Save report" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Requests by priority" })).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export CSV" }).click();
  const file = await download;
  const text = await (await file.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString("utf8"));
  expect(text).toContain("Priority,Count");

  await page.goto("/reports");
  await expect(page.getByRole("link", { name: "E2E Requests by priority" })).toBeVisible();
});

test("a report owner schedules a weekly email", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/reports/lib/created-per-month");
  await expect(page.getByRole("img", { name: /Column chart/ })).toBeVisible();
  await page.getByRole("link", { name: "Customise" }).click();
  await page.getByRole("button", { name: "Show report" }).click();
  await page.getByLabel("Report name").fill("E2E Monthly volume");
  await page.getByRole("button", { name: "Save report" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Monthly volume" })).toBeVisible();
  await page.getByLabel("Send to").selectOption({ label: "E2E Tech" });
  await page.getByRole("button", { name: "Add schedule" }).click();
  await expect(page.getByText(/Every Monday at 08:00/)).toBeVisible();
  await expect(page.getByText(/to E2E Tech/)).toBeVisible();
});

test("every library report runs for an admin", async ({ page }) => {
  test.setTimeout(180_000); // twenty-odd report pages, each compiled on first visit in dev
  await asAdmin(page);
  // Each page also fetches what it links to ahead of time. Nobody opens every report within a minute;
  // this test can, and would then meet the limit on requests (SEC-37).
  await page.route("**/*", (route) => (route.request().headers()["next-router-prefetch"] ? route.abort() : route.continue()));
  await page.goto("/reports");
  const links = await page.locator('a[href^="/reports/lib/"]').evaluateAll((els) => els.map((e) => e.getAttribute("href")!));
  expect(links.length).toBeGreaterThan(10);
  for (const href of links) {
    const res = await page.goto(href);
    expect(res?.status(), href).toBe(200);
    await expect(page.getByText(/no longer available|do not have access|can no longer be read/), href).toHaveCount(0);
    await expect(page.getByRole("table").or(page.getByText("Nothing matches.")).first(), href).toBeVisible();
  }
});
