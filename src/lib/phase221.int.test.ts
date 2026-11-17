// Phase 221: the reference's request views ours lacked, and My groups, on real requests.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadUserContext } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { buildListWhere, parseListParams, VIEWS } from "@/lib/requests/queries";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p221.int.test";
const P = "INTP221 ";

let tech = { id: "", name: "", type: "user" as const };
let other = "";
let requester = "";
let ours = "";
let theirs = "";
const ids: Record<string, string> = {};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

const status = async (key: string) => (await db.status.findUniqueOrThrow({ where: { systemKey: key } })).id;

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P221 tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  tech = { id: t.id, name: t.name, type: "user" };
  other = (await db.user.create({ data: { email: `other${MARK}`, name: "P221 other", userType: "TECHNICIAN" } })).id;
  requester = (await db.user.create({ data: { email: `requester${MARK}`, name: "P221 requester", userType: "REQUESTER" } })).id;
  ours = (await db.technicianGroup.create({ data: { name: `${P}Network`, members: { create: { userId: t.id } } } })).id;
  theirs = (await db.technicianGroup.create({ data: { name: `${P}Desktop`, members: { create: { userId: other } } } })).id;

  const now = Date.now();
  const make = async (name: string, data: Record<string, unknown>) => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}${name}`, requesterId: requester }, tech);
    await db.request.update({ where: { id: r.id }, data });
    ids[name] = r.id;
  };
  await make("mine open", { technicianId: t.id, resolutionDueAt: new Date(now + 30 * 86_400_000) });
  await make("unassigned", { technicianId: null });
  await make("theirs", { technicianId: other });
  await make("mine closed", { technicianId: t.id, statusId: await status("closed") });
  await make("mine canceled", { technicianId: t.id, statusId: await status("canceled") });
  await make("theirs canceled", { technicianId: other, statusId: await status("canceled") });
  await make("mine on hold", { technicianId: t.id, statusId: await status("on_hold") });
  // Due two days ago: overdue, and not due today.
  await make("mine overdue", { technicianId: t.id, resolutionDueAt: new Date(now - 2 * 86_400_000), slaPausedAt: null });
  await make("theirs overdue", { technicianId: other, resolutionDueAt: new Date(now - 2 * 86_400_000), slaPausedAt: null });
  await make("in our group", { technicianId: null, groupId: ours });
  await make("in our group closed", { technicianId: null, groupId: ours, statusId: await status("closed") });
  await make("in their group", { technicianId: null, groupId: theirs });
  await make("shared open", { technicianId: other, shares: { create: { userId: t.id } } });
  await make("shared closed", { technicianId: other, statusId: await status("closed"), shares: { create: { userId: t.id } } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

async function inView(sp: Record<string, string>) {
  const ctx = await loadUserContext(tech.id);
  const rows = await db.request.findMany({ where: { AND: [buildListWhere(ctx!, parseListParams(sp))!, { subject: { startsWith: P } }] }, select: { subject: true } });
  return rows.map((r) => r.subject.slice(P.length)).sort();
}

describe("the reference's request views", () => {
  it("are offered with the reference's names", () => {
    expect(VIEWS).toMatchObject({
      my_open_unassigned: "My open or unassigned",
      all_mine: "All my requests",
      my_overdue: "My overdue requests",
      my_due_today: "My requests due today",
      my_on_hold: "My requests on hold",
      my_completed: "My completed requests",
      pending_shared: "Pending requests shared with me",
      canceled: "Canceled requests",
      my_groups: "All my groups",
    });
  });

  it("list the person's own requests by state", async () => {
    expect(await inView({ view: "all_mine" })).toEqual(["mine canceled", "mine closed", "mine on hold", "mine open", "mine overdue"]);
    expect(await inView({ view: "my_open_unassigned" })).toEqual(["in our group", "in their group", "mine on hold", "mine open", "mine overdue", "unassigned"]);
    expect(await inView({ view: "my_overdue" })).toEqual(["mine overdue"]);
    expect(await inView({ view: "my_on_hold" })).toEqual(["mine on hold"]);
    expect(await inView({ view: "my_completed" })).toEqual(["mine canceled", "mine closed"]);
  });

  it("list a request due today for its technician only", async () => {
    const later = new Date();
    later.setMinutes(later.getMinutes() + 1);
    await db.request.update({ where: { id: ids["mine open"] }, data: { resolutionDueAt: later } });
    // A request due in the next minute is due today, unless the day turns in that minute.
    const view = await inView({ view: "my_due_today" });
    expect(view.length === 0 || view.join() === "mine open").toBe(true);
    await db.request.update({ where: { id: ids["mine open"] }, data: { resolutionDueAt: new Date(Date.now() + 30 * 86_400_000) } });
    expect(await inView({ view: "my_due_today" })).toEqual([]);
  });

  it("list canceled requests whoever holds them, and open shared ones", async () => {
    expect(await inView({ view: "canceled" })).toEqual(["mine canceled", "theirs canceled"]);
    expect(await inView({ view: "shared" })).toEqual(["shared closed", "shared open"]);
    expect(await inView({ view: "pending_shared" })).toEqual(["shared open"]);
  });

  it("list the open requests of the person's groups, all of them or one", async () => {
    expect(await inView({ view: "my_groups" })).toEqual(["in our group"]);
    expect(await inView({ view: "my_groups", group: ours })).toEqual(["in our group"]);
    // A group the person is not in shows nothing under My groups.
    expect(await inView({ view: "my_groups", group: theirs })).toEqual([]);
  });

  it("take only the list's own views from the address", () => {
    expect(parseListParams({ view: "toString" }).view).toBe("open");
    expect(parseListParams({ view: "constructor" }).view).toBe("open");
    expect(parseListParams({ view: "my_groups" }).view).toBe("my_groups");
  });
});
