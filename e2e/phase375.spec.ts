// Phase 375: link, note and group widgets on a custom dashboard. The administrator adds a link
// (an unsafe address is refused), a note whose text stays plain text, and a group of two widgets
// shown one at a time; then views them on Home, and finds that a link made unsafe in place is not
// saved.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p375", ...args], { encoding: "utf8", shell: true });

test.afterAll(() => {
  task("off");
});

const rows = (page: Page) => page.getByRole("list", { name: "Widgets on the dashboard" }).locator(":scope > li");

test("links, notes and groups of widgets on a custom dashboard", async ({ page }) => {
  test.setTimeout(180_000);
  const name = `E2E P375 ${Date.now().toString(36)}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/dashboard/custom/new");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create dashboard" }).click();
  await expect(page.getByRole("status")).toContainText("Dashboard created");
  const editUrl = page.url();

  // A link: an unsafe address is refused, a web address is kept.
  await page.getByLabel("Link title").fill("Status page");
  await page.getByLabel("Web address").fill("javascript:alert(1)");
  // The browser's own check would stop a non-URL; the server's check is what is tested here.
  await page.getByLabel("Web address").evaluate((el) => el.setAttribute("type", "text"));
  await page.getByRole("button", { name: "Add link" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("https:// or http://");
  await expect(rows(page)).toHaveCount(0);
  await page.getByLabel("Link title").fill("Status page");
  await page.getByLabel("Web address").fill("https://status.example.com/board");
  await page.getByRole("button", { name: "Add link" }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("Link");

  // A note: what looks like markup stays text.
  await page.getByLabel("Note title").fill("Rota");
  await page.getByLabel("Note text").fill("Ann is on call.\n<b>Not bold</b>");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(rows(page)).toHaveCount(2);

  // A group: two widgets, shown one at a time.
  await page.getByLabel("Group title").fill("Requests at a glance");
  await page.getByLabel("First widget of the group").selectOption({ label: "Unassigned and open requests" });
  await page.getByRole("button", { name: "Add group" }).click();
  await expect(rows(page)).toHaveCount(3);
  await page.getByLabel("Widget to add to Requests at a glance").selectOption({ label: "Open requests by priority" });
  await page.getByRole("button", { name: "Add to group" }).click();
  await expect(page.getByRole("list", { name: "Widgets in Requests at a glance" }).getByRole("listitem")).toHaveCount(2);
  await page.getByRole("button", { name: "Save and view" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(name);

  const link = page.getByRole("link", { name: /Open status\.example\.com/ });
  await expect(link).toHaveAttribute("href", "https://status.example.com/board");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /noopener/);
  await expect(page.getByText("<b>Not bold</b>")).toBeVisible();
  await expect(page.locator("b", { hasText: "Not bold" })).toHaveCount(0);

  const tabs = page.getByRole("tablist", { name: "Requests at a glance" });
  await expect(tabs.getByRole("tab")).toHaveText(["Unassigned and open requests", "Open requests by priority"]);
  await expect(tabs.getByRole("tab", { name: "Unassigned and open requests" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Unassigned and open requests", level: 2 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Open requests by priority", level: 2 })).toBeHidden();
  await tabs.getByRole("tab", { name: "Unassigned and open requests" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.getByRole("tab", { name: "Open requests by priority" })).toBeFocused();
  await expect(tabs.getByRole("tab", { name: "Open requests by priority" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Open requests by priority", level: 2 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Unassigned and open requests", level: 2 })).toBeHidden();

  // A link made unsafe in place is not saved: the stored widgets stay.
  await page.goto(editUrl);
  await page.getByLabel("Address of Status page").evaluate((el) => el.setAttribute("type", "text"));
  await page.getByLabel("Address of Status page").fill("javascript:alert(1)");
  await page.getByRole("button", { name: "Save dashboard" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("Nothing of the widgets was saved");
  await expect(page.getByLabel("Address of Status page")).toHaveValue("https://status.example.com/board");
  await expect(rows(page)).toHaveCount(3);
});
