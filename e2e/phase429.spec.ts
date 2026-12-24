import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { fillContract, signIn } from "./helpers";

// Phase 429: a service contract is filled in six steps: contract details, scope and assets,
// service levels, visits and staffing, billing and renewal, and a review. The form works out the
// term in days, the visit cycles, the tax and the total, the reminder day and the notice deadline
// as they are typed; a priority target is kept as an SLA of the contract.

const run = Date.now().toString(36).slice(-8);
// The customer, its two sites and its requester are those of the Phase 423 test's world.
const task = (what: string) => JSON.parse(/P423 (\{.*\})/.exec(execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p423", what, run], { encoding: "utf8", shell: true }))![1]);

test("a service contract is filled in six steps, reviewed, saved and changed", async ({ page }) => {
  test.setTimeout(240_000);
  const made = task("make") as { customer: string; plant: string; office: string };
  const name = `E2E P423 ${run} six steps`;
  const number = `DEMO-AMC-${run}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/service-contracts/new");
  await page.getByLabel("Customer").selectOption({ label: made.customer });
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: `New service contract with ${made.customer}` })).toBeVisible();

  // Six steps, the first shown; the save is on the last.
  await expect(page.locator("[data-step-tab]")).toHaveText(["1Contract details", "2Scope and assets", "3Service levels", "4Visits and staffing", "5Billing and renewal", "6Review"]);
  await expect(page.getByRole("button", { name: "Add contract" })).toHaveCount(0);
  const summary = page.locator("[data-contract-summary]");
  let priority = "";

  await fillContract(page, {
    name,
    onlySites: [made.plant],
    at: {
      1: async () => {
        await page.locator("label", { has: page.locator('input[name="kind"][value="CMC"]') }).click();
        await expect(page.locator('input[name="kind"][value="CMC"]')).toBeChecked();
        await page.getByLabel("Contract number", { exact: true }).fill(number);
        await page.getByLabel("PO or agreement reference", { exact: true }).fill("PO-0001");
        await page.getByLabel("Start date", { exact: true }).fill("2027-04-01");
        await page.getByLabel("End date", { exact: true }).fill("2028-03-31");
        // Both days count: a leap year's worth.
        await expect(summary).toContainText("366 days");
        // A link that is no link does not get past the step.
        await page.getByLabel("Agreement link", { exact: true }).fill("not a link");
        await page.getByRole("button", { name: "Next", exact: true }).click();
        await expect(page.locator('[data-step-tab="1"]')).toHaveAttribute("aria-current", "step");
        await page.getByLabel("Agreement link", { exact: true }).fill("https://files.example.com/agreements/demo.pdf");
      },
      2: async () => {
        await page.getByLabel(`Service address at ${made.plant}`).fill("Plot 1, Industrial Area");
        await page.getByLabel(`Site contact and phone at ${made.plant}`).fill("Gate office, 000");
        await page.getByLabel("System of equipment group 1").fill("CCTV");
        await page.getByLabel("Make, model or service of equipment group 1").fill("Dome camera");
        await page.getByLabel("Quantity of equipment group 1").fill("24");
        await page.getByLabel("Site of equipment group 1").selectOption({ label: made.plant });
        // A second group, added and taken away again.
        await page.getByRole("button", { name: "Add equipment group" }).click();
        await expect(page.locator("[data-asset-row]")).toHaveCount(2);
        await page.getByRole("button", { name: "Remove equipment group 2" }).click();
        await expect(page.locator("[data-asset-row]")).toHaveCount(1);
        await expect(summary).toContainText("1 site");
      },
      3: async () => {
        const row = page.locator("[data-target-row]").first();
        priority = (await row.getAttribute("data-target-row"))!;
        await row.getByLabel(/^Response minutes/).fill("15");
        await row.getByLabel(/^On site minutes/).fill("120");
        await row.getByLabel(/^Resolution minutes/).fill("240");
        await page.getByLabel("Uptime target (%)", { exact: true }).fill("99.5");
      },
      4: async () => {
        await page.getByLabel("Visit frequency", { exact: true }).selectOption({ label: "Quarterly" });
        // By cycle, the first visit and the team are asked for.
        await page.getByRole("button", { name: "Next", exact: true }).click();
        await expect(page.locator('[data-step-tab="4"]')).toHaveAttribute("aria-current", "step");
        await page.getByLabel("First planned visit", { exact: true }).fill("2027-04-10");
        await page.getByLabel("Service engineer or team", { exact: true }).fill("E2E field team");
        const plan = page.locator("[data-visit-plan]");
        await expect(plan).toContainText("4 cycles · 4 planned site visits");
        await expect(plan).toContainText("10 Apr 2027, 10 Jul 2027, 10 Oct 2027, 10 Jan 2028");
        // Shift staffing is for an O&M contract.
        await expect(page.getByLabel("Engineers per shift", { exact: true })).toBeHidden();
      },
      5: async () => {
        // 480000 at 18%: the tax and the total; 90 and 30 days back from the last day.
        const tax = page.locator("[data-contract-tax]");
        await expect(tax).toContainText("86,400.00");
        await expect(tax).toContainText("5,66,400.00");
        const dates = page.locator("[data-contract-renewal-dates]");
        await expect(dates).toContainText("1 Jan 2028");
        await expect(dates).toContainText("1 Mar 2028");
        await expect(summary).toContainText("5,66,400.00");
      },
    },
  });

  // The review says it all back, and has the save.
  const review = page.locator("[data-contract-review]");
  await expect(review).toContainText(name);
  await expect(review).toContainText(number);
  await expect(review).toContainText("1 Apr 2027 to 31 Mar 2028 (366 days)");
  await expect(review).toContainText(`${made.plant}, Plot 1, Industrial Area, Gate office, 000`);
  await expect(review).toContainText(`24 × CCTV, Dome camera at ${made.plant}`);
  await expect(review).toContainText(`${priority}: response 15 min, on site 2 h, resolution 4 h`);
  await expect(review).toContainText("4 cycles · 4 planned site visits");
  await expect(review).toContainText("99.5%");
  // "Change" goes to the step.
  await review.locator('[data-review="3"]').getByRole("button", { name: "Change" }).click();
  await expect(page.locator('[data-step-tab="3"]')).toHaveAttribute("aria-current", "step");
  await page.locator('[data-step-tab="6"]').click();
  await page.getByRole("button", { name: "Add contract" }).click();
  await expect(page).toHaveURL(/\/service-contracts\/c[a-z0-9]+$/);
  await expect(page.getByRole("heading", { name: new RegExp(`^SC-\\d+ ${name}$`) })).toBeVisible();
  const contractUrl = page.url();
  const ref = /^(SC-\d+) /.exec(await page.getByRole("heading", { level: 1 }).innerText())![1];

  // Saved: it opens on the review, and its visits are the four cycles at the covered site.
  await expect(page.locator('[data-step-tab="6"]')).toHaveAttribute("aria-current", "step");
  await expect(review).toContainText("CMC");
  await expect(review).toContainText(number);
  await expect(page.locator("[data-contract-visits]")).toContainText("0 of 4 done");
  await expect(page.locator("[data-visit]")).toHaveCount(4);
  for (const day of ["2027-04-10", "2027-07-10", "2027-10-10", "2028-01-10"]) await expect(page.locator(`[data-visit="${day}"]`)).toContainText(made.plant);

  // The target is an SLA the contract keeps: Setup says so, and it is not deleted there.
  await page.goto("/admin/slas?kind=INCIDENT");
  const kept = page.getByRole("row").filter({ hasText: `${ref} ${priority}` });
  await expect(kept.locator("[data-sla-owner]")).toContainText(`Kept by service contract ${ref}`);
  await kept.getByRole("link", { name: `${ref} ${priority}` }).click();
  await expect(page.locator("[data-sla-owner]")).toContainText("Its name, condition, times and hours are set on the contract");
  await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);

  // Changed from any step: a longer resolution time, saved, and back on the review.
  await page.goto(contractUrl);
  await page.locator('[data-step-tab="3"]').click();
  await page.locator("[data-target-row]").first().getByLabel(/^Resolution minutes/).fill("300");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator('[data-step-tab="6"]')).toHaveAttribute("aria-current", "step");
  await expect(review).toContainText(`${priority}: response 15 min, on site 2 h, resolution 5 h`);
  await page.goto("/admin/slas?kind=INCIDENT");
  await expect(page.getByRole("row").filter({ hasText: `${ref} ${priority}` })).toContainText("5h");

  // An O&M contract asks for its shift staffing before it is saved.
  await page.goto(contractUrl);
  await page.locator('[data-step-tab="1"]').click();
  await page.locator("label", { has: page.locator('input[name="kind"][value="OM"]') }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator('[data-step-tab="4"]')).toHaveAttribute("aria-current", "step");
  await page.getByLabel("Engineers per shift", { exact: true }).fill("2");
  await page.getByLabel("Shifts per day", { exact: true }).fill("3");
  await page.getByLabel("Duty roster and backup", { exact: true }).fill("Three shifts of two, one reliever.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator('[data-step-tab="6"]')).toHaveAttribute("aria-current", "step");
  await expect(review).toContainText("Three shifts of two, one reliever.");
  await expect(review).toContainText("O&M");
});
