import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

async function asAdmin(page: Page) {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
}

async function pickRequester(page: Page, text: string) {
  await page.getByRole("combobox", { name: "Requester" }).fill(text);
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
}

test("a request is associated with a release and a contract, and both list it back", async ({ page }) => {
  test.setTimeout(120_000);
  await asAdmin(page);
  await page.goto("/releases/new");
  await page.getByLabel("Title").fill("E2E p33 payroll release");
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E p33 payroll release" })).toBeVisible();
  const releaseNumber = page.url().match(/\/releases\/(\d+)/)![1];

  await page.goto("/contracts/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E p33 payroll support");
  await page.getByLabel("Starts").fill("2026-01-01");
  await page.getByLabel("Ends", { exact: true }).fill("2027-01-01");
  await page.getByRole("button", { name: "Add contract" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E p33 payroll support" })).toBeVisible();
  const contractUrl = page.url();
  const contractRef = (await page.getByText(/^[A-Z]+-\d+$/).first().textContent())!.trim();

  await page.goto("/requests/new");
  await pickRequester(page, "E2E Requester");
  await page.getByLabel("Subject *").fill("E2E p33 payroll outage");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E p33 payroll outage" })).toBeVisible();
  const requestUrl = page.url();

  await openDetails(page.locator('details[data-assoc="releases"]'));
  await page.getByLabel("Release number").fill(releaseNumber);
  await page.getByRole("button", { name: "Add release" }).click();
  const releases = page.getByRole("list", { name: "Associated releases" });
  await expect(releases).toContainText("E2E p33 payroll release");
  await openDetails(page.locator('details[data-assoc="contracts"]'));
  await page.getByLabel("Contract number").fill(contractRef);
  await page.getByRole("button", { name: "Add contract" }).click();
  const contracts = page.getByRole("list", { name: "Contracts invoked" });
  await expect(contracts).toContainText("E2E p33 payroll support");

  // The other records list the request.
  await page.goto(`/releases/${releaseNumber}?tab=requests`);
  await expect(page.getByRole("cell", { name: "E2E p33 payroll outage" })).toBeVisible();
  await page.goto(`${contractUrl}?tab=usage`);
  await expect(page.getByRole("heading", { name: "Contract usage" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "E2E p33 payroll outage" })).toBeVisible();

  // Unlinking removes the release from the request and from the release's list.
  await page.goto(requestUrl);
  await page.getByRole("button", { name: /Unlink release/ }).click();
  await expect(page.getByRole("list", { name: "Associated releases" })).not.toContainText("E2E p33 payroll release");
  await page.goto(`${requestUrl}?tab=history`);
  await expect(page.getByText("Release link removed").first()).toBeVisible();
});

test("Setup has the downtime type, manufacturer and software category lookups, and forms pick from them", async ({ page }) => {
  await asAdmin(page);
  for (const [path, heading] of [
    ["/admin/lookups/downtime-types", "Downtime types"],
    ["/admin/lookups/manufacturers", "Manufacturers"],
    ["/admin/lookups/software-categories", "Software categories"],
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  }
  await page.goto("/admin/lookups/software/new");
  for (const label of ["Manufacturer", "Type", "Category"]) await expect(page.getByLabel(label, { exact: true }), label).toBeVisible();
  await page.goto("/admin/lookups/products/new");
  await expect(page.getByLabel("Manufacturer", { exact: true })).toBeVisible();
  await page.goto("/changes/new");
  await expect(page.getByLabel("Downtime type")).toBeVisible();
});

test("the portal navigation and footer are set in Setup", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/portal-settings");
  await expect(page.getByText("Portal navigation (Home always shows)")).toBeVisible();
  await expect(page.getByLabel("Footer text")).toBeVisible();
  await expect(page.getByLabel("Footer links")).toBeVisible();
  await expect(page.getByLabel("Extra navigation links")).toBeVisible();
});

test("licences and tasks show the additional fields defined for them", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/record-fields/new?module=LICENSE");
  await page.getByLabel("Label").fill("E2E p33 renewal note");
  await page.getByRole("button", { name: /create|save|add/i }).first().click();
  await expect(page).toHaveURL(/\/admin\/record-fields(\?|$)/);
  await page.goto("/admin/record-fields/new?module=TASK");
  await page.getByLabel("Label").fill("E2E p33 effort");
  await page.getByRole("button", { name: /create|save|add/i }).first().click();
  await expect(page).toHaveURL(/\/admin\/record-fields(\?|$)/);

  await page.goto("/assets/software/licenses/new");
  await expect(page.getByLabel("E2E p33 renewal note")).toBeVisible();

  await page.goto("/requests/new");
  await pickRequester(page, "E2E Requester");
  await page.getByLabel("Subject *").fill("E2E p33 task fields");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E p33 task fields" })).toBeVisible();
  await page.goto(`${page.url()}?tab=tasks`);
  await page.getByLabel("Title").fill("E2E p33 order toner");
  await page.getByLabel("E2E p33 effort").fill("2h");
  await page.getByRole("button", { name: "Add task" }).click();
  // The first cell is the task's own (the move buttons' names carry the title too).
  await expect(page.getByRole("cell", { name: /E2E p33 order toner/ }).first()).toContainText("2h");
});

test("the split layout previews a request beside the list", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/requests/new");
  await pickRequester(page, "E2E Requester");
  await page.getByLabel("Subject *").fill("E2E p33 split me");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E p33 split me" })).toBeVisible();
  await page.goto("/requests?view=all&q=E2E%20p33%20split%20me");
  // Phase 436: a plain click opens the panel over the list; the link itself still leads to the split view.
  const split = await page.getByRole("row").filter({ hasText: "E2E p33 split me" }).getByRole("link", { name: /Quick view/ }).getAttribute("href");
  expect(split).toContain("layout=split");
  await page.goto(split!);
  await expect(page.getByTestId("request-preview")).toContainText("E2E p33 split me");
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "Card" }).click();
  await expect(page).toHaveURL(/layout=card/);
  await expect(page.getByRole("list", { name: "Requests" }).getByText("E2E p33 split me")).toBeVisible();
});
