// Phase 530 (in place of the ticket of Phase 446): the pages before the desk are one white card on
// dark grey, with the logo at the top. The card looks the same in the light and the dark theme.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const SHOTS = process.env.P530_SHOTS;

/** A logo made for paper: a red band and a navy one, on nothing. */
const paperLogo = async (page: Page) =>
  Buffer.from(
    (
      await page.evaluate(() => {
        const c = Object.assign(document.createElement("canvas"), { width: 160, height: 160 });
        const g = c.getContext("2d")!;
        g.lineWidth = 26;
        for (const [colour, x] of [["#e30613", 50], ["#1b1464", 105]] as const) {
          g.strokeStyle = colour;
          g.beginPath();
          g.moveTo(x - 25, 10);
          g.bezierCurveTo(x - 25, 70, x + 25, 80, x + 25, 150);
          g.stroke();
        }
        return c.toDataURL("image/png").split(",")[1];
      })
    ),
    "base64",
  );

/** How light a colour is, 0 to 1, from what the browser draws. */
const lightness = (page: Page, selector: string, of: "backgroundColor" | "color" = "backgroundColor") =>
  page.locator(selector).first().evaluate((el, of) => {
    const g = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
    g.fillStyle = getComputedStyle(el)[of];
    g.fillRect(0, 0, 1, 1);
    const [r, gr, b] = g.getImageData(0, 0, 1, 1).data;
    return (r + gr + b) / 765;
  }, of);
const look = (page: Page, theme: string) =>
  page.evaluate((t) => {
    document.documentElement.dataset.theme = t;
    document.documentElement.dataset.accent = "teal";
  }, theme);

test("the card is white on dark grey in both themes, shows the logo and fits every screen", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const microsoft = page.locator("form").filter({ has: page.getByLabel("Directory (tenant) ID") });
  const offer = async (on: boolean) => {
    await page.goto("/admin/sign-in");
    await page.getByLabel(/Offer .Sign in with Microsoft./).setChecked(on);
    if (on) {
      await page.getByLabel("Directory (tenant) ID").fill("0e0e0e0e-1111-2222-3333-444444444444");
      await page.getByLabel("Application (client) ID").fill("c2c2c2c2-aaaa-bbbb-cccc-dddddddddddd");
      await page.getByLabel("Client secret").fill("e2e-not-a-real-secret");
    }
    await microsoft.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Sign-in settings saved.")).toBeVisible();
  };
  const instance = async (fill: () => Promise<void>) => {
    await page.goto("/admin/instance");
    await fill();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Instance settings saved.")).toBeVisible();
  };
  try {
    await offer(true);
    const buffer = await paperLogo(page);
    await instance(() => page.getByLabel("Logo", { exact: true }).setInputFiles({ name: "logo.png", mimeType: "image/png", buffer }));

    const visitor = await (await browser.newContext()).newPage();
    for (const theme of ["light", "dark"]) {
      for (const [width, height] of [[1440, 900], [820, 1100], [375, 720]]) {
        await visitor.setViewportSize({ width, height });
        await visitor.goto("/login");
        await look(visitor, theme);
        await expect(visitor.locator(".sign-in-card img")).toBeVisible();
        // The logo comes with the page, not after it.
        await expect(visitor.locator(".sign-in-card img")).toHaveAttribute("loading", "eager");
        await expect(visitor.getByRole("heading", { level: 1, name: /^Sign in to / })).toBeVisible();
        await expect(visitor.getByRole("link", { name: "Sign in with Microsoft" })).toBeInViewport({ ratio: 1 });
        await expect(visitor.getByRole("button", { name: "Sign in", exact: true })).toBeInViewport({ ratio: 1 });
        expect(await visitor.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${theme} ${width}px`).toBeLessThanOrEqual(0);
        expect(await lightness(visitor, ".sign-in-page"), `page, ${theme}`).toBeLessThan(0.3);
        for (const white of [".sign-in-card", "#email", "#password"]) expect(await lightness(visitor, white), `${white}, ${theme}`).toBeGreaterThan(0.98);
        for (const dark of [".sign-in-card h1", ".sign-in-card label", ".sign-in-card a", "#email"]) expect(await lightness(visitor, dark, "color"), `${dark}, ${theme}`).toBeLessThan(0.45);
        if (SHOTS) await visitor.screenshot({ path: `${SHOTS}/p530-${theme}-${width}.png` });
      }
    }
    await visitor.setViewportSize({ width: 1440, height: 900 });
    for (const path of ["forgot-password", "reset-password"]) {
      await visitor.goto(`/${path}`);
      await look(visitor, "dark");
      await expect(visitor.locator(".sign-in-card img")).toBeVisible();
      expect(await lightness(visitor, ".sign-in-card")).toBeGreaterThan(0.98);
      expect(await lightness(visitor, ".sign-in-card h1", "color")).toBeLessThan(0.45);
      if (SHOTS) await visitor.screenshot({ path: `${SHOTS}/p530-${path}.png` });
    }

    // The password can be read back before it is sent, and is hidden to begin with.
    await visitor.goto("/login");
    const password = visitor.getByLabel("Password");
    await password.fill("not-my-password");
    await expect(password).toHaveAttribute("type", "password");
    await visitor.getByRole("button", { name: "Show" }).click();
    await expect(password).toHaveAttribute("type", "text");
    await expect(password).toHaveValue("not-my-password");
    await visitor.getByRole("button", { name: "Hide" }).click();
    await expect(password).toHaveAttribute("type", "password");
    await visitor.getByLabel("Email").fill("nobody@e2e.test");
    await visitor.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(visitor.getByText("Incorrect email or password.")).toBeVisible();
    if (SHOTS) await visitor.screenshot({ path: `${SHOTS}/p530-error.png` });
    await visitor.context().close();
  } finally {
    await offer(false);
    await instance(async () => {
      const remove = page.getByLabel("Remove the logo");
      if (await remove.count()) await remove.check();
    });
  }
});
