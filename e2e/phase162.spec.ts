// Phase 162: Setup > Sign in with Microsoft. The dev server cannot reach a stand-in for
// Microsoft, so the token checks are in phase162.int.test.ts; this covers the Setup page, the
// secret never shown again, the button only while the feature is on, and a callback that did
// not start here landing back on the sign-in page with the desk's own words. The settings are put
// back off at the end.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const TENANT = "0e0e0e0e-1111-2222-3333-444444444444";
const CLIENT = "c2c2c2c2-aaaa-bbbb-cccc-dddddddddddd";

// The page has two forms since Phase 163 (sign-in, and the user sync): this one's Save.
const signInForm = (page: Page) => page.locator("form").filter({ has: page.getByLabel("Directory (tenant) ID") });

async function save(page: Page) {
  await signInForm(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Sign-in settings saved.")).toBeVisible();
}

test("an admin turns on sign-in with Microsoft, and the sign-in page offers it", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/sign-in");
  await expect(page.getByRole("heading", { name: "Sign in with Microsoft" })).toBeVisible();
  await expect(page.getByText(/\/auth\/entra\/callback/)).toBeVisible();
  const before = {
    enabled: await page.getByLabel(/Offer .Sign in with Microsoft./).isChecked(),
    tenant: await page.getByLabel("Directory (tenant) ID").inputValue(),
    client: await page.getByLabel("Application (client) ID").inputValue(),
  };
  try {
    // Half set up, or a domain instead of the tenant's GUID: refused.
    await page.getByLabel(/Offer .Sign in with Microsoft./).check();
    await page.getByLabel("Directory (tenant) ID").fill("contoso.onmicrosoft.com");
    await page.getByLabel("Application (client) ID").fill(CLIENT);
    await signInForm(page).getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(/Enter the directory \(tenant\) ID as Entra shows it/)).toBeVisible();

    await page.getByLabel("Directory (tenant) ID").fill(TENANT);
    await page.getByLabel("Application (client) ID").fill(CLIENT);
    await page.getByLabel("Client secret").fill("e2e-not-a-real-secret");
    await save(page);
    await page.reload();
    await expect(page.getByLabel("Client secret")).toHaveValue("");
    await expect(page.getByText("Client secret kept")).toBeVisible();
    await expect(page.locator("body")).not.toContainText("e2e-not-a-real-secret");

    // The sign-in page now offers Microsoft, as a plain link to the start of the sign-in.
    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto("/login?next=/requests");
    const button = visitor.getByRole("link", { name: "Sign in with Microsoft" });
    await expect(button).toHaveAttribute("href", "/auth/entra/start?next=%2Frequests");
    // Microsoft's answer to a sign-in that did not start in this browser is refused.
    await visitor.goto("/auth/entra/callback?state=forged&code=x");
    await expect(visitor).toHaveURL(/\/login\?sso=state/);
    // In main: Next.js adds its own (hidden) route announcer as an alert after a redirect.
    await expect(visitor.locator("main").getByRole("alert")).toHaveText("That sign-in link has expired or was not started here. Try again.");
    // Only the desk's own messages: an unknown code in the address shows nothing.
    await visitor.goto("/login?sso=%3Cb%3Ehello%3C%2Fb%3E");
    await expect(visitor.locator("main").getByRole("alert")).toHaveCount(0);
    await visitor.context().close();
  } finally {
    await page.goto("/admin/sign-in");
    await page.getByLabel(/Offer .Sign in with Microsoft./).setChecked(before.enabled);
    await page.getByLabel("Directory (tenant) ID").fill(before.tenant);
    await page.getByLabel("Application (client) ID").fill(before.client);
    await save(page);
  }
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/login");
  await expect(visitor.getByRole("link", { name: "Sign in with Microsoft" })).toHaveCount(before.enabled ? 1 : 0);
});
