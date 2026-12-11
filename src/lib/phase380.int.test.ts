// Phase 380: saved reports on a custom dashboard. A report is run for the person looking at the
// dashboard, with their own rights, never the owner's: it shows only to someone who may open it
// (the reports view right, and the report is theirs or shared), its data in their own scope, and
// nothing of it (not even its name) to anyone else. The editor offers only reports the owner may
// open.
import { isValidElement } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { customNodes } from "@/app/(console)/custom-dashboard-nodes";
import { REPORT_NOT_AVAILABLE } from "@/app/(console)/dashboard-report-widget";
import type { CurrentUser } from "@/lib/auth/session";
import { customKey, parseInstances } from "@/lib/dashboards/instances";
import { reportAvailableTo, reportsFor } from "@/lib/dashboards/reports";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { ReportConfigSchema } from "@/lib/reports/config";
import { runReport } from "@/lib/reports/run";

const MARK = "P380 int";
const people: Record<string, CurrentUser> = {};
const report: Record<string, string> = {};
let dashboardId = "";
const CONFIG = ReportConfigSchema.parse({ dataset: "requests", type: "summary", groupBy: "priority", period: "all" });

const person = (id: string, name: string, grants: Grant[]): CurrentUser => ({
  id,
  email: `${name}@p380.int.test`,
  name,
  userType: "TECHNICIAN",
  siteId: null,
  grants,
  groupIds: [],
  siteIds: [],
});
const view = (...modules: string[]): Grant[] => modules.map((module) => ({ module, action: "view", scope: "ALL" }));

/** The text of a rendered tree (async components run). */
async function textOf(node: unknown): Promise<string> {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return (await Promise.all(node.map(textOf))).join(" ");
  if (node instanceof Promise) return textOf(await node);
  if (!isValidElement(node)) return "";
  const type = node.type as unknown;
  const props = node.props as Record<string, unknown>;
  if (typeof type === "function") return textOf(await (type as (p: unknown) => unknown)(props));
  return textOf(props.children);
}

async function cleanUp() {
  await db.dashboard.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.report.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.user.deleteMany({ where: { email: { endsWith: "@p380.int.test" } } });
}

beforeAll(async () => {
  await cleanUp();
  const make = async (name: string) => (await db.user.create({ data: { name: `${MARK} ${name}`, email: `${name}@p380.int.test`, userType: "TECHNICIAN" } })).id;
  people.owner = person(await make("owner"), "owner", view("reports", "requests"));
  people.other = person(await make("other"), "other", view("reports", "requests"));
  people.noReports = person(await make("noreports"), "noreports", view("requests"));
  people.noRequests = person(await make("norequests"), "norequests", view("reports"));
  report.private = (await db.report.create({ data: { name: `${MARK} private`, config: CONFIG, ownerId: people.owner.id } })).id;
  report.shared = (await db.report.create({ data: { name: `${MARK} shared`, config: CONFIG, ownerId: people.owner.id, isShared: true } })).id;
  const widgets = parseInstances([
    { kind: "report", reportId: report.private },
    { kind: "report", reportId: report.shared },
  ]);
  dashboardId = (await db.dashboard.create({ data: { name: `${MARK} board`, ownerId: people.owner.id, visibility: "PUBLIC", widgets } })).id;
});

afterAll(cleanUp);

/** Each report widget's text as the person sees the dashboard. */
async function seen(u: CurrentUser) {
  const widgets = parseInstances((await db.dashboard.findUniqueOrThrow({ where: { id: dashboardId } })).widgets);
  const node = await customNodes(u, widgets, { siteId: "", groupId: "", frame: customKey(dashboardId) });
  const [priv, shared] = await Promise.all(widgets.map((w) => textOf(node(w))));
  return { priv, shared };
}

describe("Phase 380: saved reports on custom dashboards", () => {
  it("shows each report only to those who may open it, and nothing of it to others", async () => {
    const owner = await seen(people.owner);
    expect(owner.priv).toContain(`${MARK} private`);
    expect(owner.priv).toContain("Open the report");
    expect(owner.shared).toContain(`${MARK} shared`);

    const other = await seen(people.other);
    expect(other.priv).toContain(REPORT_NOT_AVAILABLE);
    expect(other.priv).not.toContain(`${MARK} private`);
    expect(other.shared).toContain(`${MARK} shared`);

    const noReports = await seen(people.noReports);
    expect(noReports.priv).toContain(REPORT_NOT_AVAILABLE);
    expect(noReports.shared).toContain(REPORT_NOT_AVAILABLE);
    expect(noReports.shared).not.toContain(`${MARK} shared`);
  });

  it("runs the report as the viewer: their own scope and rights, not the owner's", async () => {
    const outcome = await runReport(CONFIG, people.owner);
    expect(outcome.ok).toBe(true);
    if (outcome.ok && outcome.result.kind === "summary") expect((await seen(people.owner)).shared).toContain(`${outcome.result.total!.toLocaleString("en-IN")} records`);
    // May open the report, may not see requests: the report says so, without numbers.
    const noRequests = await seen(people.noRequests);
    expect(noRequests.shared).toContain("You do not have access to requests.");
    expect(noRequests.shared).not.toContain("records");
  });

  it("offers in the editor only the reports the owner may open", async () => {
    const ids = async (u: CurrentUser) => new Set((await reportsFor(u)).filter((r) => r.name.startsWith(MARK)).map((r) => r.id));
    expect(await ids(people.owner)).toEqual(new Set([report.private, report.shared]));
    expect(await ids(people.other)).toEqual(new Set([report.shared]));
    expect(await ids(people.noReports)).toEqual(new Set());
    expect(await reportAvailableTo(people.other, report.private)).toBe(false);
    expect(await reportAvailableTo(people.other, report.shared)).toBe(true);
    expect(await reportAvailableTo(people.owner, report.private)).toBe(true);
    expect(await reportAvailableTo(people.noReports, report.shared)).toBe(false);
    expect(await reportAvailableTo(people.owner, "cmxxxxxxxxxxxxxxxxxxxxxxx")).toBe(false);
  });
});
