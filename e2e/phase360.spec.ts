// Phase 360: a profile picture. A person uploads, replaces and removes their own in My account; the
// header's account menu shows it in place of their initials, in the portal and in the console; other
// signed-in people see it beside the person's comments; nobody signed out gets it; an administrator
// can take it away from the person's page in Setup.
// The two fixture people are left without a picture when the file ends, pass or fail: their rows
// are deleted after the run, and a picture left behind would stay in storage with no owner.
import zlib from "node:zlib";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asRequester = (page: Page) => signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);

const shot = async (page: Page, name: string) => {
  if (process.env.P360_SHOTS) await page.screenshot({ path: `${process.env.P360_SHOTS}/p360-${name}.png` });
};

/** A real PNG of one colour, so the browser draws it and the test can read the colour back. */
function png(width: number, height: number, [r, g, b]: [number, number, number]) {
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3).map((_, i) => [r, g, b][i % 3])]);
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits a channel, RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
const RED: [number, number, number] = [220, 20, 20];
const BLUE: [number, number, number] = [20, 40, 220];
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><script>alert(1)</script><rect width="64" height="64" fill="red"/></svg>');

/** The round frame in the header's account menu button. */
const headerAvatar = (page: Page) => page.getByLabel("Account menu").locator("[data-avatar]");

/** Chooses a file in My account's picture box and sends it. */
async function sendPicture(page: Page, file: { name: string; mimeType: string; buffer: Buffer }) {
  await page.locator("#profile-picture-file").setInputFiles(file);
  await page.getByRole("button", { name: /^(Upload|Replace) picture$/ }).click();
}

/** The colour the picture in a frame is drawn in, once it has loaded. */
async function colourOf(frame: Locator) {
  const img = frame.locator("img");
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => (el.complete ? el.naturalWidth : 0)), { timeout: 15_000 }).toBeGreaterThan(0);
  return img.evaluate((el: HTMLImageElement) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const g = canvas.getContext("2d")!;
    g.drawImage(el, 0, 0, 1, 1);
    return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
  });
}

/** Removes the signed-in person's picture in My account, when they have one. */
async function removeOwnPicture(page: Page) {
  await page.goto("/account");
  const remove = page.getByRole("button", { name: "Remove picture" });
  await expect(page.getByRole("heading", { name: "Profile picture" })).toBeVisible();
  if (!(await remove.count())) return;
  page.once("dialog", (d) => d.accept());
  await remove.click();
  await expect(remove).toHaveCount(0);
}

async function clear(browser: Browser, as: (page: Page) => Promise<void>) {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await as(page);
    await removeOwnPicture(page);
  } finally {
    await context.close();
  }
}

test.afterAll(async ({ browser }) => {
  await clear(browser, asRequester);
  await clear(browser, asAdmin);
});

test("a requester uploads, replaces and removes their picture, and the header shows it", async ({ page, browser, baseURL }) => {
  test.setTimeout(240_000);
  await asRequester(page);
  await removeOwnPicture(page);

  // Nothing yet: initials, as before.
  await expect(headerAvatar(page)).toHaveAttribute("data-avatar", "initials");
  await expect(headerAvatar(page).locator("img")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove picture" })).toHaveCount(0);

  // An SVG called .png and stated as a PNG is refused in plain words; nothing changes.
  await sendPicture(page, { name: "me.png", mimeType: "image/png", buffer: SVG });
  await expect(page.getByRole("alert").filter({ hasText: "Use a PNG, JPEG or WebP picture." })).toBeVisible({ timeout: 60_000 });
  await expect(headerAvatar(page)).toHaveAttribute("data-avatar", "initials");

  // A real PNG (wider than tall): saved, and the header shows it at once.
  await sendPicture(page, { name: "holiday photo.png", mimeType: "image/png", buffer: png(64, 32, RED) });
  await expect(page.getByText("Profile picture saved.")).toBeVisible({ timeout: 60_000 });
  await expect(headerAvatar(page)).toHaveAttribute("data-avatar", "picture");
  const first = (await headerAvatar(page).locator("img").getAttribute("src"))!;
  expect(first).toMatch(/^\/avatars\/[a-z0-9]+\?v=[0-9a-f]{16}$/);
  expect(first).not.toContain("holiday");
  expect(await colourOf(headerAvatar(page))).toEqual(RED);
  await shot(page, "account-requester");

  // A round frame of a fixed size; the picture fills it and is cropped, not stretched.
  const box = await headerAvatar(page).evaluate((el) => {
    const frame = getComputedStyle(el);
    const img = el.querySelector("img")!;
    const r = el.getBoundingClientRect();
    const i = img.getBoundingClientRect();
    return { w: r.width, h: r.height, radius: parseFloat(frame.borderTopLeftRadius), overflow: frame.overflow, fit: getComputedStyle(img).objectFit, iw: i.width, ih: i.height };
  });
  expect(box.w).toBeGreaterThan(20);
  expect(box.h).toBe(box.w);
  expect(box.radius).toBeGreaterThanOrEqual(box.w / 2);
  expect(box.overflow).toBe("hidden");
  expect(box.fit).toBe("cover");
  expect([box.iw, box.ih]).toEqual([box.w, box.h]);

  // Served as the checked type, shown in place under a fixed name, never sniffed, and kept only by this browser.
  const served = await page.request.get(first);
  expect(served.status()).toBe(200);
  expect(served.headers()["content-type"]).toBe("image/png");
  expect(served.headers()["x-content-type-options"]).toBe("nosniff");
  expect(served.headers()["content-disposition"]).toBe('inline; filename="profile-picture.png"');
  expect(served.headers()["cache-control"]).toBe("private, max-age=86400, immutable");
  // The picture's own policy, not the pages': nothing loads and nothing runs if it is opened by itself.
  expect(served.headers()["content-security-policy"]).toBe("default-src 'none'; sandbox");

  // On the portal's other pages too, and in the open menu.
  await page.goto("/portal");
  await expect(headerAvatar(page)).toHaveAttribute("data-avatar", "picture");
  expect(await colourOf(headerAvatar(page))).toEqual(RED);
  await page.getByLabel("Account menu").click();
  await expect(page.locator('details[data-menu="account"] [data-avatar="picture"]')).toHaveCount(2);
  await shot(page, "portal-header");

  // Nobody signed out gets it: no cookie is sent to the sign-in page, a cookie that is no session gets 401.
  const anonymous = await browser.newContext();
  const noCookie = await anonymous.request.get(first, { maxRedirects: 0 });
  expect(noCookie.status()).toBe(307);
  expect(noCookie.headers()["location"]).toContain("/login");
  await anonymous.addCookies([{ name: "sd_session", value: "not-a-session", url: baseURL! }]);
  const badCookie = await anonymous.request.get(first, { maxRedirects: 0 });
  expect(badCookie.status()).toBe(401);
  expect(badCookie.headers()["content-security-policy"]).toBe("default-src 'none'; sandbox");
  expect(badCookie.headers()["content-type"] ?? "").not.toContain("image");
  await anonymous.close();

  // Replaced: a new address, and the new picture shows without a reload of anything else.
  await page.goto("/account");
  await sendPicture(page, { name: "me.png", mimeType: "image/png", buffer: png(40, 40, BLUE) });
  await expect(page.getByText("Profile picture saved.")).toBeVisible({ timeout: 60_000 });
  await expect(headerAvatar(page).locator("img")).not.toHaveAttribute("src", first);
  const second = (await headerAvatar(page).locator("img").getAttribute("src"))!;
  expect(await colourOf(headerAvatar(page))).toEqual(BLUE);
  // The old address is no longer one a browser may keep.
  expect((await page.request.get(first)).headers()["cache-control"]).toBe("private, no-cache");

  // Removed: initials again, and the picture's address answers 404.
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Remove picture" }).click();
  await expect(headerAvatar(page)).toHaveAttribute("data-avatar", "initials");
  await expect(page.getByRole("button", { name: "Remove picture" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Upload picture" })).toBeVisible();
  expect((await page.request.get(second)).status()).toBe(404);
  // A person who never had one, and a made-up person, answer 404 too.
  expect((await page.request.get("/avatars/no-such-person")).status()).toBe(404);
});

test("others see the picture beside the person's comment, and an administrator takes it away", async ({ page, browser }) => {
  test.setTimeout(300_000);
  // A title of this run's own: a retry must not find the first attempt's announcement.
  const title = `E2E P360 Canteen hours ${Date.now()}`;
  const comment = `Is breakfast still served? ${Date.now()}`;
  await asAdmin(page);
  await page.goto("/admin/announcements/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Message").fill("The canteen opens at 08:00 from Monday.");
  await page.getByLabel("Public", { exact: true }).check();
  // The editor is slow to wake: press Save until the list opens.
  await expect(async () => {
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/admin\/announcements$/, { timeout: 5_000 });
  }).toPass({ timeout: 60_000 });

  // The requester sets a picture and comments on the announcement.
  const ctx = await browser.newContext();
  const requester = await ctx.newPage();
  await asRequester(requester);
  await requester.goto("/account");
  await sendPicture(requester, { name: "me.png", mimeType: "image/png", buffer: png(48, 48, RED) });
  await expect(requester.getByText("Profile picture saved.")).toBeVisible({ timeout: 60_000 });
  const src = (await headerAvatar(requester).locator("img").getAttribute("src"))!;
  const requesterId = /^\/avatars\/([^?]+)/.exec(src)![1];
  await requester.goto("/portal/announcements");
  await requester.getByRole("link", { name: title }).click();
  await requester.getByRole("textbox", { name: "Comment" }).fill(comment);
  await requester.getByRole("button", { name: "Add comment" }).click();
  const own = requester.getByRole("listitem").filter({ hasText: comment }).first();
  await expect(own).toBeVisible({ timeout: 60_000 });
  await expect(own.locator("[data-avatar]").first()).toHaveAttribute("data-avatar", "picture");
  expect(await colourOf(own.locator("[data-avatar]").first())).toEqual(RED);
  await shot(requester, "portal-comment");

  // The administrator, another signed-in person, sees it beside the comment in the console,
  // and their own header still shows initials.
  await page.goto("/announcements");
  await page.getByRole("link", { name: title }).click();
  const seen = page.getByRole("listitem").filter({ hasText: comment }).first();
  await expect(seen).toBeVisible({ timeout: 60_000 });
  await expect(seen.locator("[data-avatar]").first().locator("img")).toHaveAttribute("src", src);
  expect(await colourOf(seen.locator("[data-avatar]").first())).toEqual(RED);
  await expect(headerAvatar(page)).toHaveAttribute("data-avatar", "initials");

  // The console's header shows the administrator's own picture once they set one.
  await page.goto("/account");
  await sendPicture(page, { name: "admin.png", mimeType: "image/png", buffer: png(32, 64, BLUE) });
  await expect(page.getByText("Profile picture saved.")).toBeVisible({ timeout: 60_000 });
  await page.goto("/requests");
  await expect(headerAvatar(page)).toHaveAttribute("data-avatar", "picture");
  expect(await colourOf(headerAvatar(page))).toEqual(BLUE);
  await shot(page, "console-header");

  // Setup: the requester's page shows their picture with a button to take it away.
  await page.goto(`/admin/users/${requesterId}`);
  const panel = page.getByRole("region", { name: "Profile picture" });
  await expect(panel.locator("[data-avatar] img")).toHaveAttribute("src", src);
  await shot(page, "admin-user");
  page.once("dialog", (d) => d.accept());
  await panel.getByRole("button", { name: "Remove profile picture" }).click();
  await expect(panel).toHaveCount(0, { timeout: 60_000 });
  // The administrator's own picture is untouched.
  await expect(headerAvatar(page)).toHaveAttribute("data-avatar", "picture");

  // For the requester: initials again in the header and beside the comment, and the old address is gone.
  await requester.reload();
  await expect(headerAvatar(requester)).toHaveAttribute("data-avatar", "initials");
  await expect(requester.getByRole("listitem").filter({ hasText: comment }).first().locator("[data-avatar]").first()).toHaveAttribute("data-avatar", "initials");
  expect((await requester.request.get(src)).status()).toBe(404);
  // A requester has no way to that action: the page in Setup is not theirs to open.
  const refused = await requester.request.get(`/admin/users/${requesterId}`, { maxRedirects: 0 });
  expect(refused.status()).not.toBe(200);
  await ctx.close();
});
