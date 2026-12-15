// Admin guide: portal, knowledge, announcements, notifications, mail and sign-in settings.
// Mail server fields are filled with placeholders for the picture and never saved or tested.
import { test } from "@playwright/test";
import { pageAs, shot } from "../helpers";
import { content, firstRows, GUIDE, open, part } from "./lib";

test("portal, knowledge and announcements", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "admin");
  try {
    await open(page, "/admin/portal-settings");
    // The form is long: the picture shows its first options, as the window shows them.
    await shot(page, GUIDE, "portal-settings");

    await open(page, "/admin/announcements");
    await part(page, "announcements", content(page));

    await open(page, "/admin/solution-settings");
    await part(page, "solution-settings", content(page));
  } finally {
    await context.close();
  }
});

test("notifications and mail", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "admin");
  try {
    await open(page, "/admin/notifications");
    await firstRows(page, 10);
    await part(page, "notifications-list", page.locator("main table").first(), { width: 1640 });
    await page.locator("main").getByRole("link", { name: "Request received", exact: true }).first().click();
    await page.waitForURL(/\/admin\/notifications\/.+/);
    await open(page, page.url());
    await part(page, "notification-edit", content(page), { width: 1640 });

    await open(page, "/admin/mail-server");
    const outgoing = page.locator('section[aria-labelledby="outgoing-title"]');
    const kind = outgoing.getByLabel("Server type");
    if (await kind.count()) {
      const options = await kind.locator("option").allTextContents();
      const server = options.find((o) => /server|smtp/i.test(o));
      if (server) await kind.selectOption({ label: server });
    }
    await outgoing.getByLabel("Server name or IP address").fill("smtp.contoso.example");
    await outgoing.getByLabel("Port").fill("587");
    const security = outgoing.getByLabel("Security");
    const secure = (await security.locator("option").allTextContents()).find((o) => /starttls/i.test(o));
    if (secure) await security.selectOption({ label: secure });
    await outgoing.getByLabel("User name").fill("helpdesk@contoso.example");
    await outgoing.getByLabel("Email address").fill("helpdesk@contoso.example");
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await part(page, "mail-server-outgoing", outgoing);
  } finally {
    await context.close();
  }
});

test("sign-in and security", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "admin");
  try {
    await open(page, "/admin/two-factor");
    await part(page, "two-factor", content(page));

    await open(page, "/admin/sign-in");
    // The status card and the sign-in form; the user sync section below them is left out of the picture.
    await page.getByRole("heading", { name: "Sync users from Entra" }).evaluate((h) => {
      for (let n: Element | null = h; n; n = n.nextElementSibling) (n as HTMLElement).style.display = "none";
    });
    await part(page, "microsoft-sign-in", content(page));

    await open(page, "/admin/privacy");
    await part(page, "privacy-settings", content(page));
  } finally {
    await context.close();
  }
});
