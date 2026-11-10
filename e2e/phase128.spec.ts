// Phase 128: a request is attached to a release from the release's Requests section, as one the
// release caused; the release's panel counts it that way and the request's panel says so.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a release attaches a request it caused, by number", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E P128 Login broken after release");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P128 Login broken after release" })).toBeVisible();
  const requestUrl = page.url().split("?")[0];
  const number = requestUrl.match(/requests\/(\d+)/)![1];

  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P128 Auth release");
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P128 Auth release" })).toBeVisible();
  const releaseUrl = page.url().split("?")[0];

  await page.goto(`${releaseUrl}?tab=requests`);
  await page.getByLabel("Request number").fill(number);
  await page.getByLabel("Relation").selectOption("CAUSED");
  await page.getByRole("button", { name: "Link request" }).click();
  await expect(page.getByText("Request linked.")).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: "E2E P128 Login broken after release" });
  await expect(row).toContainText("Caused by this release");
  await expect(page.getByRole("link", { name: /Requests caused by the release/ })).toContainText("1");
  await expect(page.getByRole("link", { name: /Requests that started the release/ })).toContainText("0");

  await page.goto(requestUrl);
  await expect(page.getByRole("list", { name: "Associated releases" })).toContainText("caused this request");
});
