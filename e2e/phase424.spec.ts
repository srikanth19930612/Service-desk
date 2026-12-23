import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 424: reports by customer and by service contract, the calendar-month periods, and the
// monthly service report for one customer, laid out for paper.

const run = Date.now().toString(36).slice(-8);
const task = (what: string) => JSON.parse(/P423 (\{.*\})/.exec(execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p423", what, run], { encoding: "utf8", shell: true }))![1]);

test("requests and contracts are reported by customer, and a customer gets a monthly service report", async ({ page }) => {
  test.setTimeout(240_000);
  const made = task("make") as { customer: string; plant: string; requester: string };
  const name = `E2E P423 ${run} CMC`;
  const subject = `E2E P423 ${run} Printer offline`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // A contract with the customer, and a request under it.
  await page.goto("/service-contracts/new");
  await page.getByLabel("Customer").selectOption({ label: made.customer });
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Visits a year").fill("2");
  await page.getByRole("button", { name: "Add contract" }).click();
  await expect(page).toHaveURL(/\/service-contracts\/c[a-z0-9]+$/);
  const contractUrl = page.url();
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill(made.requester);
  await page.getByRole("option").filter({ hasText: made.requester }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page).toHaveURL(/\/requests\/\d+/);

  // The report library has the folder, and its reports name the customer and the contract.
  await page.goto("/reports");
  await expect(page.getByRole("heading", { level: 3, name: "Customers and service contracts", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Requests by customer", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Requests by customer" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText(made.customer);
  await page.goto("/reports/lib/requests-by-service-contract");
  await expect(page.getByRole("main")).toContainText(name);
  await page.goto("/reports/lib/service-contracts-all");
  await expect(page.getByRole("main")).toContainText(name);
  await expect(page.getByRole("main")).toContainText("0 of 2 done");
  await page.goto("/reports/lib/service-contract-value-by-customer");
  await expect(page.getByRole("heading", { level: 1, name: "Contract value by customer" })).toBeVisible();
  // Last month is a calendar month, named in the report's heading line; this request is not in it.
  await page.goto("/reports/lib/requests-by-customer-last-month");
  const lastMonth = new Date();
  lastMonth.setDate(0);
  await expect(page.getByRole("main")).toContainText(`Created: ${lastMonth.toLocaleString("en-US", { month: "long" })}`);
  await expect(page.getByRole("main")).not.toContainText(made.customer);
  // The builder offers the two new data sets and, once one is chosen, the months.
  await page.goto("/reports/new");
  for (const data of ["Service contracts", "Service contract visits"]) await expect(page.locator("#b-dataset option", { hasText: new RegExp(`^${data}$`) })).toHaveCount(1);
  await page.goto("/reports/new?dataset=serviceContracts");
  await expect(page.locator("#b-dataset")).toHaveValue("serviceContracts");
  for (const month of ["This month", "Last month"]) await expect(page.locator("#b-period option", { hasText: month })).toHaveCount(1);

  // The contract links to the customer's monthly report: last month first, empty for a new customer.
  await page.goto(contractUrl);
  const href = await page.locator("[data-monthly-report]").getAttribute("href");
  expect(href).toMatch(/^\/print\/customers\/c[a-z0-9]+\/service-report$/);
  await page.goto(href!);
  const report = page.locator("[data-service-report]");
  await expect(report.getByRole("heading", { level: 1 })).toHaveText(`Service report: ${made.customer}`);
  await expect(report).toContainText(`No requests for this customer in ${lastMonth.toLocaleString("en-US", { month: "long" })}`);
  // The month after it is this one: one request raised, still open, under the contract in force.
  await report.getByRole("link", { name: "Later month" }).click();
  await expect(page).toHaveURL(/month=\d{4}-\d{2}$/);
  const figures = report.locator("[data-report-figures]");
  await expect(figures.locator("div", { hasText: "Requests raised" }).first()).toContainText("1");
  await expect(report.getByRole("heading", { name: "Open at the end of the month (1)" })).toBeVisible();
  await expect(report).toContainText(subject);
  await expect(report.getByRole("heading", { name: "Contracts in force" })).toBeVisible();
  await expect(report).toContainText(name);
  await expect(report.getByRole("button", { name: "Print" })).toBeVisible();

  // The customer's page has the same report.
  await page.goto("/admin/customers");
  await page.getByRole("link", { name: made.customer }).click();
  await expect(page.locator("[data-customer-contracts]").getByRole("link", { name: "Monthly service report" })).toHaveAttribute("href", href!);
});