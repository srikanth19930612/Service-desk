import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("a life cycle limits a request's next statuses; time in status and followers show on the request", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/life-cycles/new");
  await page.getByLabel("Name").fill("E2E Two-step cycle");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Two-step cycle" })).toBeVisible();
  await page.getByLabel("From status").selectOption({ label: "Open" });
  await page.getByLabel("To status").selectOption({ label: "In Progress" });
  await page.getByRole("button", { name: "Add move" }).click();
  await expect(page.getByRole("cell", { name: "→ In Progress" })).toBeVisible();

  await page.goto("/admin/templates/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E Cycled template");
  await page.getByLabel("Life cycle").selectOption({ label: "E2E Two-step cycle" });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/admin\/templates$/);

  await page.goto("/requests/new");
  await page.getByRole("navigation", { name: "Templates" }).getByRole("link", { name: "E2E Cycled template" }).click();
  await expect(page).toHaveURL(/template=/);
  await expect(page.getByRole("navigation", { name: "Templates" }).getByRole("link", { name: "E2E Cycled template" })).toHaveClass(/bg-indigo-50/);
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E Cycled request");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Cycled request" })).toBeVisible();

  // Only the current status and the one allowed move are offered.
  await expect(page.locator('aside select[name="statusId"] option')).toHaveText(["Open", "In Progress"]);

  await page.getByRole("link", { name: "Time in status" }).click();
  await expect(page.getByRole("cell", { name: /Open\s*\(now\)/ })).toBeVisible();

  await page.getByText("More actions").click();
  await page.getByLabel("Follower").selectOption({ label: "E2E Tech" });
  await page.getByRole("button", { name: "Add follower" }).click();
  await expect(page.getByRole("list", { name: "People following this request" }).getByText("E2E Tech")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Previous requests from E2E Requester" })).toBeVisible();
});
