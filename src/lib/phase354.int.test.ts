// Phase 354: "Frequently used templates" on the portal home. The widget lists the request templates
// the signed-in person raises most (the requests they are the requester of, outside the trash), most
// used first, a tie broken by the most recent use, out of the templates the Catalog offers them now.
// It is registered with the home's other widgets and goes with the Catalog tab.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { frequentTemplates, HOME_TEMPLATES, loadPortalProfile, rankFrequent, visibleTemplates } from "@/lib/portal";
import { cleanWidgets, PORTAL_WIDGET_KEYS, PORTAL_WIDGETS, shownWidgets, STANDARD_LAYOUT, STANDARD_WIDGETS, widgetGridClass, widgetsFromPositions } from "@/lib/portal-pages";

const MARK = "@p354.int.test";
const P = "INTP354 ";
const DAY = 86_400_000;
let ana = "";
let ben = "";
let cara = "";
let openStatus = "";
/** Template ids by name. */
const tpl: Record<string, string> = {};

async function cleanup() {
  await db.request.deleteMany({ where: { subject: { startsWith: P } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
  await db.userGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.department.deleteMany({ where: { name: { startsWith: P } } });
}

type Kind = "INCIDENT" | "SERVICE_REQUEST";

async function template(name: string, more: { kind?: Kind; isActive?: boolean; showToRequester?: boolean; visibility?: object } = {}) {
  const row = await db.requestTemplate.create({ data: { name: `${P}${name}`, kind: more.kind ?? "SERVICE_REQUEST", isActive: more.isActive, showToRequester: more.showToRequester, visibility: more.visibility } });
  tpl[name] = row.id;
}

/** Requests of `requesterId` from a template (none: no template), one per entry of `daysAgo`. */
async function raise(name: string | null, requesterId: string, daysAgo: number[], more: { by?: string; trashed?: boolean } = {}) {
  for (const d of daysAgo) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    await db.request.create({
      data: {
        number: Number(nextval),
        kind: name === "Password" ? "INCIDENT" : "SERVICE_REQUEST",
        subject: `${P}${name ?? "no template"}`,
        requesterId,
        createdById: more.by ?? requesterId,
        statusId: openStatus,
        templateId: name ? tpl[name] : null,
        isDeleted: more.trashed ?? false,
        createdAt: new Date(Date.now() - d * DAY),
      },
    });
  }
}

beforeAll(async () => {
  await cleanup();
  openStatus = (await db.status.findUniqueOrThrow({ where: { systemKey: "open" } })).id;
  const sales = await db.department.create({ data: { name: `${P}Sales` } });
  const person = (key: string, departmentId?: string) => db.user.create({ data: { email: `${key}${MARK}`, name: `P354 ${key}`, userType: "REQUESTER", departmentId } }).then((u) => u.id);
  [ana, ben, cara] = [await person("ana", sales.id), await person("ben"), await person("cara")];
  const finance = await db.userGroup.create({ data: { name: `${P}Finance`, members: { create: { userId: ben } } } });

  await template("Laptop");
  await template("VPN");
  await template("Password", { kind: "INCIDENT" });
  await template("Badge");
  await template("Phone");
  await template("Chair", { visibility: { departmentIds: [sales.id] } });
  await template("Monitor");
  await template("Unused");
  // What the Catalog does not offer Ana: switched off, kept from requesters, another group's.
  await template("Retired", { isActive: false });
  await template("Console only", { showToRequester: false });
  await template("Finance only", { visibility: { userGroupIds: [finance.id] } });

  await raise("Laptop", ana, [10, 20, 30]);
  // Two each: the VPN one was used last.
  await raise("VPN", ana, [1, 40]);
  await raise("Password", ana, [5, 6]);
  // One each, by day: Phone, Badge, Chair.
  await raise("Phone", ana, [2]);
  await raise("Badge", ana, [3]);
  await raise("Chair", ana, [4]);
  // In the trash: four more from Badge, which would put it first.
  await raise("Badge", ana, [0, 0, 0, 0], { trashed: true });
  // Used a lot, and not offered to her now.
  await raise("Retired", ana, [0, 1, 2, 3, 4, 5]);
  await raise("Console only", ana, [0, 1, 2, 3, 4]);
  await raise("Finance only", ana, [0, 1, 2, 3]);
  // Without a template.
  await raise(null, ana, [0, 0, 0, 0, 0, 0, 0]);
  // Raised by Ana for Ben: Ben is the requester.
  await raise("Monitor", ben, [0, 1, 2], { by: ana });
  await raise("Finance only", ben, [7]);
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const offered = async (userId: string) => visibleTemplates(await loadPortalProfile(userId));
const frequent = async (userId: string, take?: number) => frequentTemplates(userId, await offered(userId), take);
const names = (rows: { template: { name: string } }[]) => rows.map((r) => r.template.name.slice(P.length));

describe("the widget's list", () => {
  it("holds the person's most used templates, most used first, a tie broken by the most recent use", async () => {
    const rows = await frequent(ana);
    expect(names(rows)).toEqual(["Laptop", "VPN", "Password", "Phone", "Badge"]);
    expect(rows.map((r) => r.count)).toEqual([3, 2, 2, 1, 1]);
    // The last use is the newest request from the template.
    const days = (d: Date) => Math.round((Date.now() - d.getTime()) / DAY);
    expect(rows.map((r) => days(r.lastUsedAt))).toEqual([10, 1, 5, 2, 3]);
    // Both kinds: Password is an incident template, the others service templates.
    expect(rows.map((r) => r.template.kind)).toEqual(["SERVICE_REQUEST", "SERVICE_REQUEST", "INCIDENT", "SERVICE_REQUEST", "SERVICE_REQUEST"]);
  });

  it("is cut to five, and each row carries the template's id for the Catalog's form address", async () => {
    expect(HOME_TEMPLATES).toBe(5);
    expect(await frequent(ana)).toHaveLength(5);
    // Uncut, the sixth is the template offered to her department alone.
    expect(names(await frequent(ana, 10))).toEqual(["Laptop", "VPN", "Password", "Phone", "Badge", "Chair"]);
    expect((await frequent(ana))[0].template.id).toBe(tpl.Laptop);
  });

  it("leaves out requests in the trash and requests without a template", async () => {
    const badge = (await frequent(ana)).find((r) => r.template.id === tpl.Badge);
    expect(badge?.count).toBe(1);
  });

  it("never lists a template the Catalog does not offer the person, however often it was used", async () => {
    const all = await frequent(ana, 50);
    const catalog = new Set((await offered(ana)).map((t) => t.id));
    expect(all.every((r) => catalog.has(r.template.id))).toBe(true);
    for (const hidden of ["Retired", "Console only", "Finance only"]) expect(names(all)).not.toContain(hidden);
    // A template nobody used is in the Catalog and not in the list.
    expect(catalog.has(tpl.Unused)).toBe(true);
    expect(names(all)).not.toContain("Unused");
  });

  it("follows the template as it is now: switched off it leaves the list, switched on it returns", async () => {
    await db.requestTemplate.update({ where: { id: tpl.Laptop }, data: { isActive: false } });
    await db.requestTemplate.update({ where: { id: tpl.Retired }, data: { isActive: true } });
    try {
      const rows = await frequent(ana);
      expect(names(rows)).toEqual(["Retired", "VPN", "Password", "Phone", "Badge"]);
      expect(rows[0].count).toBe(6);
    } finally {
      await db.requestTemplate.update({ where: { id: tpl.Laptop }, data: { isActive: true } });
      await db.requestTemplate.update({ where: { id: tpl.Retired }, data: { isActive: false } });
    }
    expect(names(await frequent(ana))[0]).toBe("Laptop");
  });

  it("counts for the requester, not for the person who raised the request for them", async () => {
    // Ben: the three Ana raised for him, and his group's template.
    const bens = await frequent(ben);
    expect(names(bens)).toEqual(["Monitor", "Finance only"]);
    expect(bens.map((r) => r.count)).toEqual([3, 1]);
    expect(names(await frequent(ana, 50))).not.toContain("Monitor");
  });

  it("is empty for someone who never raised a request, in a desk where others raise plenty", async () => {
    expect(await frequent(cara)).toEqual([]);
    // And for someone the Catalog offers nothing, without asking the database.
    expect(await frequentTemplates(ana, [])).toEqual([]);
  });
});

describe("the ranking", () => {
  const t = (id: string, name = id) => ({ id, name });
  const at = (day: number) => new Date(Date.UTC(2026, 0, day));

  it("orders by uses, then the most recent use, then the name", () => {
    const visible = [t("a", "Zebra"), t("b", "Apple"), t("c", "Mango"), t("d", "Kiwi")];
    const used = [
      { templateId: "a", count: 2, lastAt: at(5) },
      { templateId: "b", count: 2, lastAt: at(5) },
      { templateId: "c", count: 2, lastAt: at(9) },
      { templateId: "d", count: 7, lastAt: at(1) },
    ];
    expect(rankFrequent(visible, used).map((r) => r.template.name)).toEqual(["Kiwi", "Mango", "Apple", "Zebra"]);
    expect(rankFrequent(visible, used, 2).map((r) => r.template.name)).toEqual(["Kiwi", "Mango"]);
  });

  it("drops a use of a template that is not offered, and a row without a template", () => {
    const used = [
      { templateId: "gone", count: 9, lastAt: at(1) },
      { templateId: null, count: 4, lastAt: at(1) },
      { templateId: "a", count: 1, lastAt: at(1) },
    ];
    expect(rankFrequent([t("a")], used)).toEqual([{ template: t("a"), count: 1, lastUsedAt: at(1) }]);
  });
});

describe("the widget among the home's widgets", () => {
  it("is on the standard home, last, and a page may list it or leave it out", () => {
    expect(PORTAL_WIDGETS.frequent).toBe("Frequently used templates");
    expect(STANDARD_WIDGETS).toEqual(["summary", "announcements", "popular", "assets", "surveys", "consumables", "frequent"]);
    expect(PORTAL_WIDGET_KEYS[PORTAL_WIDGET_KEYS.length - 1]).toBe("frequent");
    expect(cleanWidgets(["frequent", "summary", "frequent"])).toEqual(["frequent", "summary"]);
    expect(widgetsFromPositions({ pos_summary: "2", pos_frequent: "1" })).toEqual(["frequent", "summary"]);
    expect(widgetsFromPositions({ pos_summary: "1", pos_frequent: "" })).toEqual(["summary"]);
  });

  it("goes with the Catalog tab, and shows only on a page that lists it", () => {
    const on = { summary: true, announcements: true, popular: true, assets: true, surveys: true, consumables: true, frequent: true };
    expect(shownWidgets(STANDARD_LAYOUT, on)).toContain("frequent");
    expect(shownWidgets(STANDARD_LAYOUT, { ...on, frequent: false })).toEqual(["summary", "announcements", "popular", "assets", "surveys", "consumables"]);
    // A page stored before the widget existed does not list it, so it stays off that page.
    expect(shownWidgets({ ...STANDARD_LAYOUT, widgets: cleanWidgets(["summary", "assets"]) }, on)).toEqual(["summary", "assets"]);
  });

  it("makes six on a standard home without the survey: two rows of three", () => {
    const shown = shownWidgets(STANDARD_LAYOUT, { summary: true, announcements: true, popular: true, assets: true, surveys: false, consumables: true, frequent: true });
    expect(shown).toHaveLength(6);
    expect(widgetGridClass(null, shown.length)).toBe("lg:grid-cols-3");
  });
});
