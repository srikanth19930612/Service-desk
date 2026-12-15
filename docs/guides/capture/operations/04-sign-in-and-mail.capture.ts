// Operations guide: the server side of sign-in and mail. Read-only: nothing is saved, nothing is
// tested or sent, and Microsoft sign-in and two-factor enforcement stay as they are.
import { test } from "@playwright/test";
import { pageAs, settle } from "../helpers";
import { assertClean, shotAround } from "./ops";

test("sign-in and mail settings pages", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "admin");

  await page.goto("/admin/sign-in");
  await settle(page);
  await assertClean(page, "sign in with Microsoft");
  await shotAround(page, "signin-microsoft-status", [
    page.getByRole("heading", { name: "Sign in with Microsoft", level: 1 }),
    page.getByText("Offer “Sign in with Microsoft” on the sign-in page"),
  ]);
  await shotAround(page, "signin-entra-sync", [
    page.getByRole("heading", { name: "Sync users from Entra" }),
    page.getByRole("button", { name: "Sync now" }),
  ]);

  await page.goto("/admin/two-factor");
  await settle(page);
  await assertClean(page, "two-factor sign-in");
  await shotAround(page, "two-factor-policy", [
    page.getByRole("heading", { name: "Two-factor sign-in", level: 1 }),
    page.getByRole("button", { name: "Save" }),
  ]);

  // Only the heading and its explanation: the fields below hold this machine's mail server.
  await page.goto("/admin/mail-server");
  await settle(page);
  const h1 = page.getByRole("heading", { level: 1 });
  await shotAround(page, "mail-server-header", [h1, page.locator("h1 + p")]);
  await context.close();
});
