// Phase 344: portal home pages per user group. A requester in the page's group gets its layout
// (here Announcements only, one column, no shortcut cards); someone outside it keeps the standard
// home. An admin changes the page's widgets on Setup › Portal home pages and the requester's home
// follows.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_OTHER_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p344", ...args], { encoding: "utf8", shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P344 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

test.afterAll(() => {
  task("off");
});

test("a requester in the page's group gets its layout; others keep the standard home; the admin's change shows", async ({ browser }) => {
  test.setTimeout(180_000);
  const { pageId } = task<{ pageId: string; groupId: string }>("make");

  // The requester in the group: Announcements alone, no shortcut cards, the welcome card still there.
  const requester = await browser.newPage();
  await signIn(requester, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await requester.goto("/portal");
  const grid = requester.locator("[data-home-page]");
  await expect(grid).toHaveAttribute("data-home-page", "E2E P344 page");
  await expect(grid.getByRole("heading", { level: 2 })).toHaveText(["Announcements"]);
  await expect(grid).toHaveClass(/grid-cols-1/);
  const tiles = /Service request|Knowledge base|My devices/;
  await expect(requester.getByRole("link", { name: tiles })).toHaveCount(0);
  await expect(requester.getByRole("search", { name: "Portal search" })).toBeVisible();

  // Someone outside the group: the standard home with My summary and the shortcut cards.
  const other = await browser.newPage();
  await signIn(other, E2E_OTHER_EMAIL, process.env.E2E_OTHER_PASSWORD!);
  await other.goto("/portal");
  await expect(other.getByRole("heading", { name: "My summary" })).toBeVisible();
  await expect(other.locator("[data-home-page]")).toHaveCount(0);
  await expect(other.getByRole("link", { name: tiles }).first()).toBeVisible();

  // The admin swaps Announcements for My summary on the page.
  const admin = await browser.newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto("/admin/portal-pages");
  const row = admin.locator('tr[data-page="E2E P344 page"]');
  await expect(row).toContainText("E2E P344 group");
  await expect(row).toContainText("Announcements");
  await row.getByRole("link", { name: "E2E P344 page" }).click();
  await expect(admin).toHaveURL(new RegExp(`/admin/portal-pages/${pageId}$`));
  await admin.getByLabel("My summary").selectOption("1");
  await admin.getByLabel("Announcements").selectOption("");
  await admin.getByRole("button", { name: "Save" }).click();
  await expect(admin).toHaveURL(/\/admin\/portal-pages$/);
  await expect(admin.locator('tr[data-page="E2E P344 page"]')).toContainText("My summary");

  await requester.reload();
  await expect(requester.locator("[data-home-page]").getByRole("heading", { level: 2 })).toHaveText(["My summary"]);

  // Switched off, the requester is back on the standard home.
  await admin.locator('tr[data-page="E2E P344 page"]').getByRole("button", { name: "Switch off" }).click();
  await expect(admin.locator('tr[data-page="E2E P344 page"]')).toContainText("Off");
  await requester.reload();
  await expect(requester.locator("[data-home-page]")).toHaveCount(0);
  await expect(requester.getByRole("heading", { name: "Announcements" })).toBeVisible();
});
