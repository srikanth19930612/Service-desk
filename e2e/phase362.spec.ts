// Phase 362: the portal's service catalog as panels, cards or a list. A requester opens the catalog
// in the layout it always had (List), finds a template made for this run, switches to Card and to
// Panel with the view control (mouse and keyboard) and finds it in each with a link to its form;
// the category and search they are on stay; the last layout is there after a reload and in another
// browser, and is nobody else's. A template hidden from the requester is in none of the three.
// The records are named per run; the database task removes them again.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

type Made = {
  open: { id: string; name: string; description: string };
  hidden: { id: string; name: string };
  gadgets: { id: string; name: string; description: string };
  secret: { id: string; name: string };
};

/** Runs the p362 database task and returns what it printed after "P362 ". */
function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p362", ...args], { encoding: "utf8", shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P362 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

const shot = async (page: Page, name: string) => {
  if (process.env.P362_SHOTS) await page.screenshot({ path: `${process.env.P362_SHOTS}/p362-${name}.png`, fullPage: true });
};

const LAYOUTS = ["Panel", "Card", "List"] as const;
type Layout = (typeof LAYOUTS)[number];
const control = (page: Page) => page.getByRole("group", { name: "Layout" });
const button = (page: Page, layout: Layout) => control(page).getByRole("button", { name: layout, exact: true });
const drawn = (page: Page, layout: Layout) => page.locator(`[data-catalog-view="${layout.toLowerCase()}"]`);

/** The control says which layout is current, and only that layout is drawn. */
async function expectLayout(page: Page, layout: Layout) {
  await expect(drawn(page, layout)).toBeVisible({ timeout: 30_000 });
  for (const l of LAYOUTS) {
    await expect(button(page, l)).toHaveAttribute("aria-pressed", String(l === layout));
    if (l !== layout) await expect(drawn(page, l)).toHaveCount(0);
  }
}

/** Presses a layout's button with the mouse; the click is repeated until the page has taken it (a first save compiles the action). */
async function press(page: Page, layout: Layout) {
  await expect(async () => {
    if ((await button(page, layout).getAttribute("aria-pressed")) !== "true") await button(page, layout).click();
    await expect(button(page, layout)).toHaveAttribute("aria-pressed", "true", { timeout: 10_000 });
  }).toPass({ timeout: 60_000 });
}

/** The same, on a page that has services to draw. */
async function pick(page: Page, layout: Layout) {
  await press(page, layout);
  await expectLayout(page, layout);
}

test("a requester sees the catalog as a list, as cards and as panels, and a hidden template in none", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const made = task<Made>("make", Date.now().toString(36));
  const { open, hidden, gadgets, secret } = made;
  const formUrl = new RegExp(`/portal/new/${open.id}$`);
  const openLink = (p: Page) => p.getByRole("link", { name: open.name, exact: true });
  /** Wherever a hidden template or its category could show: a link, any text, a tree node, a panel. */
  const expectHiddenAbsent = async (p: Page) => {
    await expect(p.getByRole("link", { name: hidden.name })).toHaveCount(0);
    await expect(p.getByText(hidden.name)).toHaveCount(0);
    await expect(p.getByText(secret.name)).toHaveCount(0);
    await expect(p.locator(`a[href*="${hidden.id}"]`)).toHaveCount(0);
  };

  try {
    await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await page.goto("/portal/catalog");

    // The default: the rows the catalog always had, with List pressed.
    await expectLayout(page, "List");
    const row = drawn(page, "List").getByRole("listitem").filter({ has: openLink(page) });
    await expect(openLink(page)).toHaveAttribute("href", `/portal/new/${open.id}`);
    await expect(row.getByText(gadgets.name)).toBeVisible();
    await expect(row.getByText(open.description)).toBeVisible();
    await expectHiddenAbsent(page);
    await shot(page, "1-list");
    // The template's cost shows in a layout only when the portal shows costs, as before.
    const COST = /12\.50.* per month/;
    for (const costs of ["off", "on"] as const) {
      task("costs", costs);
      for (const layout of LAYOUTS) {
        await page.goto(`/portal/catalog?q=${encodeURIComponent(open.name)}`);
        await pick(page, layout);
        const item = layout === "Panel" ? drawn(page, layout).getByRole("region") : drawn(page, layout).getByRole("listitem");
        await expect(item).toHaveCount(1);
        await expect(item.getByText("Cost :", { exact: true })).toHaveCount(costs === "on" ? 1 : 0);
        await expect(item.getByText(COST)).toHaveCount(costs === "on" ? 1 : 0);
        if (costs === "on") await shot(page, `1-cost-${layout.toLowerCase()}`);
      }
    }
    await page.goto("/portal/catalog");
    await pick(page, "List");

    // Card: one card for the template, its name the one link, with its category and description.
    await pick(page, "Card");
    const card = drawn(page, "Card").getByRole("listitem").filter({ has: openLink(page) });
    await expect(card).toHaveCount(1);
    await expect(card.getByRole("link")).toHaveCount(1);
    await expect(openLink(page)).toHaveAttribute("href", `/portal/new/${open.id}`);
    await expect(card.getByText(gadgets.name)).toBeVisible();
    await expect(card.getByText(open.description)).toBeVisible();
    await expectHiddenAbsent(page);
    await shot(page, "2-card");
    // The whole card opens the form (the link covers it).
    await card.click({ position: { x: 12, y: 12 } });
    await expect(page).toHaveURL(formUrl, { timeout: 30_000 });
    await expect(page.getByRole("heading", { level: 1, name: open.name })).toBeVisible();
    await page.goto("/portal/catalog");
    await expectLayout(page, "Card");

    // The search and the category stay on when the layout changes, and narrow every layout.
    await page.goto(`/portal/catalog?q=${encodeURIComponent(open.name)}`);
    await expectLayout(page, "Card");
    await expect(drawn(page, "Card").getByRole("listitem")).toHaveCount(1);
    await pick(page, "Panel");
    expect(new URL(page.url()).searchParams.get("q")).toBe(open.name);
    await expect(drawn(page, "Panel").getByRole("region")).toHaveCount(1);
    await expect(drawn(page, "Panel").getByRole("link")).toHaveCount(1);
    // No search finds the hidden template, in any layout.
    for (const layout of LAYOUTS) {
      await page.goto(`/portal/catalog?q=${encodeURIComponent(hidden.name)}`);
      await press(page, layout);
      await expect(page.getByText("No services match your search.")).toBeVisible();
      await expect(page.locator("[data-catalog-view]")).toHaveCount(0);
      await expect(page.locator(`a[href*="${hidden.id}"]`)).toHaveCount(0);
      // Nor does its category's own address: a category outside the person's tree shows all services.
      await page.goto(`/portal/catalog?category=${encodeURIComponent(secret.id)}`);
      await expect(page.getByRole("heading", { level: 1, name: "All services" })).toBeVisible();
      await expectLayout(page, layout);
      await expectHiddenAbsent(page);
    }

    // Panel: the category is a panel named by a heading, holding the template's link.
    await page.goto("/portal/catalog");
    await pick(page, "Panel");
    const panel = drawn(page, "Panel").getByRole("region", { name: new RegExp(`^${gadgets.name}`) });
    await expect(panel.getByRole("heading", { level: 2, name: new RegExp(`^${gadgets.name}`) })).toBeVisible();
    await expect(panel.getByText(gadgets.description)).toBeVisible();
    await expect(panel.getByRole("link")).toHaveCount(1);
    await expect(panel.getByRole("link", { name: open.name, exact: true })).toHaveAttribute("href", `/portal/new/${open.id}`);
    await expect(panel.getByText(open.description)).toBeVisible();
    await expect(drawn(page, "Panel").getByRole("region", { name: new RegExp(secret.name) })).toHaveCount(0);
    await expectHiddenAbsent(page);
    await shot(page, "3-panel");
    // In a category of the tree the panels are that one panel.
    await page.getByRole("navigation", { name: "Service categories" }).getByRole("link", { name: new RegExp(`^${gadgets.name}`) }).last().click();
    await expect(page).toHaveURL(/category=/);
    await expectLayout(page, "Panel");
    await expect(page.getByRole("heading", { level: 1, name: gadgets.name })).toBeVisible();
    await expect(drawn(page, "Panel").getByRole("region")).toHaveCount(1);
    await shot(page, "4-panel-category");
    await panel.getByRole("link", { name: open.name, exact: true }).click();
    await expect(page).toHaveURL(formUrl, { timeout: 30_000 });

    // By keyboard: the buttons take focus and Enter or Space picks one.
    await page.goto("/portal/catalog");
    await expectLayout(page, "Panel");
    await button(page, "List").focus();
    await expect(button(page, "List")).toBeFocused();
    await page.keyboard.press("Enter");
    await expectLayout(page, "List");
    await expect(openLink(page)).toBeVisible();
    await page.keyboard.press("Shift+Tab");
    await expect(button(page, "Card")).toBeFocused();
    await page.keyboard.press("Space");
    await expectLayout(page, "Card");
    // The form of the List's row opens too.
    await pick(page, "List");
    await openLink(page).click();
    await expect(page).toHaveURL(formUrl, { timeout: 30_000 });

    // The last layout is kept: after a reload, and in another browser (another device).
    await page.goto("/portal/catalog");
    await pick(page, "Card");
    await page.reload();
    await expectLayout(page, "Card");
    await expect(openLink(page)).toBeVisible();
    const elsewhere = await browser.newContext({ viewport: { width: 390, height: 800 } });
    try {
      const phone = await elsewhere.newPage();
      await signIn(phone, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
      await phone.goto("/portal/catalog");
      await expectLayout(phone, "Card");
      // On a phone the control and the cards stay inside the screen.
      const box = (await control(phone).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      expect(await phone.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      await shot(phone, "5-card-phone");
      await pick(phone, "Panel");
      expect(await phone.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      await shot(phone, "6-panel-phone");
    } finally {
      await elsewhere.close();
    }
    // What the phone chose is what this browser gets next.
    await page.reload();
    await expectLayout(page, "Panel");

    // Another person's catalog is still the list.
    const other = await browser.newContext();
    try {
      const admin = await other.newPage();
      await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
      await admin.goto("/portal/catalog");
      await expectLayout(admin, "List");
    } finally {
      await other.close();
    }
  } finally {
    task("off");
  }
});
