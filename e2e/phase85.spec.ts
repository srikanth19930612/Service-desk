// Phase 85: instance settings — the name and logo in the top bar and on the sign-in page, and
// the day weeks start on.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// A 1x1 transparent PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

async function save(page: Page, fill: (p: Page) => Promise<void>) {
  await page.goto("/admin/instance");
  await fill(page);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Instance settings saved.")).toBeVisible();
}

test("the instance name, logo and first day of the week show across the desk", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  try {
    await save(page, async (p) => {
      await p.getByLabel("Name", { exact: true }).fill("E2E P85 Desk");
      await p.getByLabel("Logo", { exact: true }).setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: PNG });
      await p.getByLabel("Start day of the week").selectOption("SUNDAY");
    });
    await page.goto("/");
    // The desk's name and logo head the module menu (the sidebar); the top bar repeats the name only on phones.
    const home = page.getByRole("link", { name: "E2E P85 Desk" }).filter({ has: page.locator("img") });
    await expect(home).toBeVisible();
    await expect(home.locator("img")).toBeVisible();
    await expect(page).toHaveTitle(/E2E P85 Desk/);

    // Weeks start on Sunday: this week's first day is a Sunday.
    await page.goto("/scheduler");
    await expect(page.getByText(/^The week of /)).toBeVisible();
    const thisWeek = await page.getByRole("link", { name: "This week" }).getAttribute("href");
    const first = new URL(thisWeek!, "http://x").searchParams.get("week")!;
    expect(new Date(`${first}T12:00:00Z`).getUTCDay()).toBe(0);

    // The sign-in page shows them before anyone signs in.
    const ctx = await browser.newContext();
    const anon = await ctx.newPage();
    await anon.goto("/login");
    await expect(anon.getByRole("heading", { name: "E2E P85 Desk" })).toBeVisible();
    await expect(anon.locator("main img")).toBeVisible();
    const logo = await anon.request.get("/instance-logo");
    expect(logo.headers()["content-type"]).toBe("image/png");
    await ctx.close();

    // A script dressed as an image is refused.
    await page.goto("/admin/instance");
    await page.getByLabel("Logo", { exact: true }).setInputFiles({ name: "evil.png", mimeType: "image/png", buffer: Buffer.from("<svg><script>alert(1)</script></svg>") });
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Use a PNG, JPEG, GIF or WebP image.").first()).toBeVisible();
  } finally {
    await save(page, async (p) => {
      await p.getByLabel("Name", { exact: true }).fill("SVNT Service Desk");
      await p.getByLabel("Start day of the week").selectOption("MONDAY");
      const remove = p.getByLabel("Remove the logo");
      if (await remove.count()) await remove.check();
    });
  }
});
