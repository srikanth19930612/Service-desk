import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 425: the screen fixes. A saved dashboard layout says which widgets it does not show yet;
// the text size can follow the width of the screen; the request list fits a laptop without
// scrolling sideways; no text is under 12 px and no control on the request list under 24 px.
// The technician is this test's own, so their look and layout reach no other test.

const run = randomBytes(4).toString("hex");
const email = `e2e-p425-${run}${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;

const rootSize = (page: Page) => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
/** How far the page, and the request table inside its frame, stick out sideways (0: they fit). */
const sideways = (page: Page) =>
  page.evaluate(() => {
    const frame = document.querySelector("table.sd-cards")!.parentElement!;
    return [document.documentElement.scrollWidth - window.innerWidth, frame.scrollWidth - frame.clientWidth];
  });
/** Visible text set smaller than 12 px, as [size, tag, text]. Text inside drawings is sized by the drawing. */
const smallText = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("body *")]
      .filter((el) => !el.closest("svg") && el.checkVisibility() && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()))
      .map((el) => [parseFloat(getComputedStyle(el).fontSize), el.tagName, el.textContent!.trim().slice(0, 40)] as const)
      .filter(([size]) => size < 11.99),
  );
/** Visible controls of the page's main part smaller than 24 px either way, as [what, width, height]. A tick box counts with the label around it. */
const smallTargets = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main button, main summary, main select, main input[type=checkbox], main input[type=radio]")]
      .map((el) => (el instanceof HTMLInputElement ? (el.closest("label") ?? el) : el))
      .filter((el) => el.checkVisibility())
      .map((el) => {
        const r = el.getBoundingClientRect();
        return [`${el.tagName} ${el.getAttribute("aria-label") ?? el.querySelector("input")?.getAttribute("aria-label") ?? el.textContent!.trim().slice(0, 30)}`, Math.round(r.width * 10) / 10, Math.round(r.height * 10) / 10] as const;
      })
      .filter(([, w, h]) => w > 0 && h > 0 && (w < 23.9 || h < 23.9)),
  );

test("a saved dashboard names its new widgets, text follows the screen, and the request list fits a laptop", async ({ page }) => {
  test.setTimeout(240_000);
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p425", email], { encoding: "utf8", env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true });
  const made = JSON.parse(/P425 (\{.*\})/.exec(out)![1]) as { requester: string };
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page, email, password);

  // Their own layout was saved before two widgets existed: Home says so, once.
  await page.goto("/dashboard");
  const notice = page.locator("[data-new-widgets]");
  await expect(notice).toContainText("2 new widgets are available: Request inflow, Open requests by category.");
  await expect(page.getByRole("group", { name: "Request inflow" })).toHaveCount(0);
  await notice.getByRole("button", { name: "Add them" }).click();
  await expect(notice).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Request inflow" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Open requests by category" })).toBeVisible();
  // Taking one off again is their choice, not news: the notice stays away.
  await page.goto("/dashboard/customise");
  await page.getByRole("checkbox", { name: /^Request inflow/ }).uncheck();
  await page.getByRole("button", { name: "Save dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("group", { name: "Request inflow" })).toHaveCount(0);
  await expect(page.locator("[data-new-widgets]")).toHaveCount(0);
  expect(await smallText(page)).toEqual([]);

  // Automatic text size: Normal up to a 1920 px wide window, 20 px at 3840.
  await page.goto("/account");
  await page.getByLabel("Text size").selectOption({ label: "Automatic (grows on large screens)" });
  await page.getByRole("button", { name: "Save appearance" }).click();
  await expect(page.getByText("Appearance saved.")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-font", "auto");
  for (const [width, size] of [
    [1366, 16],
    [1920, 16],
    [2560, 17.33],
    [3840, 20],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    expect(Math.abs((await rootSize(page)) - size), `${width} px wide`).toBeLessThan(0.05);
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.getByLabel("Text size").selectOption({ label: "Normal" });
  await page.getByRole("button", { name: "Save appearance" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-font", "normal");

  // A request to list, with a subject as long as real ones.
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill(made.requester);
  await page.getByRole("option").filter({ hasText: made.requester }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(`E2E P425 ${run} The label printer at the despatch counter prints every second label blank`);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page).toHaveURL(/\/requests\/\d+/);

  // On a laptop the standard columns make room: nothing sticks out, Group and Created step aside.
  for (const [width, height] of [
    [1366, 768],
    [1280, 720],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto("/requests?view=all");
    await expect(page.getByRole("columnheader", { name: "Status" })).toBeVisible();
    await expect(page.getByRole("cell", { name: made.requester }).first()).toBeVisible();
    expect(await sideways(page), `${width} px wide`).toEqual([0, 0]);
    await expect(page.getByRole("columnheader", { name: "Group" })).toBeHidden();
    await expect(page.getByRole("columnheader", { name: "Created" })).toBeHidden();
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  expect(await smallText(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  // Columns a person chose stay as chosen, and a wide screen shows the standard ones in full.
  await page.goto("/requests?view=all&col=requester,group,created");
  await expect(page.getByRole("columnheader", { name: "Group" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Created" })).toBeVisible();
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/requests?view=all");
  await expect(page.getByRole("columnheader", { name: "Group" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Created" })).toBeVisible();
  // On a phone each row is a card and shows every column again.
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/requests?view=all");
  // Created is the last of the standard columns; its label on the card is drawn by the style sheet.
  const created = page.locator("table.sd-cards tbody tr").first().locator("td").last();
  await expect(created).toBeVisible();
  expect(await created.evaluate((td) => getComputedStyle(td, "::before").content)).toContain("Created");
});