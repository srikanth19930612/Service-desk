import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 276: the edit forms of project milestones and purchase orders, and the requester's own edit
// form in the portal, ask before replacing changes made since they were opened (Phases 273-275).
// One tab's form, opened first, is refused once another tab (or a technician) has saved a new title;
// what was typed stays, and "Save anyway" then saves the first tab's title. Purchase orders now
// record their field changes, which the order's History shows. Global setup removes "E2E " records.

const MODULES: { kind: string; save: string; start: (page: Page, name: string) => Promise<string> }[] = [
  {
    kind: "milestone",
    save: "Save changes",
    start: async (page, name) => {
      await page.goto("/projects/new");
      await page.getByLabel("Title", { exact: true }).fill(`${name} project`);
      await page.getByRole("button", { name: "Create project" }).click();
      await expect(page.getByRole("heading", { level: 1, name: `${name} project` })).toBeVisible({ timeout: 30_000 });
      await page.getByRole("link", { name: "New milestone with all its details" }).click();
      await page.getByLabel("Title", { exact: true }).fill(name);
      await page.getByRole("button", { name: "Add milestone" }).click();
      // The milestone's own page (the project's heading also holds the name, so match it exactly).
      await expect(page).toHaveURL(/\/milestones\/(?!new)[^/?#]+$/, { timeout: 30_000 });
      await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
      return page.url().split("?")[0];
    },
  },
  {
    kind: "purchase order",
    save: "Save draft",
    start: async (page, name) => {
      await page.goto("/purchases/new");
      await page.getByLabel("Title", { exact: true }).fill(name);
      await page.getByLabel("Line 1 product").selectOption({ label: "27-inch monitor" });
      await page.getByLabel("Line 1 quantity").fill("2");
      await page.getByLabel("Line 1 unit price").fill("280");
      await page.getByRole("button", { name: "Save draft" }).click();
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 30_000 });
      return page.url().split("?")[0];
    },
  },
];

const refusal = (page: Page) => page.getByRole("region", { name: "Changed since you opened this page" });

for (const m of MODULES) {
  test(`a ${m.kind}'s edit form opened before another save asks before replacing it`, async ({ page }) => {
    test.setTimeout(180_000);
    const name = `E2E P276 ${m.kind} ${Date.now().toString(36).slice(-5)}`;
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    const url = await m.start(page, name);
    const title = (p: Page) => p.getByLabel("Title", { exact: true });

    // This tab opens the edit form; another tab then saves a new title.
    await page.goto(`${url}/edit`);
    await title(page).fill(`${name} (A)`);
    const other = await page.context().newPage();
    await other.goto(`${url}/edit`);
    await title(other).fill(`${name} (B)`);
    await other.getByRole("button", { name: m.save }).click();
    await expect(other.getByRole("heading", { level: 1, name: `${name} (B)` })).toBeVisible({ timeout: 30_000 });
    await other.close();

    // Saving would replace their title: refused, with what changed; what was typed stays.
    await page.getByRole("button", { name: m.save }).click();
    const box = refusal(page);
    await expect(box).toBeVisible({ timeout: 15_000 });
    await expect(box).toContainText(`Title: changed to ${name} (B) by E2E Admin`);
    await expect(page.getByText(`This ${m.kind} was changed after you opened this page.`)).toBeVisible();
    await expect(title(page)).toHaveValue(`${name} (A)`);

    // Saved anyway: this tab's title.
    await box.getByLabel("Save anyway, replacing those changes with the values here").check();
    await page.getByRole("button", { name: m.save }).click();
    await expect(page.getByRole("heading", { level: 1, name: `${name} (A)` })).toBeVisible({ timeout: 30_000 });
  });
}

test("a purchase order's History lists its field changes, even text that begins like a date", async ({ page }) => {
  test.setTimeout(180_000);
  const name = `E2E P276 history ${Date.now().toString(36).slice(-5)}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const url = await MODULES[1].start(page, name);
  // Notes that begin like a date and time: text, not a date (the tab used to fail on them).
  for (const notes of ["2026-11-20T10:00 call with the vendor", "2026-11-21T09:00 follow-up"]) {
    await page.goto(`${url}/edit`);
    await page.getByLabel("Notes", { exact: true }).fill(notes);
    await page.getByRole("button", { name: "Save draft" }).click();
    // Back on the order itself (the edit page's own heading also holds the name).
    await page.waitForURL(url, { timeout: 30_000 });
  }
  await page.goto(`${url}?tab=history`);
  // Shown as the text it is, not read as a date.
  await expect(page.getByText("Notes: 2026-11-20T10:00 call with the vendor → 2026-11-21T09:00 follow-up")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Notes: empty → 2026-11-20T10:00 call with the vendor")).toBeVisible();
});

async function setEditOwn(admin: Page, value: "both" | "none") {
  await admin.goto("/admin/portal-settings");
  await admin.getByLabel("Requesters edit their open requests").selectOption(value);
  await admin.getByRole("button", { name: "Save" }).first().click();
  await expect(admin.getByText("Settings saved.").first()).toBeVisible();
}

test("the requester's edit form in the portal asks before replacing a technician's change", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const subject = `E2E P276 portal ${Date.now().toString(36).slice(-5)} Scanner`;
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await setEditOwn(admin, "both");
  try {
    // A request raised for the E2E requester.
    await admin.goto("/requests/new");
    await admin.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
    await admin.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
    await admin.getByLabel("Subject *").fill(subject);
    await admin.getByRole("button", { name: "Create request" }).click();
    await expect(admin.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
    const number = admin.url().split("?")[0].split("/").pop()!;

    // The requester opens the edit form in the portal and types a new subject.
    await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await page.goto(`/portal/requests/${number}/edit`);
    await page.getByLabel("Subject *").fill(`${subject} (A)`);

    // Meanwhile the technician saves another subject.
    await admin.goto(`/requests/${number}/edit`);
    await admin.getByLabel("Subject *").fill(`${subject} (B)`);
    await admin.getByRole("button", { name: "Save changes" }).click();
    await expect(admin.getByRole("heading", { level: 1, name: `${subject} (B)` })).toBeVisible({ timeout: 30_000 });

    // The requester's save is refused; the link stays in the portal.
    await page.getByRole("button", { name: "Save changes" }).click();
    const box = refusal(page);
    await expect(box).toBeVisible({ timeout: 15_000 });
    await expect(box).toContainText(`Subject: changed to ${subject} (B) by E2E Admin`);
    await expect(page.getByText("This request was changed after you opened this page.")).toBeVisible();
    await expect(box.getByRole("link", { name: "See it as it is now" })).toHaveAttribute("href", `/portal/requests/${number}`);
    await expect(page.getByLabel("Subject *")).toHaveValue(`${subject} (A)`);

    // Saved anyway.
    await box.getByLabel("Save anyway, replacing those changes with the values here").check();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(new RegExp(`/portal/requests/${number}$`), { timeout: 30_000 });
    await expect(page.getByRole("heading", { level: 1, name: `${subject} (A)` })).toBeVisible();
  } finally {
    await setEditOwn(admin, "none");
    await adminCtx.close();
  }
});
