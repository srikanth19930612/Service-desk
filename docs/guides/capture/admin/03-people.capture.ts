// Admin guide, "People": technicians, requesters, roles, technician groups, user groups.
// The new-technician form is filled in for the picture but never saved: people cannot be deleted.
import { test } from "@playwright/test";
import { pageAs, shot } from "../helpers";
import { content, GUIDE, open, part } from "./lib";

test("people", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "admin");
  try {
    await open(page, "/admin/users?type=TECHNICIAN&q=sample.svntech.local");
    await part(page, "technicians-list", content(page), { width: 1640 });

    await open(page, "/admin/users?type=REQUESTER&q=sample.svntech.local");
    await part(page, "requesters-list", content(page), { width: 1640 });

    await open(page, "/admin/users/new?type=TECHNICIAN");
    await page.getByLabel("Full name", { exact: true }).fill("Kiran Joshi");
    await page.getByLabel("Email", { exact: true }).fill("kiran.joshi@sample.svntech.local");
    await page.getByLabel("Job title", { exact: true }).fill("Desktop support");
    await page.getByLabel("Site", { exact: true }).selectOption({ label: "Head Office" });
    await page.getByLabel("Department", { exact: true }).selectOption({ label: "IT (Head Office)" });
    await page.getByRole("checkbox", { name: "Hardware" }).check();
    const invite = page.getByRole("checkbox", { name: /Email an invitation/ });
    if (await invite.isChecked()) await invite.uncheck();
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot(page, GUIDE, "technician-new-top");
    await part(page, "technician-new-roles", page.locator("fieldset").filter({ hasText: "Technician groups" }).first().locator("xpath=.."));

    await open(page, "/admin/roles");
    await part(page, "roles-list", content(page));
    await page.locator("main").getByRole("link", { name: "Technician", exact: true }).click();
    await page.waitForURL(/\/admin\/roles\/.+/);
    await open(page, page.url());
    await part(page, "role-technician", page.locator("main table").first(), { width: 1760 });

    await open(page, "/admin/technician-groups");
    await part(page, "technician-groups", content(page));
    await page.locator("main").getByRole("link", { name: "Service Desk", exact: true }).first().click();
    await page.waitForURL(/\/admin\/technician-groups\/.+/);
    await open(page, page.url());
    await part(page, "technician-group-edit", page.locator("main form").filter({ hasText: "Members" }).first());
  } finally {
    await context.close();
  }
});
