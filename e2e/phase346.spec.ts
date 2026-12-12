// Phase 346: the portal as an installable app. The manifest and icons load without signing in;
// the service worker is running on the portal; with no connection a page load shows the offline
// page, and Try again brings the portal back; the Install the app page gives the steps for the
// device; on a phone-sized screen the main portal pages fit without scrolling sideways.
import { expect, test } from "@playwright/test";
import { E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("the manifest and the icons load without signing in", async ({ request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.status()).toBe(200);
  const m = await res.json();
  expect(m).toMatchObject({ start_url: "/", display: "standalone" });
  expect(m.name).toBeTruthy();
  const icon = await request.get(m.icons[0].src);
  expect(icon.headers()["content-type"]).toBe("image/png");
  expect((await request.get("/sw.js")).headers()["content-type"]).toContain("javascript");
});

test("the portal runs a service worker, shows an offline page, and gives install steps", async ({ page, context }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await page.goto("/portal");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(new URL(scope).pathname).toBe("/");
  // The worker controls the page once it has claimed it.
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 20_000 }).toBe(true);

  // No connection: the page load gets the offline page; Try again brings the portal back.
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "You are offline" })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "You are offline" })).toHaveCount(0);
  await expect(page.getByRole("search", { name: "Portal search" })).toBeVisible();

  // The account menu leads to the install page; a desktop browser gets the desktop steps.
  await page.getByLabel("Account menu").click();
  await page.getByRole("link", { name: "Install the app" }).click();
  await expect(page).toHaveURL(/\/portal\/install$/);
  await expect(page.getByRole("heading", { name: "Install the app", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "How to install" })).toHaveAttribute("data-install", "desktop");
});

test("an iPhone gets the Safari steps, and the main portal pages fit a phone screen", async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({
    viewport: { width: 375, height: 812 },
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    hasTouch: true,
  });
  const page = await context.newPage();
  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await page.goto("/portal/install");
  const steps = page.getByRole("region", { name: "How to install" });
  await expect(steps).toHaveAttribute("data-install", "ios");
  await expect(steps).toContainText("Add to Home Screen");

  for (const path of ["/portal", "/portal/requests", "/portal/catalog", "/portal/install"]) {
    await page.goto(path);
    await page.waitForLoadState("load");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${path} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(0);
  }
  await context.close();
});
