import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("an indefinite contract with a child, and a project with its details and a linked request", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/contracts/new");
  await page.getByLabel("Name").fill("E2E Master agreement");
  await page.getByLabel("Starts", { exact: true }).fill("2026-01-01");
  await page.getByLabel("No end date (indefinite term)").check();
  await page.getByLabel("Support details").fill("E2E phone support around the clock");
  await page.getByRole("button", { name: "Add contract" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Master agreement" })).toBeVisible();
  await expect(page.getByText(/no end date \(indefinite\)/)).toBeVisible();

  await page.goto("/contracts/new");
  await page.getByLabel("Name").fill("E2E Child support");
  await page.getByLabel("Starts", { exact: true }).fill("2026-01-01");
  await page.getByLabel("Ends", { exact: true }).fill("2027-01-01");
  await page.getByLabel("Parent contract").selectOption({ label: "E2E Master agreement" });
  await page.getByRole("button", { name: "Add contract" }).click();
  await expect(page.getByText("Part of")).toBeVisible();
  await page.getByRole("link", { name: /E2E Master agreement/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Master agreement" })).toBeVisible();
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Contract Relationship" }).click();
  await expect(page.getByRole("heading", { name: "Child contracts" })).toBeVisible();
  // The row in Child contracts (the parent picker above it lists the same contract as an option).
  await expect(page.getByRole("row").filter({ hasText: "E2E Child support" }).first()).toBeVisible();

  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E Project linked request");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Project linked request" })).toBeVisible();
  const number = page.url().split("/").pop()!;

  await page.goto("/projects/new");
  await page.getByLabel("Title").fill("E2E Coded project");
  await page.getByLabel("Project code").fill("E2E-77");
  await page.getByLabel("Estimated cost").fill("1200");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Coded project" })).toBeVisible();
  await expect(page.getByText("E2E-77")).toBeVisible();
  await page.getByRole("link", { name: "Associations" }).click();
  await page.getByLabel("Request number").fill(number);
  await page.getByRole("button", { name: "Link request" }).click();
  await expect(page.getByRole("cell", { name: /E2E Project linked request/ })).toBeVisible();
  await page.goto(`/requests/${number}?tab=details`);
  await expect(page.getByRole("link", { name: /E2E Coded project/ })).toBeVisible();
});
