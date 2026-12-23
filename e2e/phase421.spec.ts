import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 421: customers. A customer gets its mail domains and sites in Setup; the people who write
// from those domains are tied to it with one button, their requests show it, a new requester from
// the domain belongs to it by itself, and sites that stood for customers become customers.

const run = Date.now().toString(36).slice(-8);
const task = (what: string) => JSON.parse(/P421 (\{.*\})/.exec(execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p421", what, run], { encoding: "utf8", shell: true }))![1]);

test("a customer gets its people by mail domain, and sites become customers", async ({ page }) => {
  test.setTimeout(240_000);
  const made = task("make") as { domain: string; yard: string; depot: string; number: number };
  const name = `E2E P421 ${run} Acme`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // Setup lists it under Organization.
  await page.goto("/admin/customers");
  await expect(page.getByRole("heading", { name: "Customers", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "New customer" }).click();
  await expect(page.getByRole("heading", { name: "New customer" })).toBeVisible();

  // A public mail service cannot belong to a customer.
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Mail domains").fill("gmail.com");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/public mail service/)).toBeVisible();

  // Its own domain and one of the sites.
  await page.getByLabel("Mail domains").fill(made.domain);
  await page.getByRole("group", { name: "Sites" }).getByLabel(made.yard, { exact: true }).check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/admin\/customers\/c[a-z0-9]+$/);
  await expect(page.getByRole("heading", { name })).toBeVisible();

  // Two requesters write from the domain; one has a request.
  await expect(page.getByText(/Waiting: 2 requesters write from its mail domains/)).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Link people" }).click();
  await expect(page.getByText("Linked 2 people and marked 1 request.")).toBeVisible();
  let now = task("read") as { people: [string, string | null][]; requests: [number, string | null][]; sites: [string, string | null][] };
  expect(now.people).toEqual([
    ["asha", name],
    ["depot", null],
    ["lena", null],
    ["ravi", name],
  ]);
  expect(now.requests).toEqual([[made.number, name]]);

  // The request says whose it is.
  await page.goto(`/requests/${made.number}`);
  await expect(page.locator("[data-request-customer]")).toHaveText(`(${name})`);
  await page.goto(`/requests/${made.number}?tab=details`);
  await expect(page.getByText(name).first()).toBeVisible();

  // A new requester from the domain belongs to the customer without anyone picking it.
  await page.goto("/admin/users/new?type=REQUESTER");
  await page.getByLabel("Full name", { exact: true }).fill("E2E P421 Newcomer");
  await page.getByLabel("Email", { exact: true }).fill(`newcomer@${made.domain}`);
  await page.getByLabel("Email an invitation to set a password").setChecked(false);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/saved=/);
  await expect.poll(async () => (task("read") as typeof now).people.find(([who]) => who === "newcomer")?.[1] ?? null, { timeout: 30_000 }).toBe(name);

  // A mail domain nobody has is given to the customer, with the person who writes from it.
  await page.goto("/admin/customers/domains");
  const loose = page.getByRole("row").filter({ hasText: `loose-${made.domain}` });
  await expect(loose.getByRole("cell").nth(1)).toHaveText("1");
  await loose.getByRole("button", { name: "Give to customer" }).click();
  await expect(loose.getByText("Choose a customer.")).toBeVisible();
  await loose.getByLabel(`Customer for loose-${made.domain}`).selectOption({ label: name });
  await loose.getByRole("button", { name: "Give to customer" }).click();
  await expect(page.getByText("Linked 1 person and marked 0 requests.")).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: `loose-${made.domain}` })).toHaveCount(0);
  expect((task("read") as typeof now).people.find(([who]) => who === "lena")?.[1]).toBe(name);

  // The other site becomes a customer of its own, with the requester who sits there.
  await page.goto("/admin/customers/from-sites");
  await expect(page.getByRole("heading", { name: "Make customers from sites" })).toBeVisible();
  await page.getByLabel(`Make a customer from ${made.depot}`).check();
  await page.getByRole("button", { name: "Make customers" }).click();
  await expect(page.getByText(/Tick the box to say you have read/)).toBeVisible();
  await page.getByLabel(`Make a customer from ${made.depot}`).check();
  await page.getByLabel("I have read what this changes").check();
  await page.getByRole("button", { name: "Make customers" }).click();
  await expect(page.getByText("Made 1 customer from 1 site; 1 person and 0 requests now belong to them.")).toBeVisible();
  now = task("read") as typeof now;
  expect(now.people.find(([who]) => who === "depot")?.[1]).toBe(made.depot);
  expect(now.sites).toEqual([
    [made.depot, made.depot],
    [made.yard, name],
  ]);

  // A routing rule can test the customer, and offers the customers to pick from.
  await page.goto("/admin/business-rules/new");
  await page.getByRole("button", { name: "+ Add condition" }).click();
  await page.getByLabel("Field", { exact: true }).selectOption({ label: "Customer" });
  await page.getByLabel("Values", { exact: true }).selectOption({ label: name });

  // The list counts them.
  await page.goto("/admin/customers");
  const row = page.getByRole("row").filter({ hasText: name });
  await expect(row).toContainText(made.domain);
  await expect(row.getByRole("cell").nth(1)).toContainText(`loose-${made.domain}`);
  await expect(row.getByRole("cell").nth(2)).toHaveText("1");
  await expect(row.getByRole("cell").nth(3)).toHaveText("4");
  await expect(row.getByRole("cell").nth(4)).toHaveText("1");
});