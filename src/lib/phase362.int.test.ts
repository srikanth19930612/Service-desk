// Phase 362: the portal's service catalog as panels, cards or a list. The layout is each person's
// own choice, kept beside their lists' densities under a key of its own; the save takes only the
// three layouts and writes only the signed-in person's choice; and every layout draws the one set
// of templates the person may use, so a template hidden from them is in none.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { saveCatalogViewAction } from "@/app/portal/catalog/actions";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";
import { densityFor, withDensity } from "@/lib/list-density";
import { listDensityFor, saveListDensity } from "@/lib/list-refresh-store";
import { loadPortalProfile, visibleTemplates } from "@/lib/portal";
import {
  CATALOG_VIEW_KEY,
  CATALOG_VIEWS,
  catalogGroupLabel,
  catalogGroups,
  catalogMatches,
  catalogViewOf,
  DEFAULT_CATALOG_VIEW,
  INCIDENTS_NODE,
  inCatalogNode,
  isCatalogView,
  OTHER_NODE,
  withCatalogView,
} from "@/lib/portal-catalog-view";
import { catalogViewFor, saveCatalogView } from "@/lib/portal-catalog-view-store";

// The action reads the signed-in person from the session cookie. Here the test hands over the
// cookie of a real session row, so the real session check runs, and a redirect is thrown to be read.
const jar = vi.hoisted(() => ({ token: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "sd_session" && jar.token ? { name, value: jar.token } : undefined) }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

const MARK = "@p362.int.test";
const P = "INTP362 ";
const tokens: Record<string, string> = {};
let alice = "";
let bob = "";
const signedInAs = (key: "alice" | "bob" | "nobody") => (jar.token = key === "nobody" ? "" : tokens[key]);
const stored = async (userId: string) => (await db.user.findUniqueOrThrow({ where: { id: userId }, select: { listDensity: true } })).listDensity;
const post = (fields: [string, string | File][]) => {
  const f = new FormData();
  for (const [k, v] of fields) f.append(k, v);
  return saveCatalogViewAction(undefined, f);
};

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.serviceCategory.deleteMany({ where: { name: { startsWith: P } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: uids } } });
  await db.session.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.department.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  const sales = await db.department.create({ data: { name: `${P}Sales` } });
  const make = async (key: "alice" | "bob", name: string, departmentId: string | null) => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name, userType: "REQUESTER", departmentId } });
    tokens[key] = `p362-${key}-${u.id}`;
    await db.session.create({ data: { userId: u.id, tokenHash: hashToken(tokens[key]), expiresAt: new Date(Date.now() + 3_600_000) } });
    return u.id;
  };
  alice = await make("alice", "P362 Alice", sales.id);
  bob = await make("bob", "P362 Bob", null);
  // Two categories out of name order, to show the Setup order wins; a third only Sales may use.
  const [hardware, access, salesOnly] = await Promise.all([
    db.serviceCategory.create({ data: { name: `${P}Hardware`, sortOrder: 9002, icon: "laptop", description: "  Things you can hold.  " } }),
    db.serviceCategory.create({ data: { name: `${P}Access`, sortOrder: 9003 } }),
    db.serviceCategory.create({ data: { name: `${P}Sales desk`, sortOrder: 9001 } }),
  ]);
  const template = (name: string, more: { kind?: "INCIDENT" | "SERVICE_REQUEST"; serviceCategoryId?: string; visibility?: object; isActive?: boolean; showToRequester?: boolean; description?: string } = {}) =>
    db.requestTemplate.create({ data: { name: `${P}${name}`, kind: more.kind ?? "SERVICE_REQUEST", ...more } });
  await template("New laptop", { serviceCategoryId: hardware.id, description: "A portable computer" });
  await template("Dock", { serviceCategoryId: hardware.id });
  await template("Shared drive", { serviceCategoryId: access.id });
  await template("Broken screen", { kind: "INCIDENT" });
  await template("Something else");
  await template("Price list", { serviceCategoryId: salesOnly.id, visibility: { departmentIds: [sales.id] } });
  await template("Sales laptop", { serviceCategoryId: hardware.id, visibility: { departmentIds: [sales.id] } });
  await template("Retired", { serviceCategoryId: hardware.id, isActive: false });
  await template("Desk only", { serviceCategoryId: hardware.id, showToRequester: false });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const offered = async (userId: string) => visibleTemplates(await loadPortalProfile(userId));
const names = (rows: readonly { name: string }[]) => rows.filter((t) => t.name.startsWith(P)).map((t) => t.name.slice(P.length));

describe("the layouts", () => {
  it("are Panel, Card and List, and List is the catalog as it was", () => {
    expect(CATALOG_VIEWS).toEqual({ panel: "Panel", card: "Card", list: "List" });
    expect(DEFAULT_CATALOG_VIEW).toBe("list");
    for (const v of ["panel", "card", "list"]) expect(isCatalogView(v)).toBe(true);
    for (const bad of ["Panel", "CARD", "grid", "", " list", "toString", "__proto__", null, undefined, 1, true, ["card"], { view: "card" }]) expect(isCatalogView(bad)).toBe(false);
  });

  it("read from the stored value as the default unless one of the three is there", () => {
    for (const nothing of [null, undefined, "card", 3, [], ["card"], {}, { requests: "compact" }]) expect(catalogViewOf(nothing)).toBe("list");
    expect(catalogViewOf({ [CATALOG_VIEW_KEY]: "card" })).toBe("card");
    expect(catalogViewOf({ requests: "compact", [CATALOG_VIEW_KEY]: "panel" })).toBe("panel");
    for (const bad of ["grid", "Card", "", null, 2, ["card"], { card: true }, "toString"]) expect(catalogViewOf({ [CATALOG_VIEW_KEY]: bad })).toBe("list");
    // A key the object only inherits is no choice.
    expect(catalogViewOf(Object.create({ [CATALOG_VIEW_KEY]: "card" }))).toBe("list");
  });

  it("are stored beside the densities, which stay as they were; the default is stored as nothing", () => {
    expect(withCatalogView(null, "card")).toEqual({ portalCatalog: "card" });
    expect(withCatalogView({ requests: "compact", portalRequests: "compact" }, "panel")).toEqual({ requests: "compact", portalRequests: "compact", portalCatalog: "panel" });
    expect(withCatalogView({ requests: "compact", portalCatalog: "card" }, "list")).toEqual({ requests: "compact" });
    expect(withCatalogView(["card"], "card")).toEqual({ portalCatalog: "card" });
    expect(withCatalogView("card", "list")).toEqual({});
  });

  it("stay when a list's density is saved over the same value", () => {
    expect(withDensity({ portalCatalog: "card" }, "requests", "compact")).toEqual({ requests: "compact", portalCatalog: "card" });
    expect(withDensity({ requests: "compact", portalCatalog: "panel" }, "requests", "comfort")).toEqual({ portalCatalog: "panel" });
    // Still no other key gets through, and a layout that is none of the three is dropped.
    expect(withDensity({ portalCatalog: "grid", contracts: "compact" }, "changes", "compact")).toEqual({ changes: "compact" });
    expect(withDensity({ portalCatalog: "list" }, "changes", "comfort")).toEqual({});
    expect(densityFor({ portalCatalog: "card" }, "portalRequests")).toBe("comfort");
  });
});

describe("each person's layout", () => {
  it("is the list until they choose", async () => {
    expect(await stored(alice)).toBeNull();
    expect(await catalogViewFor(alice)).toBe("list");
    expect(await catalogViewFor("no-such-person")).toBe("list");
  });

  it("is saved for them, and leaves another person's alone", async () => {
    expect(await saveCatalogView(alice, "card")).toBe(true);
    expect(await catalogViewFor(alice)).toBe("card");
    expect(await stored(alice)).toEqual({ portalCatalog: "card" });
    expect(await catalogViewFor(bob)).toBe("list");
    expect(await stored(bob)).toBeNull();
    expect(await saveCatalogView(bob, "panel")).toBe(true);
    expect(await catalogViewFor(bob)).toBe("panel");
    expect(await catalogViewFor(alice)).toBe("card");
    // Back to the list: nothing is stored for it.
    expect(await saveCatalogView(bob, "list")).toBe(true);
    expect(await catalogViewFor(bob)).toBe("list");
    expect(await stored(bob)).toEqual({});
  });

  it("refuses anything but the three and writes nothing", async () => {
    await saveCatalogView(alice, "card");
    const before = await db.user.findUniqueOrThrow({ where: { id: alice }, select: { listDensity: true, updatedAt: true } });
    for (const bad of ["grid", "Card", "", " card", "toString", null, undefined, 2, ["card"], { view: "card" }]) expect(await saveCatalogView(alice, bad)).toBe(false);
    expect(await db.user.findUniqueOrThrow({ where: { id: alice }, select: { listDensity: true, updatedAt: true } })).toEqual(before);
  });

  it("and their lists' densities do not disturb each other", async () => {
    await saveCatalogView(alice, "panel");
    await saveListDensity(alice, "portalRequests", "compact");
    expect(await catalogViewFor(alice)).toBe("panel");
    expect(await listDensityFor(alice, "portalRequests")).toBe("compact");
    await saveCatalogView(alice, "card");
    expect(await listDensityFor(alice, "portalRequests")).toBe("compact");
    expect(await stored(alice)).toEqual({ portalRequests: "compact", portalCatalog: "card" });
    await saveListDensity(alice, "portalRequests", "comfort");
    expect(await stored(alice)).toEqual({ portalCatalog: "card" });
  });
});

describe("the view control's save", () => {
  it("writes the signed-in person's own choice, whatever else the form names", async () => {
    await saveCatalogView(alice, "list");
    await saveCatalogView(bob, "list");
    signedInAs("alice");
    expect(await post([["view", "panel"]])).toEqual({ ok: true });
    expect(await catalogViewFor(alice)).toBe("panel");
    expect(await catalogViewFor(bob)).toBe("list");
    // A hand-made form naming another person changes only the sender's.
    expect(await post([["view", "card"], ["userId", bob], ["user", bob], ["id", bob]])).toEqual({ ok: true });
    expect(await catalogViewFor(alice)).toBe("card");
    expect(await catalogViewFor(bob)).toBe("list");
    signedInAs("bob");
    expect(await post([["view", "panel"]])).toEqual({ ok: true });
    expect(await catalogViewFor(bob)).toBe("panel");
    expect(await catalogViewFor(alice)).toBe("card");
  });

  it("refuses an unknown layout, none, two at once and a file, and saves nothing", async () => {
    signedInAs("alice");
    await saveCatalogView(alice, "card");
    const before = await stored(alice);
    const refused = { error: "Choose Panel, Card or List." };
    expect(await post([["view", "grid"]])).toEqual(refused);
    expect(await post([["view", "Card"]])).toEqual(refused);
    expect(await post([["view", ""]])).toEqual(refused);
    expect(await post([])).toEqual(refused);
    expect(await post([["view", "panel"], ["view", "list"]])).toEqual(refused);
    expect(await post([["view", new File(["panel"], "panel")]])).toEqual(refused);
    expect(await stored(alice)).toEqual(before);
  });

  it("needs someone signed in", async () => {
    signedInAs("nobody");
    const before = [await stored(alice), await stored(bob)];
    await expect(post([["view", "list"]])).rejects.toThrow("REDIRECT:/login");
    expect([await stored(alice), await stored(bob)]).toEqual(before);
  });
});

describe("what the layouts draw", () => {
  it("is the templates the person may use, the same set for all three", async () => {
    for (const who of [alice, bob]) {
      const templates = await offered(who);
      // The rows of the List and the cards of Card are this array as it stands.
      const matches = catalogMatches(templates, "", "");
      expect(matches).toEqual(templates);
      // The panels of Panel hold the same templates, each exactly once.
      const inPanels = catalogGroups(matches).flatMap((g) => g.templates.map((t) => t.id));
      expect(inPanels).toHaveLength(matches.length);
      expect(new Set(inPanels)).toEqual(new Set(matches.map((t) => t.id)));
    }
  });

  it("leaves out, in every layout, a template hidden from the person", async () => {
    const forAlice = await offered(alice);
    const forBob = await offered(bob);
    expect(names(forAlice).sort()).toEqual(["Broken screen", "Dock", "New laptop", "Price list", "Sales laptop", "Shared drive", "Something else"]);
    expect(names(forBob).sort()).toEqual(["Broken screen", "Dock", "New laptop", "Shared drive", "Something else"]);
    // Bob: not as a row or card, not in a panel, not as a panel of its own, and no search finds it.
    const groups = catalogGroups(forBob);
    const inAnyPanel = names(groups.flatMap((g) => g.templates));
    for (const hidden of ["Price list", "Sales laptop", "Retired", "Desk only"]) {
      expect(inAnyPanel).not.toContain(hidden);
      expect(names(catalogMatches(forBob, "", hidden))).toEqual([]);
    }
    expect(groups.map((g) => g.label)).not.toContain(`${P}Sales desk`);
    const salesDesk = catalogGroups(forAlice).find((g) => g.label === `${P}Sales desk`)!;
    expect(names(salesDesk.templates)).toEqual(["Price list"]);
    // The category's own address gives Bob nothing of it either.
    expect(names(catalogMatches(forBob, salesDesk.key, ""))).toEqual([]);
    // Retired and desk-only templates are in nobody's catalog.
    for (const gone of ["Retired", "Desk only"]) expect(names(forAlice)).not.toContain(gone);
  });

  it("groups them as the tree does: incidents, the categories in their Setup order, the rest", async () => {
    const mine = catalogGroups((await offered(alice)).filter((t) => t.name.startsWith(P)));
    expect(mine.map((g) => [g.label.replace(P, ""), names(g.templates)])).toEqual([
      ["Report a problem", ["Broken screen"]],
      ["Sales desk", ["Price list"]],
      ["Hardware", ["Dock", "New laptop", "Sales laptop"]],
      ["Access", ["Shared drive"]],
      ["Other requests", ["Something else"]],
    ]);
    expect(mine.map((g) => g.key).filter((k) => k === INCIDENTS_NODE || k === OTHER_NODE)).toEqual([INCIDENTS_NODE, OTHER_NODE]);
    const hardware = mine.find((g) => g.label === `${P}Hardware`)!;
    expect(hardware.description).toBe("Things you can hold.");
    expect(hardware.icon).toBe("laptop");
    expect(mine.find((g) => g.label === `${P}Access`)!.description).toBeNull();
    for (const t of hardware.templates) expect(catalogGroupLabel(t)).toBe(`${P}Hardware`);
    expect(catalogGroupLabel(mine[0].templates[0])).toBe("Report a problem");
    expect(catalogGroupLabel(mine[4].templates[0])).toBe("Other requests");
  });

  it("narrows by category and search the same way for every layout", async () => {
    const templates = (await offered(alice)).filter((t) => t.name.startsWith(P));
    const hardware = catalogGroups(templates).find((g) => g.label === `${P}Hardware`)!;
    const inHardware = catalogMatches(templates, hardware.key, "");
    expect(names(inHardware)).toEqual(["Dock", "New laptop", "Sales laptop"]);
    // In a category the panels are that one panel, with the same templates.
    expect(catalogGroups(inHardware).map((g) => names(g.templates))).toEqual([["Dock", "New laptop", "Sales laptop"]]);
    expect(names(catalogMatches(templates, hardware.key, "  LAPTOP "))).toEqual(["New laptop", "Sales laptop"]);
    // A search reads the name, the description and the category's name.
    expect(names(catalogMatches(templates, "", "portable"))).toEqual(["New laptop"]);
    expect(names(catalogMatches(templates, "", `${P}access`))).toEqual(["Shared drive"]);
    expect(names(catalogMatches(templates, INCIDENTS_NODE, ""))).toEqual(["Broken screen"]);
    expect(names(catalogMatches(templates, OTHER_NODE, ""))).toEqual(["Something else"]);
    expect(catalogMatches(templates, "no-such-category", "")).toEqual([]);
    expect(catalogGroups([])).toEqual([]);
    for (const t of templates) expect(inCatalogNode(t, "")).toBe(true);
  });
});
