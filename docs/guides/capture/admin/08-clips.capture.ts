// Admin guide clips. What a clip saves is fictional and is deleted again straight after it
// (in a separate page, in `finally`). The new technician and the backup schedule are filled in
// but never saved: people cannot be deleted, and a saved schedule would ask the server for backups.
import { test } from "@playwright/test";
import type { Browser, Locator, Page } from "@playwright/test";
import { beat, clip, pageAs } from "../helpers";
import { acceptNextConfirm, GUIDE, open, typeSlowly } from "./lib";

const WARM = [
  "/admin",
  "/admin/slas",
  "/admin/users/new?type=TECHNICIAN",
  "/admin/technician-groups",
  "/admin/technician-groups/new",
  "/admin/templates",
  "/admin/templates/new",
  "/admin/slas?kind=INCIDENT",
  "/admin/slas/new?kind=INCIDENT",
  "/admin/backups",
];

/** Picks an option in a select, or ticks the radio button of that name. */
async function choose(page: Page, field: Locator, option: string) {
  if ((await field.evaluate((el) => el.tagName)) === "SELECT") await field.selectOption({ label: option });
  else await page.getByRole("radio", { name: option, exact: true }).check();
}

/** Deletes a record this file created, from its list page, if it is there. */
async function remove(browser: Browser, list: string, name: string, back: RegExp) {
  const { page, context } = await pageAs(browser, "admin");
  try {
    await open(page, list);
    const link = page.locator("main").getByRole("link", { name, exact: true });
    while ((await link.count()) > 0) {
      await link.first().click();
      await page.waitForURL((u) => u.pathname !== new URL(list, "http://x").pathname);
      await page.waitForLoadState("networkidle");
      acceptNextConfirm(page);
      await page.getByRole("button", { name: "Delete", exact: true }).click();
      await page.waitForURL(back);
      await open(page, list);
    }
  } finally {
    await context.close();
  }
}

test("warm up the clip pages", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "admin");
  try {
    for (const url of WARM) await open(page, url);
  } finally {
    await context.close();
  }
});

test("clip: find a page in Setup", async ({ browser }) => {
  await clip(browser, GUIDE, "admin", "setup-search", async (page) => {
    await open(page, "/admin");
    await beat(page, 1200);
    await typeSlowly(page.getByRole("searchbox", { name: "Search in Setup" }), "service level");
    await beat(page, 1500);
    await page.locator("main").getByRole("link", { name: "Service level agreements" }).first().click();
    await page.waitForURL(/\/admin\/slas/);
    await open(page, page.url());
    await beat(page, 2000);
  });
});

test("clip: add a technician", async ({ browser }) => {
  await clip(browser, GUIDE, "admin", "add-technician", async (page) => {
    await open(page, "/admin/users?type=TECHNICIAN&q=sample.svntech.local");
    await beat(page, 1200);
    await page.getByRole("link", { name: "New technician" }).click();
    await page.waitForURL(/\/admin\/users\/new/);
    await open(page, page.url());
    await typeSlowly(page.getByLabel("Full name", { exact: true }), "Kiran Joshi");
    await typeSlowly(page.getByLabel("Email", { exact: true }), "kiran.joshi@sample.svntech.local");
    await typeSlowly(page.getByLabel("Job title", { exact: true }), "Desktop support");
    await page.getByLabel("Site", { exact: true }).selectOption({ label: "Head Office" });
    await beat(page, 500);
    await page.getByLabel("Department", { exact: true }).selectOption({ label: "IT (Head Office)" });
    await beat(page, 500);
    const group = page.getByRole("checkbox", { name: "Hardware" });
    await group.scrollIntoViewIfNeeded();
    await beat(page, 800);
    await group.check();
    await beat(page, 800);
    const invite = page.getByRole("checkbox", { name: /Email an invitation/ });
    await invite.scrollIntoViewIfNeeded();
    await beat(page, 800);
    if (await invite.isChecked()) await invite.uncheck();
    await beat(page, 800);
    await page.getByRole("button", { name: "Save", exact: true }).hover();
    await beat(page, 1500);
  });
});

test("clip: create a technician group", async ({ browser }) => {
  try {
    await clip(browser, GUIDE, "admin", "technician-group", async (page) => {
      await open(page, "/admin/technician-groups");
      await beat(page, 1200);
      await page.getByRole("link", { name: "New group" }).click();
      await page.waitForURL(/\/technician-groups\/new/);
      await open(page, page.url());
      await typeSlowly(page.getByLabel("Name", { exact: true }), "Facilities (sample)");
      await typeSlowly(page.getByLabel("Description", { exact: true }), "Desk moves, furniture and building requests");
      await page.getByLabel("Site", { exact: true }).selectOption({ label: "Head Office" });
      for (const name of ["Anita Desai", "Vikram Rao"]) {
        const box = page.getByRole("group", { name: "Members" }).getByRole("checkbox", { name });
        await box.scrollIntoViewIfNeeded();
        await beat(page, 600);
        await box.check();
      }
      await beat(page, 800);
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await page.waitForURL(/\/admin\/technician-groups$/);
      await open(page, page.url());
      await beat(page, 2000);
    });
  } finally {
    await remove(browser, "/admin/technician-groups", "Facilities (sample)", /\/admin\/technician-groups$/);
  }
});

test("clip: create a request template", async ({ browser }) => {
  try {
    await clip(browser, GUIDE, "admin", "request-template", async (page) => {
      await open(page, "/admin/templates");
      await beat(page, 1200);
      await page.getByRole("link", { name: "New template" }).click();
      await page.waitForURL(/\/admin\/templates\/new/);
      await open(page, page.url());
      await typeSlowly(page.getByLabel("Name", { exact: true }), "Desk move (sample)");
      await choose(page, page.getByLabel("Kind", { exact: true }), "Service request");
      await typeSlowly(page.getByLabel("Description", { exact: true }), "Move a desk, its computer and phone to a new place");
      await typeSlowly(page.getByLabel("Default subject", { exact: true }), "Desk move");
      const portal = page.getByRole("checkbox", { name: "Requesters can use it in the portal" });
      await portal.scrollIntoViewIfNeeded();
      await beat(page, 600);
      // Kept out of the portal while it exists, so other pictures of the catalog never show it.
      await portal.uncheck();
      await page.getByLabel("Service category", { exact: true }).selectOption({ label: "Hardware and equipment" });
      await beat(page, 800);
      const save = page.getByRole("button", { name: "Save", exact: true }).first();
      await save.scrollIntoViewIfNeeded();
      await beat(page, 800);
      await save.click();
      await page.waitForURL(/\/admin\/templates$/);
      await open(page, page.url());
      await beat(page, 2000);
    });
  } finally {
    await remove(browser, "/admin/templates", "Desk move (sample)", /\/admin\/templates$/);
  }
});

test("clip: set up an SLA", async ({ browser }) => {
  try {
    await clip(browser, GUIDE, "admin", "set-up-sla", async (page) => {
      await open(page, "/admin/slas?kind=INCIDENT");
      await beat(page, 1200);
      await page.getByRole("link", { name: "New SLA" }).click();
      await page.waitForURL(/\/admin\/slas\/new/);
      await open(page, page.url());
      await typeSlowly(page.getByLabel("Name", { exact: true }), "Facilities SLA (sample)");
      await typeSlowly(page.getByLabel("Description", { exact: true }), "Building and furniture faults");
      const order = page.getByLabel("Order", { exact: true });
      await order.fill("");
      await typeSlowly(order, "20");
      const respond = page.getByLabel("Respond within (0 = no target) hours");
      await respond.scrollIntoViewIfNeeded();
      await respond.fill("");
      await typeSlowly(respond, "2");
      const resolveDays = page.getByLabel("Resolve within days");
      await resolveDays.fill("");
      await typeSlowly(resolveDays, "2");
      const resolveHours = page.getByLabel("Resolve within hours");
      await resolveHours.fill("");
      await typeSlowly(resolveHours, "0");
      await beat(page, 800);
      // Saved inactive, so it never applies to a real request while it exists.
      const active = page.getByRole("checkbox", { name: "Active", exact: true });
      await active.scrollIntoViewIfNeeded();
      await beat(page, 600);
      await active.uncheck();
      await beat(page, 800);
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await page.waitForURL(/\/admin\/slas\?kind=INCIDENT/);
      await open(page, page.url());
      await beat(page, 2000);
    });
  } finally {
    await remove(browser, "/admin/slas?kind=INCIDENT", "Facilities SLA (sample)", /\/admin\/slas/);
  }
});

test("clip: schedule backups", async ({ browser }) => {
  await clip(browser, GUIDE, "admin", "schedule-backups", async (page) => {
    await open(page, "/admin/backups");
    await beat(page, 1500);
    const schedule = page.locator('section[aria-labelledby="schedule-title"]');
    await schedule.scrollIntoViewIfNeeded();
    await beat(page, 800);
    await schedule.getByRole("checkbox", { name: "Back up on a schedule" }).check();
    await beat(page, 600);
    await schedule.getByRole("radio", { name: "On these days" }).check();
    for (const day of ["Monday", "Wednesday", "Friday"]) {
      await schedule.getByRole("checkbox", { name: day, exact: true }).check();
      await beat(page, 400);
    }
    await schedule.getByLabel("At", { exact: true }).fill("02:15");
    await beat(page, 600);
    const keep = schedule.getByLabel("Keep backups for (days)");
    await keep.fill("");
    await typeSlowly(keep, "30");
    await beat(page, 800);
    await schedule.getByRole("button", { name: "Save", exact: true }).hover();
    await beat(page, 1500);
  });
});
