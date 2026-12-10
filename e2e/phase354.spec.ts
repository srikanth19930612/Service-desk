// Phase 354: "Frequently used templates" on the portal home. A requester sees the templates they
// raise most, most used first, each opening its request form at the Catalog's address; a template
// that is switched off and one only a colleague raised are not listed; raising one more request
// moves its template up; the widget goes with the portal's Catalog tab.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// A requester of this run alone: nobody else's requests count in their widget, and a retry gets a
// new person with no history from the first attempt.
const email = `e2e-p354-${Date.now().toString(36)}${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;

function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p354", ...args], { encoding: "utf8", env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P354 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

let tag = "";

test.afterAll(() => {
  // Puts the portal's tabs back as well, should the test stop while the Catalog tab is hidden.
  task("off", tag || "-");
});

test("a requester sees the templates they raise most on Home and opens a form from there; the widget goes with the Catalog tab", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const made = task<{ tag: string; laptop: { id: string; name: string }; wifi: { id: string; name: string }; retired: string; parking: string }>("make", email);
  tag = made.tag;

  await signIn(page, email, password);
  await page.goto("/portal");
  const widget = page.getByRole("region", { name: "Frequently used templates" });
  const rows = widget.getByRole("listitem");
  // Two uses each: the one used last comes first. The switched-off template (four uses) and the
  // one only the colleague raised are not listed.
  await expect(rows).toHaveCount(2, { timeout: 60_000 });
  await expect(rows.nth(0)).toContainText(made.wifi.name);
  await expect(rows.nth(0)).toContainText("Used 2 times · Last on ");
  await expect(rows.nth(0).getByRole("img", { name: "Incident" })).toBeVisible();
  await expect(rows.nth(1)).toContainText(made.laptop.name);
  await expect(rows.nth(1)).toContainText("Used 2 times");
  await expect(rows.nth(1).getByRole("img", { name: "Service request" })).toBeVisible();
  await expect(page.getByText(made.retired)).toHaveCount(0);
  await expect(page.getByText(made.parking)).toHaveCount(0);

  // The title opens the Catalog, whose row for the template has the widget row's address.
  const address = `/portal/new/${made.laptop.id}`;
  await expect(widget.getByRole("link", { name: made.laptop.name })).toHaveAttribute("href", address);
  await widget.getByRole("link", { name: "Frequently used templates" }).click();
  await expect(page).toHaveURL(/\/portal\/catalog$/, { timeout: 60_000 });
  await expect(page.getByRole("link", { name: made.laptop.name })).toHaveAttribute("href", address);
  // The Catalog does not offer the switched-off template either.
  await expect(page.getByText(made.retired)).toHaveCount(0);

  // One click from Home to the template's form; one more request puts the template first.
  await page.goto("/portal");
  await widget.getByRole("link", { name: made.laptop.name }).click();
  await expect(page).toHaveURL(new RegExp(`${address}$`), { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1, name: made.laptop.name })).toBeVisible();
  await page.getByRole("button", { name: "Submit request" }).click();
  await expect(page.getByText(/your request .* has been received/)).toBeVisible({ timeout: 60_000 });
  await page.goto("/portal");
  await expect(rows.nth(0)).toContainText(made.laptop.name);
  await expect(rows.nth(0)).toContainText("Used 3 times");
  await expect(rows.nth(1)).toContainText(made.wifi.name);
  await expect(rows).toHaveCount(2);

  // Setup offers the widget to home pages, last on a new page.
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto("/admin/portal-pages/new");
  await expect(admin.getByLabel("Frequently used templates")).toHaveValue("7", { timeout: 60_000 });
  await admin.context().close();

  // With the portal's Catalog tab hidden, the home has no such widget; back on, it returns.
  task("tab", "off");
  await page.goto("/portal");
  await expect(page.getByRole("heading", { name: "My summary" })).toBeVisible();
  await expect(widget).toHaveCount(0);
  await expect(page.getByText(made.laptop.name)).toHaveCount(0);
  task("tab", "on");
  await page.reload();
  await expect(rows.nth(0)).toContainText(made.laptop.name);
});

test("someone who has raised nothing sees the widget's empty text", async ({ page }) => {
  test.setTimeout(120_000);
  const nobody = `e2e-p354n-${Date.now().toString(36)}${E2E_DOMAIN}`;
  execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "user", nobody], { stdio: "inherit", env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true });
  await signIn(page, nobody, password);
  await page.goto("/portal");
  const widget = page.getByRole("region", { name: "Frequently used templates" });
  await expect(widget.getByText("The templates you use most will be listed here.")).toBeVisible({ timeout: 60_000 });
  await expect(widget.getByRole("listitem")).toHaveCount(0);
});
