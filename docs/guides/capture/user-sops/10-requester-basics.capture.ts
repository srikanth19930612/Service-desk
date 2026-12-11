// The self-service portal as a requester sees it: sign-in, home, solutions, devices, announcements, notifications.
// Pictures and the clip for req-01, req-02, req-08, req-09 and req-10. Nothing here changes data.
import { test } from "@playwright/test";
import { beat, clip, pageAs, settle } from "../helpers";
import { assertClean, crop, G, snap, noError, warm } from "./sops";

test.use({ actionTimeout: 30_000, navigationTimeout: 180_000 });

test("sign-in page and portal home", async ({ browser }) => {
  // A fresh browser with no session; only the e-mail is filled in.
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/login", { timeout: 180_000 });
  await settle(page);
  await page.getByLabel("Email").fill("meera.iyer@sample.svntech.local");
  await snap(page, "req-01-sign-in");
  await context.close();

  const me = await pageAs(browser, "requester");
  await me.page.goto("/portal");
  await noError(me.page);
  await snap(me.page, "req-01-portal-home");
  await me.context.close();
});

test("find help in solutions", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "requester");
  await warm(page, ["/portal", "/portal/search?q=vpn", "/portal/solutions"]);
  await page.goto("/portal/search?q=vpn");
  await noError(page);
  await snap(page, "req-02-search-results");
  await page.getByRole("link", { name: /VPN will not connect/ }).first().click();
  await page.waitForURL(/\/portal\/solutions\/\d+/);
  const solutionUrl = new URL(page.url()).pathname;
  await noError(page);
  await snap(page, "req-02-solution");
  await page.getByText("Was this helpful?").scrollIntoViewIfNeeded();
  await crop(page, "req-02-was-this-helpful", page.locator("div, section").filter({ hasText: "Was this helpful?" }).filter({ has: page.getByRole("button", { name: "Yes" }) }).last(), 12);
  await page.goto("/portal/solutions");
  await noError(page);
  await snap(page, "req-02-solutions-topics");
  await warm(page, [solutionUrl]);
  await context.close();

  const t0 = Date.now();
  await clip(browser, G, "requester", "req-find-a-solution", async (p) => {
    await p.goto("/portal");
    await beat(p);
    const box = p.getByPlaceholder(/Search announcements, solutions/).first();
    await box.click();
    await box.pressSequentially("vpn", { delay: 120 });
    await beat(p, 500);
    await p.keyboard.press("Enter");
    await p.waitForURL(/\/portal\/search/);
    await beat(p, 1500);
    await p.getByRole("link", { name: /VPN will not connect/ }).first().click();
    await p.waitForURL(/\/portal\/solutions\/\d+/);
    await beat(p, 2000);
    await p.mouse.wheel(0, 500);
    await beat(p, 1500);
    await p.getByText("Was this helpful?").scrollIntoViewIfNeeded();
    await assertClean(p);
    await beat(p, 2000);
  });
  console.log(`[clip] req-find-a-solution ${Math.round((Date.now() - t0) / 1000)} s`);
});

test("my devices, announcements and notifications", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "requester");
  await page.goto("/portal/assets");
  await noError(page);
  await snap(page, "req-08-my-devices");

  await page.goto("/portal/announcements");
  await noError(page);
  await snap(page, "req-09-announcements");
  await page.getByRole("link", { name: /Planned maintenance: file server move/ }).first().click();
  await page.waitForURL(/\/portal\/announcements\/.+/);
  await noError(page);
  await snap(page, "req-09-announcement");

  await page.goto("/portal/notifications");
  await noError(page);
  await snap(page, "req-10-notifications");
  await context.close();
});
