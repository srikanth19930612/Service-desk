// Phase 391: arranging a custom dashboard on Home. The owner's order and widths are stored and
// every widget keeps the rest of what it has (a chart, a note's text, a group's widgets); a
// widget added in the editor while arranging stays. Someone else's arrangement, an empty one and
// one for a dashboard that is gone change nothing.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
// The action reads the signed-in person from the session cookie; here the test says who that is.
const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("@/lib/auth/session", () => ({
  requireUser: async () => ({ id: session.userId, userType: "TECHNICIAN", grants: [], groupIds: [], siteIds: [] }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import { arrangeCustomDashboardAction } from "@/app/(console)/dashboard/custom/actions";
import { parseInstances, type Instance } from "@/lib/dashboards/instances";
import { db } from "@/lib/db";

const MARK = "@p391.int.test";
const P = "P391 int ";
let ana = "";
let ben = "";
let dash = "";

const STORED: Instance[] = [
  { id: "wmode0001", kind: "widget", key: "by-mode", size: "half", chart: "table" },
  { id: "wnote0001", kind: "text", title: "Read me", text: "Hello there", size: "third" },
  { id: "wgroup001", kind: "group", title: "Pair", size: "full", children: [{ id: "wchild001", kind: "widget", key: "overdue", size: "half" }] },
  { id: "wtiles001", kind: "widget", key: "tiles", size: "full" },
];
const KNOWN = STORED.map((w) => w.id).join(",");

async function cleanup() {
  await db.dashboard.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  ana = (await db.user.create({ data: { email: `ana${MARK}`, name: `${P}Ana`, userType: "TECHNICIAN" } })).id;
  ben = (await db.user.create({ data: { email: `ben${MARK}`, name: `${P}Ben`, userType: "TECHNICIAN" } })).id;
});
beforeEach(async () => {
  await db.dashboard.deleteMany({ where: { name: { startsWith: P } } });
  dash = (await db.dashboard.create({ data: { name: `${P}mine`, ownerId: ana, widgets: STORED } })).id;
  session.userId = ana;
});
afterAll(cleanup);

function form(layout: unknown, fields: Record<string, string> = {}) {
  const f = new FormData();
  f.append("id", fields.id ?? dash);
  f.append("known", fields.known ?? KNOWN);
  f.append("site", fields.site ?? "");
  f.append("group", fields.group ?? "");
  f.append("layout", typeof layout === "string" ? layout : JSON.stringify(layout));
  return f;
}
const arrange = (f: FormData) =>
  arrangeCustomDashboardAction(f).then(
    () => "",
    (e: Error) => e.message,
  );
const widgetsOf = async (id = dash) => parseInstances((await db.dashboard.findUniqueOrThrow({ where: { id }, select: { widgets: true } })).widgets);

describe("Phase 391: arranging a custom dashboard on Home", () => {
  it("stores the owner's order and widths, and keeps everything else each widget has", async () => {
    const said = await arrange(
      form(
        [
          { key: "wtiles001", size: "third" },
          { key: "wgroup001", size: "third" },
          { key: "wnote0001", size: "twothirds" },
          { key: "wmode0001", size: "third" },
        ],
        { site: "site_1", group: "../x" },
      ),
    );
    // Back to the dashboard, with a well-formed site kept and anything else dropped.
    expect(said).toBe(`REDIRECT /dashboard?dashboard=d%3A${dash}&site=site_1`);
    expect(await widgetsOf()).toEqual([
      // a row of numbers is half width at least
      { id: "wtiles001", kind: "widget", key: "tiles", size: "half" },
      { id: "wgroup001", kind: "group", title: "Pair", size: "third", children: [{ id: "wchild001", kind: "widget", key: "overdue", size: "half" }] },
      { id: "wnote0001", kind: "text", title: "Read me", text: "Hello there", size: "twothirds" },
      { id: "wmode0001", kind: "widget", key: "by-mode", size: "third", chart: "table" },
    ]);
  });

  it("removes a widget left out, but keeps one added in the editor meanwhile", async () => {
    const added: Instance = { id: "wnew00001", kind: "widget", key: "overdue", size: "full" };
    await db.dashboard.update({ where: { id: dash }, data: { widgets: [...STORED, added] } });
    expect(await arrange(form([{ key: "wnote0001", size: "half" }, { key: "wmode0001", size: "half" }]))).toBe(`REDIRECT /dashboard?dashboard=d%3A${dash}`);
    expect((await widgetsOf()).map((w) => w.id)).toEqual(["wnote0001", "wmode0001", "wnew00001"]);
  });

  it("changes nothing for an empty or unreadable layout, and says so", async () => {
    for (const layout of [[], "not json", [{ key: "wzzz00001", size: "full" }]]) {
      expect(await arrange(form(layout))).toBe(`REDIRECT /dashboard?dashboard=d%3A${dash}&arrange=1&error=empty`);
    }
    expect(await widgetsOf()).toEqual(STORED);
  });

  it("lets no one else arrange the owner's dashboard", async () => {
    session.userId = ben;
    expect(await arrange(form([{ key: "wnote0001", size: "full" }]))).toBe("REDIRECT /dashboard");
    expect(await arrange(form([{ key: "wnote0001", size: "full" }], { id: "../../x" }))).toBe("REDIRECT /dashboard");
    expect(await widgetsOf()).toEqual(STORED);
    // Gone since: nothing to store.
    session.userId = ana;
    await db.dashboard.delete({ where: { id: dash } });
    expect(await arrange(form([{ key: "wnote0001", size: "full" }]))).toBe("REDIRECT /dashboard");
  });
});
