// Phase 139: a problem's Associations tab lists its incidents, changes and releases. A change and
// a release are started from it (the problem is linked to them), a change is attached by number
// and detached, and the release that caused the problem is set there.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("changes and releases are started, attached and detached from a problem", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/problems/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P139 Payroll export fails");
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P139 Payroll export fails" })).toBeVisible();
  const problemUrl = page.url().split("?")[0];

  await page.getByRole("navigation", { name: "Sections", exact: true }).getByRole("link", { name: "Associations", exact: true }).click();
  await expect(page.getByRole("region", { name: "Associated incidents" })).toBeVisible();

  // New change: a blank form that keeps the problem when the template changes.
  await page.getByRole("region", { name: "Associated changes" }).getByRole("link", { name: "New change" }).click();
  await expect(page).toHaveURL(/\/changes\/new\?fromProblem=\d+/);
  await expect(page.getByText(/Starting from problem .*it will be linked to this change/)).toBeVisible();
  const picker = page.getByLabel("Select template");
  const firstTemplate = await picker.locator("option").nth(1).getAttribute("value");
  await picker.selectOption(firstTemplate!);
  await expect(page).toHaveURL(/template=/);
  await expect(page.getByText(/Starting from problem .*it will be linked to this change/)).toBeVisible();
  await picker.selectOption("");
  await expect(page).not.toHaveURL(/template=[^&]/);
  await page.getByLabel("Title", { exact: true }).fill("E2E P139 Rebuild the export job");
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P139 Rebuild the export job" })).toBeVisible();
  const changeNumber = page.url().split("?")[0].split("/").pop()!;

  await page.goto(`${problemUrl}?tab=associations`);
  const changes = page.getByRole("region", { name: "Associated changes" });
  await expect(changes.getByRole("row").filter({ hasText: "E2E P139 Rebuild the export job" })).toBeVisible();

  // Detach it, then attach it again by number.
  await changes.getByRole("row").filter({ hasText: "E2E P139 Rebuild the export job" }).getByRole("button", { name: "Detach" }).click();
  await expect(changes.getByText("No change attached.")).toBeVisible();
  await changes.getByLabel("Change number").fill(changeNumber);
  await changes.getByRole("button", { name: "Attach change" }).click();
  await expect(changes.getByRole("row").filter({ hasText: "E2E P139 Rebuild the export job" })).toBeVisible();

  // New release: the problem started it.
  await page.getByRole("region", { name: "Releases caused by problem" }).getByRole("link", { name: "New release" }).click();
  await expect(page).toHaveURL(/\/releases\/new\?fromProblem=\d+/);
  await expect(page.getByText(/Starting from problem .*it will be linked as a problem that started this release/)).toBeVisible();
  await page.getByLabel("Title", { exact: true }).fill("E2E P139 Payroll fix release");
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P139 Payroll fix release" })).toBeVisible();
  const releaseNumber = page.url().split("?")[0].split("/").pop()!;

  await page.goto(`${problemUrl}?tab=associations`);
  await expect(page.getByRole("region", { name: "Releases caused by problem" }).getByRole("row").filter({ hasText: "E2E P139 Payroll fix release" })).toBeVisible();

  // The release that caused the problem is set by number.
  const cause = page.getByRole("region", { name: "Release that initiated problem" });
  await expect(cause.getByText("No release attached.")).toBeVisible();
  await cause.getByLabel("Release number").fill(releaseNumber);
  await cause.getByRole("button", { name: "Set release" }).click();
  await expect(cause.getByRole("row").filter({ hasText: "E2E P139 Payroll fix release" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Releases caused by problem" }).getByText("No release attached.")).toBeVisible();

  // The side panel counts lead to the tab.
  await page.goto(problemUrl);
  await expect(page.getByRole("link", { name: /Associated changes/ })).toContainText("1");
  await expect(page.getByRole("link", { name: /Release that initiated problem/ })).toHaveAttribute("href", /tab=associations/);
});
