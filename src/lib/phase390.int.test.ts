// Phase 390: moving a widget to another custom dashboard. The owner moves a widget, as edited (its
// width and chart), from one of their dashboards to another: both change together. A dashboard that
// is not theirs, the same dashboard, a full one, one full of saved reports, or a widget that is not
// on the dashboard is refused, and neither dashboard changes. Someone else cannot move anything.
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

import { saveDashboardAction } from "@/app/(console)/dashboard/custom/actions";
import { MAX_REPORTS, MAX_WIDGETS, parseInstances, type Instance } from "@/lib/dashboards/instances";
import { db } from "@/lib/db";

const MARK = "@p390.int.test";
const P = "P390 int ";
let ana = "";
let ben = "";
const dash: Record<string, string> = {};

const SOURCE: Instance[] = [
  { id: "wmode0001", kind: "widget", key: "by-mode", size: "half" },
  { id: "wtiles001", kind: "widget", key: "tiles", size: "full" },
  { id: "wrep00001", kind: "report", reportId: `c${"a".repeat(24)}`, size: "half" },
];
const report = (i: number): Instance => ({ id: `wr${String(i).padStart(7, "0")}`, kind: "report", reportId: `c${String(i).padStart(24, "b")}`, size: "half" });

async function cleanup() {
  await db.dashboard.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

async function reset() {
  await db.dashboard.deleteMany({ where: { name: { startsWith: P } } });
  const make = async (name: string, ownerId: string, widgets: Instance[]) => (await db.dashboard.create({ data: { name: `${P}${name}`, ownerId, widgets } })).id;
  dash.source = await make("source", ana, SOURCE);
  // Holds a widget with the id of the one moved: the moved one gets an id of its own there.
  dash.target = await make("target", ana, [{ id: "wmode0001", kind: "widget", key: "overdue", size: "half" }]);
  dash.full = await make("full", ana, Array.from({ length: MAX_WIDGETS }, (_, i) => ({ id: `wf${String(i).padStart(7, "0")}`, kind: "widget" as const, key: "overdue" as const, size: "half" as const })));
  dash.reports = await make("reports", ana, Array.from({ length: MAX_REPORTS }, (_, i) => report(i)));
  dash.bens = await make("ben's", ben, [{ id: "wben00001", kind: "widget", key: "overdue", size: "half" }]);
}

beforeAll(async () => {
  await cleanup();
  ana = (await db.user.create({ data: { email: `ana${MARK}`, name: `${P}Ana`, userType: "TECHNICIAN" } })).id;
  ben = (await db.user.create({ data: { email: `ben${MARK}`, name: `${P}Ben`, userType: "TECHNICIAN" } })).id;
});
beforeEach(async () => {
  await reset();
  session.userId = ana;
});
afterAll(cleanup);

/** The editor's form for the source dashboard as stored, with `changes` and the button pressed. */
function form(op: string, changes: Record<string, string> = {}) {
  const f = new FormData();
  const fields: [string, string][] = [
    ["id", dash.source],
    ["name", `${P}source`],
    ["visibility", "PRIVATE"],
  ];
  for (const w of SOURCE) {
    fields.push(["w", w.id], [`kind_${w.id}`, w.kind], [`size_${w.id}`, w.size]);
    if (w.kind === "widget") fields.push([`key_${w.id}`, w.key]);
    if (w.kind === "report") fields.push([`report_${w.id}`, w.reportId]);
  }
  for (const [k, v] of fields) f.append(k, changes[k] ?? v);
  for (const [k, v] of Object.entries(changes)) if (!fields.some(([name]) => name === k)) f.append(k, v);
  f.append("op", op);
  return f;
}
const save = (f: FormData) => saveDashboardAction(f).then(
  () => "",
  (e: Error) => e.message,
);
const widgetsOf = async (id: string) => parseInstances((await db.dashboard.findUniqueOrThrow({ where: { id }, select: { widgets: true } })).widgets);
const nameOf = async (id: string) => (await db.dashboard.findUniqueOrThrow({ where: { id }, select: { name: true } })).name;

describe("Phase 390: moving a widget to another dashboard", () => {
  it("moves the widget as edited, with its width and chart, and saves the rest of the form", async () => {
    const said = await save(form("move:wmode0001", { move_wmode0001: dash.target, size_wmode0001: "third", chart_wmode0001: "table", name: `${P}source renamed` }));
    expect(said).toBe(`REDIRECT /dashboard/custom/${dash.source}?saved=moved&to=${dash.target}`);
    expect((await widgetsOf(dash.source)).map((w) => w.id)).toEqual(["wtiles001", "wrep00001"]);
    expect(await nameOf(dash.source)).toBe(`${P}source renamed`);
    const target = await widgetsOf(dash.target);
    expect(target).toHaveLength(2);
    expect(target[0]).toEqual({ id: "wmode0001", kind: "widget", key: "overdue", size: "half" });
    // The same id was taken there: the moved widget has one of its own, and keeps its width and chart.
    expect(target[1]).toMatchObject({ kind: "widget", key: "by-mode", size: "third", chart: "table" });
    expect(target[1].id).not.toBe("wmode0001");
  });

  it("moves a saved report, and a row of numbers at the width it may take", async () => {
    expect(await save(form("move:wrep00001", { move_wrep00001: dash.target }))).toContain("saved=moved");
    expect(await save(form("move:wtiles001", { move_wtiles001: dash.target, size_wtiles001: "third" }))).toContain("saved=moved");
    const target = await widgetsOf(dash.target);
    expect(target.map((w) => w.kind)).toEqual(["widget", "report", "widget"]);
    expect(target[2]).toMatchObject({ key: "tiles", size: "half" });
  });

  it("refuses another person's dashboard, the same one, a full one, one full of reports and a widget that is not there; nothing changes", async () => {
    const before = { source: await widgetsOf(dash.source), bens: await widgetsOf(dash.bens), full: await widgetsOf(dash.full), reports: await widgetsOf(dash.reports) };
    const cases: [string, Record<string, string>, string][] = [
      ["move:wmode0001", { move_wmode0001: dash.bens }, "move-target"],
      ["move:wmode0001", { move_wmode0001: dash.source }, "move-target"],
      ["move:wmode0001", { move_wmode0001: "" }, "move-target"],
      ["move:wmode0001", { move_wmode0001: "../../x" }, "move-target"],
      ["move:wnothere1", { move_wnothere1: dash.target }, "move-target"],
      ["move:wmode0001", { move_wmode0001: dash.full }, "move-full"],
      ["move:wrep00001", { move_wrep00001: dash.reports }, "move-reports-full"],
    ];
    for (const [op, changes, error] of cases) {
      const said = await save(form(op, { ...changes, name: `${P}source renamed` }));
      expect(said, `${op} → ${JSON.stringify(changes)}`).toBe(`REDIRECT /dashboard/custom/${dash.source}?error=${error}`);
      // Not even the rest of the form is saved.
      expect(await nameOf(dash.source)).toBe(`${P}source`);
    }
    expect(await widgetsOf(dash.source)).toEqual(before.source);
    expect(await widgetsOf(dash.bens)).toEqual(before.bens);
    expect(await widgetsOf(dash.full)).toEqual(before.full);
    expect(await widgetsOf(dash.reports)).toEqual(before.reports);
    // A widget (not a report) still fits on the dashboard full of reports.
    expect(await save(form("move:wmode0001", { move_wmode0001: dash.reports }))).toContain("saved=moved");
  });

  it("lets no one else move a widget off the owner's dashboard", async () => {
    session.userId = ben;
    const before = await widgetsOf(dash.source);
    // Ben posts Ana's dashboard, moving its widget to his own.
    expect(await save(form("move:wmode0001", { move_wmode0001: dash.bens }))).toBe("REDIRECT /dashboard");
    expect(await widgetsOf(dash.source)).toEqual(before);
    expect((await widgetsOf(dash.bens)).map((w) => w.id)).toEqual(["wben00001"]);
  });
});
