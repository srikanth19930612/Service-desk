// Phase 158: the maintenance list's Template View (two-line rows) and the person's row colours
// (Row Color Settings): a colour per value of a field, a default colour, the columns it goes on
// and the opacity, on in the list and, by its own switch, in the Template View. Each test puts the
// colours back first and last, so the other specs see plain rows.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const shots = process.env.P158_SHOTS;

async function openEditor(page: Page) {
  await page.locator('summary[aria-label="Row colours"]').click();
  await page.getByRole("button", { name: "Edit row colours" }).click();
  return page.getByRole("dialog", { name: "Row colours" });
}

async function resetColours(page: Page, module: string) {
  await page.goto(`/maintenance?module=${module}`);
  const dialog = await openEditor(page);
  await dialog.getByRole("button", { name: "Reset" }).click();
  await expect(dialog.getByText("Row colours reset.")).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
}

async function addSchedule(page: Page, name: string, priority?: string) {
  await page.goto("/maintenance?new=1");
  await page.getByLabel("Schedule name").fill(name);
  await page.getByLabel("Subject of each record").fill(`${name} run`);
  await page.getByLabel("First run").fill("2030-01-07T09:00");
  if (priority) await page.getByLabel("Priority", { exact: true }).selectOption({ label: priority });
  await page.getByRole("button", { name: "Add schedule" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return (await page.getByText(/^RQM-\d+$/).first().textContent())!;
}

const bg = (cell: ReturnType<Page["locator"]>) => cell.evaluate((el) => getComputedStyle(el).backgroundColor);

test("the Template View shows each schedule on two lines, with its module's facts", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const name = `E2E P158 Template ${Date.now().toString(36)}`;
  const ref = await addSchedule(page, name);

  await page.goto("/maintenance?module=requests");
  await page.getByRole("link", { name: "Template View" }).click();
  await expect(page).toHaveURL(/layout=template/);
  for (const h of ["Subject", "Schedule Type", "Next Schedule", "Maintenance State"]) await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Created Time" })).toHaveCount(0);
  // The Template View keeps its own columns, so it has no column chooser.
  await expect(page.locator('summary[aria-label="Columns"]')).toHaveCount(0);
  const row = page.locator(`tr[data-row="${ref}"]`);
  await expect(row).toContainText(ref);
  await expect(row.locator("[data-facts]")).toContainText("Created Time :");
  await expect(row.locator("[data-facts]")).toContainText("Requester Name :");
  await expect(row).toContainText("Active");
  if (shots) await page.screenshot({ path: `${shots}/p158-template.png` });

  // The filters keep the layout.
  await page.getByRole("combobox", { name: "State" }).selectOption({ label: "Active" });
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/state=active/);
  await expect(page).toHaveURL(/layout=template/);
  await expect(page.getByRole("columnheader", { name: "Schedule Type" })).toBeVisible();
  await expect(row).toContainText(ref);

  // Changes have the reference's own headings there.
  await page.goto("/maintenance?module=changes&layout=template");
  await expect(page.getByRole("columnheader", { name: "State", exact: true })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Title", exact: true })).toBeVisible();

  // Back to the List View.
  await page.goto("/maintenance?module=requests&layout=template");
  await page.getByRole("link", { name: "List View" }).click();
  await expect(page.getByRole("columnheader", { name: "Created Time" })).toBeVisible();

  await row.getByRole("checkbox", { name: `Select ${ref}` }).check();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row).toHaveCount(0);
});

test("a person colours the maintenance rows by priority, on the columns and in the views they choose", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await resetColours(page, "requests");
  const stamp = Date.now().toString(36);
  const high = await addSchedule(page, `E2E P158 High ${stamp}`, "High");
  const plain = await addSchedule(page, `E2E P158 Plain ${stamp}`);

  await page.goto("/maintenance?module=requests");
  const highRow = page.locator(`tr[data-row="${high}"]`);
  const plainRow = page.locator(`tr[data-row="${plain}"]`);
  // Off until set: no colour anywhere.
  expect(await bg(highRow.locator("td").nth(3))).toBe("rgba(0, 0, 0, 0)");

  const dialog = await openEditor(page);
  await dialog.getByRole("combobox", { name: "Row colour based on" }).selectOption({ label: "Priority" });
  await dialog.getByRole("button", { name: "Add colour" }).click();
  await dialog.getByRole("combobox", { name: "Value 1" }).selectOption({ label: "High" });
  await dialog.getByLabel("Colour for value 1").fill("#ff0000");
  await dialog.getByRole("checkbox", { name: "Default colour" }).check();
  await dialog.getByLabel("Default colour value").fill("#00ff00");
  await dialog.getByRole("checkbox", { name: "Subject", exact: true }).check();
  await dialog.getByRole("checkbox", { name: "Maintenance State", exact: true }).check();
  await dialog.getByLabel("Opacity (%)").fill("40");
  // The preview shows it before it is saved.
  expect(await bg(dialog.locator("[data-preview] tbody tr").first().locator("td").nth(1))).toBe("rgba(255, 0, 0, 0.4)");
  if (shots) await page.screenshot({ path: `${shots}/p158-editor.png` });
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Row colours saved.")).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();

  // The value's colour on High, the default colour on the rest, on the two columns only.
  const subject = (row: typeof highRow) => row.locator("td").nth(3);
  await expect.poll(() => bg(subject(highRow))).toBe("rgba(255, 0, 0, 0.4)");
  expect(await bg(subject(plainRow))).toBe("rgba(0, 255, 0, 0.4)");
  expect(await bg(highRow.locator("td").nth(2))).toBe("rgba(0, 0, 0, 0)");
  const stateIndex = await page.getByRole("columnheader").evaluateAll((ths) => ths.findIndex((th) => th.textContent?.trim() === "Maintenance State"));
  expect(await bg(highRow.locator("td").nth(stateIndex))).toBe("rgba(255, 0, 0, 0.4)");
  if (shots) await page.screenshot({ path: `${shots}/p158-list.png` });

  // Kept for the person: the menu says what is set.
  await page.reload();
  await page.locator('summary[aria-label="Row colours"]').click();
  const menu = page.locator('details[data-menu="row-colours"]');
  await expect(menu).toContainText("Priority");
  await expect(menu).toContainText("Subject, Maintenance State");
  await expect(menu).toContainText("40%");

  // The Template View has its own switch, off at first.
  await page.goto("/maintenance?module=requests&layout=template");
  const main = (row: typeof highRow) => row.locator("td").nth(2);
  expect(await bg(main(highRow))).toBe("rgba(0, 0, 0, 0)");
  await page.locator('summary[aria-label="Row colours"]').click();
  await page.getByRole("switch", { name: "Row colours in Template View" }).click();
  await expect(page.getByRole("switch", { name: "Row colours in Template View" })).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => bg(main(highRow))).toBe("rgba(255, 0, 0, 0.4)");
  expect(await bg(main(plainRow))).toBe("rgba(0, 255, 0, 0.4)");
  if (shots) await page.screenshot({ path: `${shots}/p158-template-colours.png` });

  // Turning row colours off turns both off.
  await page.getByRole("switch", { name: "Row colours", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Row colours", exact: true })).toHaveAttribute("aria-checked", "false");
  await expect.poll(() => bg(main(highRow))).toBe("rgba(0, 0, 0, 0)");
  await expect(page.getByRole("switch", { name: "Row colours in Template View" })).toBeDisabled();

  // Each module has its own: changes are coloured by change type.
  await page.goto("/maintenance?module=changes");
  const changes = await openEditor(page);
  await expect(changes.getByRole("combobox", { name: "Row colour based on" })).toHaveValue("changeType");
  await changes.getByRole("button", { name: "Close" }).click();

  await resetColours(page, "requests");
  for (const ref of [high, plain]) await page.locator(`tr[data-row="${ref}"]`).getByRole("checkbox", { name: `Select ${ref}` }).check();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(highRow).toHaveCount(0);
});
