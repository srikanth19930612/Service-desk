// Phase 129: "Create service request" on an incident opens the service request form with the
// chosen template and the incident's requester; the request created there is linked under the
// incident.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openMenuItem, signIn } from "./helpers";

test("a service request is created from an incident and linked under it", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E P129 Laptop too slow");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P129 Laptop too slow" })).toBeVisible();
  const incidentUrl = page.url().split("?")[0];

  await openMenuItem(page, "create-service-request");
  await page.getByLabel("Service template").selectOption({ label: "Install software" });
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page).toHaveURL(/\/requests\/new\?template=.*&from=/);
  await expect(page.getByText(/Created from .*E2E P129 Laptop too slow/)).toBeVisible();
  await expect(page.getByText("E2E Requester").first()).toBeVisible();
  await page.getByLabel("Subject *").fill("E2E P129 Install a faster editor");
  await page.getByLabel("Software name and version *").fill("Editor 4");
  await page.getByLabel("Do you already have a licence? *").selectOption("yes");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P129 Install a faster editor" })).toBeVisible();

  await page.goto(incidentUrl);
  await expect(page.getByRole("list", { name: "Linked requests" })).toContainText("E2E P129 Install a faster editor");
});
