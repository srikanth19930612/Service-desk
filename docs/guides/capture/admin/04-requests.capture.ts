// Admin guide, "Requests": categories, statuses, priorities, templates, catalog, request settings,
// SLAs, operational hours links, auto-assignment, closure rules. Nothing is saved here.
import { test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { pageAs, shot } from "../helpers";
import { content, GUIDE, open, part } from "./lib";

async function openLink(page: Page, list: string, name: string, pattern: RegExp) {
  await open(page, list);
  await page.locator("main").getByRole("link", { name, exact: true }).first().click();
  await page.waitForURL(pattern);
  await open(page, page.url());
}

test("requests setup", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "admin");
  try {
    await open(page, "/admin/categories");
    await part(page, "categories", content(page));
    await openLink(page, "/admin/categories", "Hardware", /\/admin\/categories\/.+/);
    await part(page, "category-edit", content(page));

    await open(page, "/admin/lookups/statuses");
    await part(page, "statuses", content(page));

    await open(page, "/admin/priority-matrix");
    await part(page, "priority-matrix", content(page));

    await open(page, "/admin/templates");
    await part(page, "templates-list", content(page));
    await openLink(page, "/admin/templates", "New laptop", /\/admin\/templates\/.+/);
    await shot(page, GUIDE, "template-edit-top");
    const approvals = page.getByText("Approvals (started automatically", { exact: false }).first().locator("xpath=ancestor::*[contains(@class,'rounded')][1]");
    await part(page, "template-approvals", approvals);

    await open(page, "/admin/lookups/service-categories");
    await part(page, "service-categories", content(page));

    await open(page, "/admin/request-settings");
    await part(page, "request-settings-closing", page.locator("h2", { hasText: "Closing requests" }).first().locator("xpath=ancestor::*[contains(@class,'rounded')][1]"));
    await part(page, "request-settings-approvals", page.locator("h2", { hasText: /^Approvals$/ }).first().locator("xpath=ancestor::*[contains(@class,'rounded')][1]"));

    await open(page, "/admin/slas");
    await part(page, "slas-list", content(page));
    await openLink(page, "/admin/slas", "Critical incident SLA", /\/admin\/slas\/.+/);
    await part(page, "sla-conditions", page.getByText("Applies to requests matching").first().locator("xpath=following-sibling::*[1]"));
    await part(page, "sla-targets", page.getByText("Respond within (0 = no target)").first().locator("xpath=ancestor::*[.//*[contains(text(),'Including weekends')]][1]"));
    await part(page, "sla-escalation", page.locator("details", { hasText: "Resolution escalation level 1" }).first());

    await open(page, "/admin/auto-assign");
    await part(page, "auto-assign", content(page));
  } finally {
    await context.close();
  }
});
