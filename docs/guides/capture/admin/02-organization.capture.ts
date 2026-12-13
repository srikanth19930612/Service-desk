// Admin guide, "Your organization": instance settings, sites, departments, operational hours, holidays, appearance.
import { test } from "@playwright/test";
import { pageAs } from "../helpers";
import { content, open, part } from "./lib";

test("organization", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "admin");
  try {
    await open(page, "/admin/instance");
    await part(page, "instance-settings", content(page));

    await open(page, "/admin/sites");
    await part(page, "sites", content(page));

    await open(page, "/admin/departments");
    await part(page, "departments", content(page));

    await open(page, "/admin/operational-hours");
    await page.locator("main").getByRole("link", { name: "Default operational hours", exact: true }).click();
    await page.waitForURL(/operational-hours\/(?!$)/);
    await open(page, page.url());
    await part(page, "operational-hours-edit", page.locator("main form").filter({ hasText: "Weekly hours" }));

    await open(page, "/admin/appearance");
    await part(page, "appearance", content(page));
  } finally {
    await context.close();
  }
});
