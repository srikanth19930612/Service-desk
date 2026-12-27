// Phase 344: portal home pages per user group (the reference's Requester Portal Customization). A
// requester gets the first active page, in the admin's order, shared with one of their groups; else
// the active default page; else the standard home. A page only picks and orders widgets: what a
// widget needs from the portal settings still decides whether it shows.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import {
  accessLevel,
  cleanColumns,
  cleanWidgets,
  homeLayoutFor,
  pickPortalPage,
  previewLayout,
  shownWidgets,
  STANDARD_LAYOUT,
  widgetGridClass,
  widgetsFromPositions,
} from "@/lib/portal-pages";

const P = "INTP344 ";
let groupA = "";
let groupB = "";

const page = (o: Partial<{ id: string; userGroupIds: string[]; customerIds: string[]; isDefault: boolean; isActive: boolean; sortOrder: number; name: string }>) => ({
  id: o.id ?? o.name ?? "x",
  name: o.name ?? o.id ?? "x",
  userGroupIds: o.userGroupIds ?? [],
  isDefault: o.isDefault ?? false,
  customerIds: o.customerIds ?? [],
  isActive: o.isActive ?? true,
  sortOrder: o.sortOrder ?? 0,
});

async function cleanup() {
  await db.portalPage.deleteMany({ where: { name: { startsWith: P } } });
  await db.userGroup.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  // Other pages would change what these tests resolve; a clean dev database has none.
  expect(await db.portalPage.count()).toBe(0);
  groupA = (await db.userGroup.create({ data: { name: `${P}Finance` } })).id;
  groupB = (await db.userGroup.create({ data: { name: `${P}Sales` } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("which page a requester gets", () => {
  it("a page shared with one of their groups beats the default; the admin's order breaks ties", () => {
    const pages = [
      page({ name: "default", isDefault: true }),
      page({ name: "b-late", userGroupIds: ["g1"], sortOrder: 5 }),
      page({ name: "a-early", userGroupIds: ["g2", "g1"], sortOrder: 1 }),
    ];
    expect(pickPortalPage(pages, ["g1"])?.name).toBe("a-early");
    expect(pickPortalPage(pages, ["g9"])?.name).toBe("default");
    // Phase 500: a page shared with their customer counts the same way.
    const forCustomer = [...pages, page({ name: "customer page", customerIds: ["c1"], sortOrder: 0 })];
    expect(pickPortalPage(forCustomer, ["g1"], "c1")?.name).toBe("customer page");
    expect(pickPortalPage(forCustomer, ["g1"], "c2")?.name).toBe("a-early");
    expect(pickPortalPage(forCustomer, [], null)?.name).toBe("default");
    // Same order number: by name.
    expect(pickPortalPage([page({ name: "zeta", userGroupIds: ["g1"] }), page({ name: "alpha", userGroupIds: ["g1"] })], ["g1"])?.name).toBe("alpha");
  });

  it("skips switched-off pages; a switched-off default falls back to the standard home, not to another page", () => {
    const pages = [page({ name: "off", userGroupIds: ["g1"], isActive: false }), page({ name: "default", isDefault: true, isActive: false }), page({ name: "other", userGroupIds: ["g2"] })];
    expect(pickPortalPage(pages, ["g1"])).toBeNull();
    expect(pickPortalPage([], ["g1"])).toBeNull();
    // A page with no groups that is not the default reaches no one.
    expect(pickPortalPage([page({ name: "draft" })], [])).toBeNull();
    expect([accessLevel(page({ isDefault: true })), accessLevel(page({ userGroupIds: ["g1"] })), accessLevel(page({ customerIds: ["c1"] })), accessLevel(page({}))]).toEqual(["all", "groups", "groups", "none"]);
  });
});

describe("a page's layout", () => {
  it("keeps known widgets once each, in order, and sane columns", () => {
    expect(cleanWidgets(["assets", "gone", "summary", "assets"])).toEqual(["assets", "summary"]);
    expect([cleanColumns(1), cleanColumns(4), cleanColumns(0), cleanColumns(7)]).toEqual([1, 4, 3, 3]);
    expect(widgetsFromPositions({ pos_summary: "2", pos_announcements: "", pos_popular: "1", pos_assets: "2" })).toEqual(["popular", "summary", "assets"]);
    expect(widgetsFromPositions({ pos_summary: "x" })).toEqual([]);
    expect(widgetGridClass(1, 3)).toBe("grid-cols-1");
    // The standard home keeps its own rule.
    expect(widgetGridClass(null, 4)).toBe("md:grid-cols-2 2xl:grid-cols-4");
    expect(widgetGridClass(null, 2)).toBe("lg:grid-cols-3");
  });

  it("never shows a widget the portal settings hide, whatever the page lists", () => {
    const layout = { ...STANDARD_LAYOUT, widgets: cleanWidgets(["assets", "announcements", "summary"]) };
    expect(shownWidgets(layout, { summary: true, announcements: true, popular: true, assets: false, surveys: true, consumables: false, frequent: true })).toEqual(["announcements", "summary"]);
    expect(shownWidgets(layout, { summary: false, announcements: false, popular: false, assets: false, surveys: false, consumables: false, frequent: false })).toEqual([]);
  });
});

describe("the home's layout from the database", () => {
  it("gives group members their page, others the default, and the standard home once the default is off", async () => {
    const def = await db.portalPage.create({ data: { name: `${P}Everyone`, isDefault: true, widgets: ["summary"], columns: 1, showBanner: false } });
    const fin = await db.portalPage.create({ data: { name: `${P}Finance home`, userGroupIds: [groupA], widgets: ["announcements", "nonsense"], columns: 2, showTiles: false } });

    const a = await homeLayoutFor([groupA]);
    expect(a).toMatchObject({ page: { id: fin.id }, widgets: ["announcements"], columns: 2, showBanner: true, showTiles: false });
    const b = await homeLayoutFor([groupB]);
    expect(b).toMatchObject({ page: { id: def.id }, widgets: ["summary"], columns: 1, showBanner: false });

    await db.portalPage.update({ where: { id: def.id }, data: { isActive: false } });
    expect(await homeLayoutFor([groupB])).toEqual(STANDARD_LAYOUT);
    // Switched off, it still previews for an admin.
    expect((await previewLayout(def.id))?.page?.id).toBe(def.id);
    expect(await previewLayout("no-such-page")).toBeNull();

    // A removed group's id stays on the page and simply never matches.
    await db.userGroup.delete({ where: { id: groupA } });
    expect((await db.portalPage.findUniqueOrThrow({ where: { id: fin.id } })).userGroupIds).toEqual([groupA]);
    expect(await homeLayoutFor([groupB])).toEqual(STANDARD_LAYOUT);
  });
});
