// Phase 368: arranging the dashboard on the dashboard itself. A widget moves with the arrow keys on
// its handle or by dragging the handle onto another widget; it switches width, is removed and added
// back; nothing is kept until "Save layout", and Customise has no order numbers any more.
import { expect, test, type Page } from "@playwright/test";
import { E2E_EDITOR_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const cards = (page: Page) => page.locator("form[aria-label^='Arrange your'] [data-widget]");
const order = (page: Page) => cards(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.widget!));
const nameOf = (page: Page, key: string) => page.locator(`[data-widget="${key}"] span.truncate`).first().innerText(); // the title comes first (Phase 383: the key numbers truncate their labels too)
const arranger = (page: Page) => page.getByRole("form", { name: /^Arrange your/ });

test("a technician arranges their dashboard by keyboard and by dragging, and it is kept", async ({ page }) => {
  test.setTimeout(180_000);
  page.on("dialog", (d) => d.accept());
  await signIn(page, E2E_EDITOR_EMAIL, process.env.E2E_EDITOR_PASSWORD!);
  // Start from the standard layout.
  await page.goto("/dashboard/customise");
  await page.getByRole("button", { name: "Back to the standard layout" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  // Customise no longer asks for order numbers; it points to arranging instead.
  await page.goto("/dashboard/customise");
  await expect(page.getByLabel(/^Order of/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "arrange the widgets on the dashboard" })).toHaveAttribute("href", "/dashboard?arrange=1");

  await page.goto("/dashboard");
  await page.getByRole("link", { name: "Arrange widgets" }).click();
  await expect(page.getByRole("heading", { name: "Arrange your Helpdesk dashboard" })).toBeVisible();
  const start = await order(page);
  expect(start.length).toBeGreaterThan(3);
  const [first, second] = start;
  const firstName = await nameOf(page, first);

  // Keyboard: the first widget's handle, one place down.
  const handle = page.getByRole("button", { name: `Move ${firstName}`, exact: true });
  await handle.focus();
  await page.keyboard.press("ArrowDown");
  await expect(handle).toBeFocused();
  expect(await order(page)).toEqual([second, first, ...start.slice(2)]);
  await expect(cards(page).nth(1)).toContainText(`2 of ${start.length}`);
  await expect(page.getByText(`${firstName} moved to place 2 of ${start.length}.`)).toBeAttached();
  await page.keyboard.press("End");
  expect((await order(page)).at(-1)).toBe(first);
  await page.keyboard.press("Home");
  expect((await order(page))[0]).toBe(first);

  // Dragging: the second widget's handle dropped on the first widget takes its place.
  expect(await order(page)).toEqual(start);
  const secondName = await nameOf(page, second);
  await page.getByRole("button", { name: `Move ${secondName}`, exact: true }).dragTo(cards(page).first());
  expect(await order(page)).toEqual([second, first, ...start.slice(2)]);

  // Width (Phase 390: a choice of the widths the widget may take), then remove and add back (at the end).
  const widthOf = page.getByRole("combobox", { name: `Width of ${firstName}` });
  const other = (await widthOf.inputValue()) === "half" ? "twothirds" : "half";
  await widthOf.selectOption(other);
  await expect(widthOf).toHaveValue(other);
  await page.getByRole("button", { name: `Remove ${secondName}` }).click();
  expect(await order(page)).not.toContain(second);
  await page.getByLabel("Add a widget").selectOption({ label: secondName });
  await arranger(page).getByRole("button", { name: "Add", exact: true }).click();
  const arranged = await order(page);
  expect(arranged.at(-1)).toBe(second);

  // Cancel keeps nothing; saving keeps it all.
  await arranger(page).getByRole("link", { name: "Cancel" }).click();
  await page.getByRole("link", { name: "Arrange widgets" }).click();
  await expect(arranger(page)).toBeVisible();
  expect(await order(page)).toEqual(start);
  // Again, quickly by keyboard, then saved.
  await page.getByRole("button", { name: `Move ${firstName}`, exact: true }).focus();
  await page.keyboard.press("ArrowDown");
  await page.getByRole("combobox", { name: `Width of ${firstName}` }).selectOption(other);
  const saved = await order(page);
  await page.getByRole("button", { name: "Save layout" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Arrange your Helpdesk dashboard" })).toHaveCount(0);
  await page.getByRole("link", { name: "Arrange widgets" }).click();
  await expect(arranger(page)).toBeVisible();
  expect(await order(page)).toEqual(saved);
  await expect(page.getByRole("combobox", { name: `Width of ${firstName}` })).toHaveValue(other);

  // Back to the standard layout for the other tests.
  await page.goto("/dashboard/customise");
  await page.getByRole("button", { name: "Back to the standard layout" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});
