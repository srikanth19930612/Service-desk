// Phase 96: the console's navigation menu (sidebar, sidebar lite, top bar) and background
// (charcoal, white): the organisation's default in Setup, a person's own on My account. Both
// are put back afterwards.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function mine(page: Page, nav: string, bg: string) {
  await page.goto("/account");
  await page.getByLabel("Navigation menu").selectOption(nav);
  await page.getByLabel("Navigation background").selectOption(bg);
  await page.getByRole("button", { name: "Save appearance" }).click();
  await expect(page.getByText("Appearance saved.")).toBeVisible();
}

async function org(page: Page, nav: string) {
  await page.goto("/admin/appearance");
  await page.getByLabel("Navigation menu").selectOption(nav);
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
}

test("the navigation menu takes the chosen shape and background", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const menu = page.getByRole("navigation", { name: "Modules" });
  await page.goto("/admin/appearance");
  const orgBefore = await page.getByLabel("Navigation menu").inputValue();
  await page.goto("/account");
  const navBefore = await page.getByLabel("Navigation menu").inputValue();
  const bgBefore = await page.getByLabel("Navigation background").inputValue();

  try {
    // A bar along the top, in white.
    await mine(page, "topbar", "white");
    await page.goto("/requests");
    await expect(menu).toHaveAttribute("data-nav", "topbar");
    await expect(menu).toHaveAttribute("data-nav-bg", "white");
    const bar = (await menu.boundingBox())!;
    expect(bar.width).toBeGreaterThan(bar.height * 5);
    await expect(menu.getByRole("link", { name: "Requests" })).toHaveAttribute("aria-current", "page");

    // Icons only, still named for screen readers and with a tooltip.
    await mine(page, "lite", "charcoal");
    await page.goto("/requests");
    await expect(menu).toHaveAttribute("data-nav", "lite");
    expect((await menu.boundingBox())!.width).toBeLessThan(60);
    await expect(menu.getByRole("link", { name: "Requests" })).toHaveAttribute("title", "Requests");

    // Following the organisation: its default changes everyone who has not chosen.
    await mine(page, "", "");
    await org(page, "topbar");
    await page.goto("/");
    await expect(menu).toHaveAttribute("data-nav", "topbar");
  } finally {
    await org(page, orgBefore);
    await mine(page, navBefore, bgBefore);
  }
  await page.goto("/");
  await expect(menu).toHaveAttribute("data-nav", orgBefore);
});
