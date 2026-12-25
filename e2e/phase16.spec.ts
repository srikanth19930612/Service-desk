import { expect, test, type Page } from "@playwright/test";
import { E2E_EDITOR_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

/** Relative luminance of a computed CSS colour (rgb or oklch is resolved by the browser). */
async function luminance(page: Page, selector: string, prop: "backgroundColor" | "color") {
  return page.evaluate(
    ([sel, p]) => {
      const el = document.querySelector(sel) as HTMLElement;
      const canvas = document.createElement("canvas").getContext("2d")!;
      canvas.fillStyle = getComputedStyle(el)[p as "color"];
      canvas.fillRect(0, 0, 1, 1);
      const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data;
      const lin = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    },
    [selector, prop],
  );
}

const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

test("a person switches to dark mode with another accent, and back", async ({ page }) => {
  await signIn(page, E2E_EDITOR_EMAIL, process.env.E2E_EDITOR_PASSWORD!);
  await page.goto("/account");
  await page.getByLabel("Theme").selectOption("dark");
  await page.getByLabel("Accent colour").selectOption("teal");
  await page.getByRole("button", { name: "Save appearance" }).click();
  await expect(page.getByText("Appearance saved.")).toBeVisible();

  for (const path of ["/", "/dashboard", "/requests", "/assets", "/reports"]) {
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const bg = await luminance(page, "body", "backgroundColor");
    const fg = await luminance(page, "body", "color");
    expect(bg, `${path} background is dark`).toBeLessThan(0.05);
    // Body text against the page: at least WCAG AA for normal text.
    expect(contrast(bg, fg), `${path} text contrast`).toBeGreaterThan(4.5);
    await page.screenshot({ path: `test-results/dark${path === "/" ? "-home" : path.replace(/\//g, "-")}.png`, fullPage: false });
  }
  await expect(page.locator("html")).toHaveAttribute("data-accent", "teal");

  await page.goto("/account");
  await page.getByLabel("Theme").selectOption("system");
  await page.getByLabel("Accent colour").selectOption("indigo");
  await page.getByRole("button", { name: "Save appearance" }).click();
  await expect(page.getByText("Appearance saved.")).toBeVisible();
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "system");
});
