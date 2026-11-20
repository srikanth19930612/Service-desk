import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 275: the edit pages of assets, CMDB items, contracts and projects ask before replacing
// changes made since they were opened, as those of requests, problems, changes and releases do
// (Phases 273-274). Each module's page and save are wired on their own, so each is tried: one tab's
// edit page, opened first, is refused once another tab has saved a new name; what was typed stays,
// and "Save anyway" then saves the first tab's name.

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

const MODULES: { kind: string; path: string; field: string; label: string; create: (page: Page, name: string) => Promise<void> }[] = [
  {
    kind: "asset",
    path: "assets",
    field: "Name",
    label: "Name",
    create: async (page, name) => {
      await page.getByLabel("Name", { exact: true }).fill(name);
      await page.getByLabel("Product").selectOption({ label: "Standard business laptop 14-inch (Laptop)" });
      await page.getByRole("button", { name: "Add asset" }).click();
    },
  },
  {
    kind: "CI",
    path: "cmdb",
    field: "Name",
    label: "Name",
    create: async (page, name) => {
      await page.getByLabel("Name", { exact: true }).fill(name);
      await page.getByLabel("CI type").selectOption({ label: "Application" });
      await page.getByRole("button", { name: "Add CI" }).click();
    },
  },
  {
    kind: "contract",
    path: "contracts",
    field: "Name",
    label: "Name",
    create: async (page, name) => {
      await page.getByLabel("Name", { exact: true }).fill(name);
      await page.getByLabel("Starts", { exact: true }).fill(day(-30));
      await page.getByLabel("Ends", { exact: true }).fill(day(300));
      await page.getByRole("button", { name: "Add contract" }).click();
    },
  },
  {
    kind: "project",
    path: "projects",
    field: "Title",
    label: "Title",
    create: async (page, name) => {
      await page.getByLabel("Title", { exact: true }).fill(name);
      await page.getByRole("button", { name: "Create project" }).click();
    },
  },
];

for (const m of MODULES) {
  test(`${m.kind === "asset" ? "an" : "a"} ${m.kind}'s edit page opened before another save asks before replacing it`, async ({ page }) => {
    test.setTimeout(180_000);
    const name = `E2E P275 ${m.kind} ${Date.now().toString(36).slice(-5)}`;
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await page.goto(`/${m.path}/new`);
    await m.create(page, name);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 30_000 });
    const url = page.url().split("?")[0];
    const field = (p: Page) => p.getByLabel(m.field, { exact: true });

    // This tab opens Edit; another tab then saves a new name.
    await page.goto(`${url}/edit`);
    await field(page).fill(`${name} (A)`);
    const other = await page.context().newPage();
    await other.goto(`${url}/edit`);
    await field(other).fill(`${name} (B)`);
    await other.getByRole("button", { name: "Save changes" }).click();
    await expect(other.getByRole("heading", { level: 1, name: `${name} (B)` })).toBeVisible({ timeout: 30_000 });
    await other.close();

    // Saving would replace their name: refused, with what changed; what was typed stays.
    await page.getByRole("button", { name: "Save changes" }).click();
    const box = page.getByRole("region", { name: "Changed since you opened this page" });
    await expect(box).toBeVisible({ timeout: 15_000 });
    await expect(box).toContainText(`${m.label}: changed to ${name} (B) by E2E Admin`);
    await expect(page.getByText(`This ${m.kind} was changed after you opened this page.`)).toBeVisible();
    await expect(field(page)).toHaveValue(`${name} (A)`);

    // Saved anyway: this tab's name.
    await box.getByLabel("Save anyway, replacing those changes with the values here").check();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("heading", { level: 1, name: `${name} (A)` })).toBeVisible({ timeout: 30_000 });
  });
}
