import { expect, type Locator, type Page } from "@playwright/test";

/** Submits the login form. Waits until signed in unless `expectFailure` is set. */
export async function signIn(page: Page, email: string, password: string, expectFailure = false) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  if (!expectFailure) await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

/** Opens a <details> drop-down unless it is open already (a click on an open one would close it). */
export async function openDetails(details: Locator) {
  if (!(await details.evaluate((d) => (d as HTMLDetailsElement).open))) await details.locator(":scope > summary").click();
}

/** Opens a record's "Actions" menu. */
export async function openActions(page: Page) {
  await openDetails(page.locator('details[data-menu="actions"]'));
}

/** Opens an entry of a record's "Actions" menu that holds a small form: "reminder", "share", "send-back"... */
export async function openMenuItem(page: Page, item: string) {
  await openActions(page);
  await openDetails(page.locator(`details[data-menu="actions"] details[data-item="${item}"]`));
}

/**
 * Picks an option in a select that sends its form as soon as it changes, then waits for the
 * address to show it. A pick made before the page has hydrated sends nothing, so it is repeated.
 */
export async function pickAndWait(page: Page, select: Locator, label: string, url: RegExp) {
  await expect(async () => {
    await select.selectOption({ label });
    await expect(page).toHaveURL(url, { timeout: 3000 });
  }).toPass();
}

/** Fills a new-record form from a template through the header's "Select template" picker. */
export async function pickTemplate(page: Page, name: string) {
  await pickAndWait(page, page.getByLabel("Select template"), name, /template=/);
}

/** Adds a person to a searchable people picker (MultiUserPicker): types, then clicks the match. */
export async function pickPerson(page: Page, label: string, query: string) {
  const box = page.getByRole("combobox", { name: label });
  await box.fill(query);
  await page.getByRole("option").filter({ hasText: query }).first().getByRole("button").click();
}

/** Phase 394: ticks choices of a tick list (CheckList), found by its field's name. */
export async function tick(within: Page | Locator, list: string, ...choices: string[]) {
  const group = within.getByRole("group", { name: list, exact: true });
  for (const c of choices) await group.getByRole("checkbox", { name: c }).check();
}

/**
 * Phase 402: the request pages redraw themselves after a change made elsewhere. For tests of a page
 * drawn BEFORE such a change: keeps `page` as it was drawn, however long the test takes.
 */
export async function holdStill(page: Page) {
  await page.route("**/api/requests/live*", (route) => route.abort());
}

/** Phase 425: searches a list through its magnifier: opens the box when it is folded away, types and presses Enter. */
export async function toolbarSearch(page: Page, label: string, text: string) {
  const box = page.getByRole("searchbox", { name: label });
  if (!(await box.isVisible())) await page.locator(`summary[aria-label="${label}"]`).click();
  await box.fill(text);
  await box.press("Enter");
}

/**
 * Phase 429: walks the six steps of a new service contract, filling what each step asks for, and
 * stops on the review, where "Add contract" is. `at[n]` runs on step n before it is left.
 */
export async function fillContract(
  page: Page,
  o: { name: string; onlySites?: string[]; otherSlas?: string[]; visitsAYear?: number; at?: Partial<Record<1 | 2 | 3 | 4 | 5, () => Promise<void>>> },
) {
  const next = async (n: 1 | 2 | 3 | 4 | 5) => {
    await o.at?.[n]?.();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.locator(`[data-step-tab="${n + 1}"]`)).toHaveAttribute("aria-current", "step");
  };
  const someone = async (label: string) => {
    const box = page.getByLabel(label, { exact: true });
    if (!(await box.inputValue())) await box.selectOption({ index: 1 });
  };
  await expect(page.locator('[data-step-tab="1"]')).toHaveAttribute("aria-current", "step");
  await page.getByLabel("Name", { exact: true }).fill(o.name);
  await someone("Contract owner");
  await page.getByLabel("Customer contact", { exact: true }).fill("E2E Site In Charge");
  await page.getByLabel("Contact email", { exact: true }).fill("incharge@customer.example");
  await next(1);
  if (o.onlySites) {
    await page.getByLabel(/^Every site of /).uncheck();
    await tick(page, "Only these sites", ...o.onlySites);
  }
  await page.getByLabel("Spare parts", { exact: true }).selectOption({ label: "Excluded: billed at actuals" });
  await page.getByLabel("Labour and travel", { exact: true }).selectOption({ label: "Labour and travel included" });
  await page.getByLabel("Included services", { exact: true }).fill("Preventive maintenance and breakdown calls.");
  await page.getByLabel("Exclusions and limitations", { exact: true }).fill("Physical damage and consumables.");
  await next(2);
  await page.getByLabel("Support hours", { exact: true }).selectOption({ label: "24 × 7" });
  await page.getByLabel("Escalation contacts and triggers", { exact: true }).fill("After two hours: the service manager.");
  if (o.otherSlas) await tick(page, "SLAs", ...o.otherSlas);
  await next(3);
  if (o.visitsAYear) {
    await page.getByLabel("Visit frequency", { exact: true }).selectOption({ label: "A number a year, spread evenly" });
    await page.getByLabel("Visits a year", { exact: true }).fill(String(o.visitsAYear));
    await page.getByLabel("Service engineer or team", { exact: true }).fill("E2E field team");
  }
  await next(4);
  await page.getByLabel("Full-term value before tax", { exact: true }).fill("480000");
  await page.getByLabel("Billing frequency", { exact: true }).selectOption({ label: "Every quarter" });
  await page.getByLabel("Invoice timing", { exact: true }).selectOption({ label: "In arrears" });
  await someone("Renewal owner");
  await next(5);
}