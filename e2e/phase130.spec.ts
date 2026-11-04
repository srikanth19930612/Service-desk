// Phase 130: "New release started by this request" on a request's Releases row opens the new
// release form with the request's subject; the release created there is linked to the request
// as one it started.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a release is raised from a request and linked to it", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E P130 Roll out the new VPN client");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P130 Roll out the new VPN client" })).toBeVisible();
  const requestUrl = page.url().split("?")[0];

  await page.getByRole("link", { name: "New release started by this request" }).click();
  await expect(page).toHaveURL(/\/releases\/new\?fromRequest=\d+/);
  await expect(page.getByText(/Starting from request .*it will be linked/)).toBeVisible();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("E2E P130 Roll out the new VPN client");
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P130 Roll out the new VPN client" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Requests that started the release/ })).toContainText("1");

  await page.goto(requestUrl);
  await expect(page.getByRole("list", { name: "Associated releases" })).toContainText("started by this request");
});
