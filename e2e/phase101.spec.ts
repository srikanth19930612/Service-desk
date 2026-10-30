// Phase 101: a request template's form layout. Category moves to the top of a titled first
// section and Priority to the very end; a field the template hides stays hidden where it is
// placed, the request still saves, and the default template's form is unchanged.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { pickTemplate, signIn } from "./helpers";

/** The form's fields in page order, as the keys form rules use. */
const order = (page: Page) => page.locator("form [data-rule-field]").evaluateAll((els) => els.map((e) => e.getAttribute("data-rule-field")!));

test("a template's form layout arranges the request form", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  await page.goto("/admin/templates/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E P101 Triage form");
  await page.getByLabel("Hide Mode").check();
  await page.getByLabel("Section 1 title", { exact: true }).fill("Triage");
  await page.getByLabel("Section of Category", { exact: true }).selectOption("1");
  await page.getByLabel("Column of Category", { exact: true }).selectOption("left");
  await page.getByLabel("Order of Category", { exact: true }).fill("1");
  await page.getByLabel("Order of Request type", { exact: true }).fill("2");
  await page.getByLabel("Section of Priority", { exact: true }).selectOption("5");
  await page.getByLabel("Column of Priority", { exact: true }).selectOption("left");
  await page.getByLabel("Order of Priority", { exact: true }).fill("9");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/admin\/templates$/);

  // The default template's form is as it always was.
  await page.goto("/requests/new");
  const usual = await order(page);
  expect(usual.indexOf("requestTypeId")).toBe(0);
  expect(usual.indexOf("priorityId")).toBeLessThan(usual.indexOf("categoryId"));

  await pickTemplate(page, "E2E P101 Triage form");
  await expect(page.getByRole("heading", { name: "Triage" })).toBeVisible();
  const arranged = await order(page);
  expect(arranged[0]).toBe("categoryId");
  expect(arranged[1]).toBe("requestTypeId");
  expect(arranged.at(-1)).toBe("priorityId");
  // Hidden by the template, still on the page for form rules.
  await expect(page.locator('[data-rule-field="modeId"]')).toBeHidden();

  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E P101 Arranged request");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P101 Arranged request" })).toBeVisible();

  // Its edit form follows the template too.
  await page.getByRole("link", { name: "Edit", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Triage" })).toBeVisible();
  expect((await order(page))[0]).toBe("categoryId");

  // Back to the standard form.
  await page.goto("/admin/templates");
  await page.getByRole("link", { name: "E2E P101 Triage form" }).click();
  await expect(page.getByLabel("Section 1 title", { exact: true })).toHaveValue("Triage");
  await page.getByLabel("Back to the standard form").check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/admin\/templates$/);
  await page.getByRole("link", { name: "E2E P101 Triage form" }).click();
  await expect(page.getByLabel("Section 1 title", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Back to the standard form")).toHaveCount(0);
});
