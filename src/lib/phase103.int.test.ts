// Phase 103: the portal's request page layout is a setting of its own. Saving it keeps the
// technicians' layout and the personal-layout switch as they are, and reading it back gives
// the layout saved; null is today's page.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { DEFAULT_PORTAL_REQUEST_PAGE, parsePortalRequestPage, portalRequestPageOf } from "@/lib/portal-request-page";
import { getSetting, saveSetting } from "@/lib/settings";

let before: { org: Awaited<ReturnType<typeof getSetting<"requestLayout">>>; page: Awaited<ReturnType<typeof getSetting<"portalRequestPage">>> };

beforeAll(async () => {
  before = { org: await getSetting("requestLayout"), page: await getSetting("portalRequestPage") };
});

afterAll(async () => {
  await saveSetting("requestLayout", before.org);
  await saveSetting("portalRequestPage", before.page);
  await db.$disconnect();
});

describe("the portal's request page layout", () => {
  it("is saved apart from the technicians' layout", async () => {
    const org = { layout: { tabs: ["conversations", "details", "history"], more: [], details: [], pane: [] }, allowPersonal: false };
    await saveSetting("requestLayout", org);
    const layout = parsePortalRequestPage({ properties: ["priority", "category"], cards: ["requester", "properties"], requesterCard: true })!;
    await saveSetting("portalRequestPage", { layout });

    expect(portalRequestPageOf((await getSetting("portalRequestPage")).layout)).toEqual(layout);
    const after = await getSetting("requestLayout");
    expect(after.allowPersonal).toBe(false);
    expect(after.layout).toEqual(org.layout);

    await saveSetting("portalRequestPage", { layout: null });
    expect(portalRequestPageOf((await getSetting("portalRequestPage")).layout)).toBe(DEFAULT_PORTAL_REQUEST_PAGE);
  });
});
