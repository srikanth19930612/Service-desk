import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { fillContract, signIn } from "./helpers";

// Phase 423: service contracts held with customers. A contract names its customer, the sites it
// covers, its SLAs and its visits a year; a request of that customer at a covered site falls under
// it and gets its SLA; a visit is marked done under a request; the renewal follows on.

const run = Date.now().toString(36).slice(-8);
const task = (what: string) => JSON.parse(/P423 (\{.*\})/.exec(execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p423", what, run], { encoding: "utf8", shell: true }))![1]);
type Now = { requests: [string, string | null, string | null][]; contracts: [string, number, number, boolean][] };

test("a service contract covers a customer's requests, plans its visits and is renewed", async ({ page }) => {
  test.setTimeout(240_000);
  const made = task("make") as { customer: string; plant: string; office: string; requester: string; sla: string };
  const name = `E2E P423 ${run} AMC`;
  const subject = `E2E P423 ${run} UPS alarm`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // Operations lists it, next to vendor contracts.
  await page.goto("/operations");
  await page.getByRole("link", { name: /^Service contracts/ }).click();
  await expect(page.getByRole("heading", { name: "Service contracts", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "New contract" }).click();

  // First the customer, then the terms.
  await page.getByLabel("Customer").selectOption({ label: made.customer });
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: `New service contract with ${made.customer}` })).toBeVisible();
  // Phase 429: the terms are filled in six steps. "Only these sites" with no site ticked does not
  // get past its step; what was typed stays.
  await fillContract(page, {
    name,
    visitsAYear: 4,
    otherSlas: [`${made.sla} (incidents)`],
    onlySites: [made.plant],
    at: {
      1: async () => {
        // Before the step is left: with the name taken out, Next stays on it.
        await page.getByLabel("Name", { exact: true }).fill("");
        await page.getByRole("button", { name: "Next", exact: true }).click();
        await expect(page.locator(`[data-step-tab="1"]`)).toHaveAttribute("aria-current", "step");
        await page.getByLabel("Name", { exact: true }).fill(name);
      },
      2: async () => {
        await page.getByRole("group", { name: "Only these sites" }).getByRole("checkbox", { name: made.plant }).uncheck();
        await page.getByRole("button", { name: "Next", exact: true }).click();
        await expect(page.getByText("Tick the sites it covers, or choose every site.")).toBeVisible();
        await expect(page.getByLabel("Name", { exact: true })).toHaveValue(name);
        await page.getByRole("group", { name: "Only these sites" }).getByRole("checkbox", { name: made.plant }).check();
      },
    },
  });
  await page.getByRole("button", { name: "Add contract" }).click();
  await expect(page).toHaveURL(/\/service-contracts\/c[a-z0-9]+$/);
  await expect(page.getByRole("heading", { name: new RegExp(`^SC-\\d+ ${name}$`) })).toBeVisible();
  const contractUrl = page.url();

  // Four visits a year over a year: four planned, none done.
  await expect(page.locator("[data-contract-visits]")).toContainText("0 of 4 done");
  await expect(page.locator("[data-visit]")).toHaveCount(4);

  // A request of that customer at the covered site falls under the contract and gets the SLA it names.
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill(made.requester);
  await page.getByRole("option").filter({ hasText: made.requester }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page).toHaveURL(/\/requests\/\d+/);
  const number = Number(/\/requests\/(\d+)/.exec(page.url())![1]);
  await page.goto(`/requests/${number}?tab=details`);
  await expect(page.locator("[data-request-contract]")).toHaveText(new RegExp(`^SC-\\d+ ${name}$`));
  expect((task("read") as Now).requests).toEqual([[subject, name, made.sla]]);

  // The contract lists the request, and a visit is marked done under it.
  await page.locator("[data-request-contract]").click();
  await expect(page).toHaveURL(contractUrl);
  await expect(page.locator("[data-contract-requests]")).toContainText(`#${number} ${subject}`);
  const first = page.locator("[data-visit]").first();
  await first.locator("summary", { hasText: "Mark done" }).click();
  await first.getByLabel("Request").fill(String(number));
  await first.getByLabel("Note").fill("Batteries checked.");
  await first.getByRole("button", { name: "Mark done", exact: true }).click();
  await expect(page.locator("[data-contract-visits]")).toContainText("1 of 4 done");
  await expect(first).toContainText("Batteries checked.");
  await expect(first.getByRole("link", { name: `#${number}` })).toBeVisible();

  // Renewed: a new contract from the day after, on the same terms, its visits planned afresh.
  const renewal = page.locator("[data-contract-renewal]");
  await renewal.locator("summary", { hasText: "Renew" }).click();
  await renewal.getByRole("button", { name: "Renew", exact: true }).click();
  await expect(page).not.toHaveURL(contractUrl);
  await expect(page.locator("[data-contract-renewal]")).toContainText("This is the renewal of SC-");
  await expect(page.locator("[data-contract-visits]")).toContainText("0 of 4 done");
  expect((task("read") as Now).contracts).toEqual([
    [name, 1, 4, false],
    [name, 0, 4, true],
  ]);

  // The list finds both, and the old one says it was renewed.
  await page.goto(`/service-contracts?show=all&q=${encodeURIComponent(`E2E P423 ${run}`)}`);
  await expect(page.locator("[data-contract-row]")).toHaveCount(2);
  await expect(page.locator("[data-contract-tiles]")).toContainText("Current contracts");
  await page.goto(contractUrl);
  await expect(page.locator("[data-contract-renewal]")).toContainText("Renewed as SC-");

  // The customer's page lists its contracts.
  await page.goto("/admin/customers");
  await page.getByRole("link", { name: made.customer }).click();
  await expect(page.locator("[data-customer-contracts]").getByRole("link", { name: new RegExp(name) })).toHaveCount(2);
});