import type { Page } from "@playwright/test";

/** Submits the login form. Waits until signed in unless `expectFailure` is set. */
export async function signIn(page: Page, email: string, password: string, expectFailure = false) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  if (!expectFailure) await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}
