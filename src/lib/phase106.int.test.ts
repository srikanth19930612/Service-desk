// Phase 106: the properties in the request page's side panel are part of the details page
// layout: the organisation picks them, a technician's own layout can pick others, and a layout
// saved before they could be chosen shows today's.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { DEFAULT_PANEL_PROPERTIES, parseRequestLayout } from "@/lib/request-layout";
import { requestLayoutOf, saveMyRequestLayout, saveOrgRequestLayout } from "@/lib/request-layout-store";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p106.int.test";
let techId = "";
let before: Awaited<ReturnType<typeof getSetting<"requestLayout">>>;

beforeAll(async () => {
  before = await getSetting("requestLayout");
  techId = (await db.user.create({ data: { email: `tech${MARK}`, name: "P106 Tech", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await saveSetting("requestLayout", before);
  await db.auditLog.deleteMany({ where: { actorId: techId } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
  await db.$disconnect();
});

describe("panel properties", () => {
  it("follow the organisation's layout, then a technician's own", async () => {
    // Stored before this phase: no properties, so today's panel.
    await saveSetting("requestLayout", { layout: { tabs: [], more: ["history"] }, allowPersonal: true });
    expect((await requestLayoutOf(techId)).layout.properties).toEqual(DEFAULT_PANEL_PROPERTIES);

    await saveOrgRequestLayout(parseRequestLayout({ properties: ["requestId", "category", "status"] }), true, techId);
    expect((await requestLayoutOf(techId)).layout.properties).toEqual(["requestId", "category", "status"]);

    await saveMyRequestLayout(techId, parseRequestLayout({ properties: ["priority"] }));
    expect((await requestLayoutOf(techId)).layout.properties).toEqual(["priority"]);
    await saveMyRequestLayout(techId, null);
    expect((await requestLayoutOf(techId)).layout.properties).toEqual(["requestId", "category", "status"]);
  });
});
