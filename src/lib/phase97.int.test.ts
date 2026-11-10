// Phase 97: the request details page layout. The organisation's applies to everyone; a
// technician's own wins only while personal layouts are allowed, and can be cleared.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { DEFAULT_REQUEST_LAYOUT, parseRequestLayout } from "@/lib/request-layout";
import { requestLayoutOf, saveMyRequestLayout, saveOrgRequestLayout } from "@/lib/request-layout-store";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p97.int.test";
let techId = "";
let before: Awaited<ReturnType<typeof getSetting<"requestLayout">>>;

beforeAll(async () => {
  before = await getSetting("requestLayout");
  techId = (await db.user.create({ data: { email: `tech${MARK}`, name: "P97 Tech", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await saveSetting("requestLayout", before);
  await db.auditLog.deleteMany({ where: { actorId: techId } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
  await db.$disconnect();
});

describe("request details page layouts", () => {
  it("apply the organisation's, and a technician's own while allowed", async () => {
    await saveOrgRequestLayout(null, true, techId);
    expect((await requestLayoutOf(techId)).layout).toEqual(DEFAULT_REQUEST_LAYOUT);

    const org = parseRequestLayout({ more: ["announcements", "status-time"], pane: ["previous"] })!;
    await saveOrgRequestLayout(org, true, techId);
    expect((await requestLayoutOf(techId)).layout).toEqual(org);

    const mine = parseRequestLayout({ tabs: ["worklogs"], more: ["history"] })!;
    await saveMyRequestLayout(techId, mine);
    expect(await requestLayoutOf(techId)).toEqual({ layout: mine, allowPersonal: true, personal: true });

    // Switched off: everyone sees the organisation's; the personal one is kept for later.
    await saveOrgRequestLayout(org, false, techId);
    expect(await requestLayoutOf(techId)).toEqual({ layout: org, allowPersonal: false, personal: false });
    await expect(saveMyRequestLayout(techId, mine)).rejects.toThrow("sets this page's layout for everyone");
    expect((await db.user.findUniqueOrThrow({ where: { id: techId } })).requestLayout).toEqual(mine);

    await saveOrgRequestLayout(org, true, techId);
    expect((await requestLayoutOf(techId)).layout).toEqual(mine);
    await saveMyRequestLayout(techId, null);
    expect((await requestLayoutOf(techId)).layout).toEqual(org);
    expect((await db.user.findUniqueOrThrow({ where: { id: techId } })).requestLayout).toBeNull();
  });
});
