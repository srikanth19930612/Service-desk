// Phase 105: putting designer rows in order by dragging or with the arrow keys. The arrow keys
// move Tasks above Approvals in the request layout; dragging Category onto Request type in a
// template's form layout puts it first in section 1. Both are saved and checked on the pages
// they arrange, then put back.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { pickTemplate, signIn } from "./helpers";

async function openRequest(page: Page) {
  await page.goto("/requests?q=E2E%20visible%20to%20group%20A");
  await page.getByRole("link", { name: "E2E visible to group A" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E visible to group A" })).toBeVisible();
}

test("the arrow keys on a row's handle reorder the request layout", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const tabs = page.getByRole("navigation", { name: "Sections" }).getByRole("link");
  try {
    await page.goto("/admin/request-layout");
    const handle = page.getByRole("button", { name: "Move Tasks" });
    await handle.focus();
    await page.keyboard.press("ArrowUp");
    // Still on the handle, so a second press keeps going; the numbers follow the rows.
    await expect(handle).toBeFocused();
    await expect(page.getByLabel("Order of Tasks")).toHaveValue("3");
    await expect(page.getByLabel("Order of Approvals")).toHaveValue("4");
    // Conversations and Details stay first: nothing goes above them.
    await page.keyboard.press("ArrowUp");
    await expect(page.getByLabel("Order of Tasks")).toHaveValue("3");
    await page.getByRole("button", { name: "Save layout" }).click();
    await expect(page.getByText("Layout saved.")).toBeVisible();

    await openRequest(page);
    const names = await tabs.allTextContents();
    expect(names.findIndex((n) => n.startsWith("Tasks"))).toBeLessThan(names.findIndex((n) => n.startsWith("Approvals")));
  } finally {
    await page.goto("/admin/request-layout");
    const reset = page.getByRole("button", { name: "Back to the standard layout" });
    if (await reset.count()) {
      page.once("dialog", (d) => d.accept());
      await reset.click();
      await expect(reset).toHaveCount(0);
    }
  }
});

test("dragging a row in a template's form layout moves the field on the request form", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/templates/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E P105 Dragged form");
  const designer = page.locator("section").filter({ has: page.getByRole("heading", { name: "Form layout" }) });
  // Both rows in view at once, so the drag starts on the handle it was asked to.
  await page.setViewportSize({ width: 1280, height: 2400 });
  await designer.locator('tr[data-row="requestTypeId"]').scrollIntoViewIfNeeded();
  await designer.getByRole("button", { name: "Move Category" }).dragTo(designer.locator('tr[data-row="requestTypeId"]'));
  // It took the section and column of the row it landed by, and the top place.
  await expect(designer.getByLabel("Section of Category", { exact: true })).toHaveValue("1");
  await expect(designer.getByLabel("Column of Category", { exact: true })).toHaveValue("left");
  await expect(designer.locator("tbody tr").first()).toHaveAttribute("data-row", "categoryId");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/admin\/templates$/);

  await page.goto("/requests/new");
  await pickTemplate(page, "E2E P105 Dragged form");
  const keys = await page.locator("form [data-rule-field]").evaluateAll((els) => els.map((e) => e.getAttribute("data-rule-field")));
  expect(keys[0]).toBe("categoryId");
  expect(keys[1]).toBe("requestTypeId");
});
