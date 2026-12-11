// Admin guide, "Getting around Setup": the Setup home, its search and the frame of every Setup page.
import { test } from "@playwright/test";
import { pageAs, shot } from "../helpers";
import { GUIDE, open } from "./lib";

test("getting around Setup", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "admin");
  try {
    await open(page, "/admin");
    await shot(page, GUIDE, "setup-home");

    await page.getByRole("searchbox", { name: "Search in Setup" }).fill("mail");
    await shot(page, GUIDE, "setup-home-search", page.locator("main h1.sr-only").locator("xpath=following-sibling::div[1]"));

    await open(page, "/admin/categories");
    await shot(page, GUIDE, "setup-frame");

    await page.getByRole("searchbox", { name: "Search in Setup" }).or(page.getByRole("textbox", { name: "Search in Setup" })).first().fill("notification");
    await page.waitForTimeout(500);
    await shot(page, GUIDE, "setup-bar-search");
  } finally {
    await context.close();
  }
});
