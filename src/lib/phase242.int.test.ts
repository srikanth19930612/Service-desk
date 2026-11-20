// Phase 242: the request list's view menu in the reference's sections, on real requests: every view
// the sections and the foot offer opens for a technician, the Shared requests views hold what was
// shared with them, and the foot's Trash and Archived requests hold the trashed and archived ones.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadUserContext } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { buildListWhere, parseListParams, VIEWS, type ViewKey } from "@/lib/requests/queries";
import { createRequest } from "@/lib/requests/service";
import { requestViewSections } from "@/lib/requests/view-menu";

const MARK = "@p242.int.test";
const P = "INTP242 ";
let techId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: uids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

const status = async (key: string) => (await db.status.findUniqueOrThrow({ where: { systemKey: key } })).id;

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P242 tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  techId = t.id;
  const other = (await db.user.create({ data: { email: `other${MARK}`, name: "P242 other", userType: "TECHNICIAN" } })).id;
  const requester = (await db.user.create({ data: { email: `requester${MARK}`, name: "P242 requester", userType: "REQUESTER" } })).id;
  const actor = { id: t.id, name: t.name, type: "user" as const };
  const make = async (name: string, data: Record<string, unknown>) => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}${name}`, requesterId: requester }, actor);
    await db.request.update({ where: { id: r.id }, data });
  };
  await make("shared open", { technicianId: other, shares: { create: { userId: t.id } } });
  await make("shared closed", { technicianId: other, statusId: await status("closed"), shares: { create: { userId: t.id } } });
  await make("trashed", { isDeleted: true });
  await make("archived", { archivedAt: new Date() });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

async function inView(view: ViewKey) {
  const ctx = await loadUserContext(techId);
  const where = buildListWhere(ctx!, parseListParams({ view }));
  const rows = await db.request.findMany({ where: { AND: [where!, { subject: { startsWith: P } }] }, select: { subject: true } });
  return rows.map((r) => r.subject.slice(P.length)).sort();
}

const links = (Object.keys(VIEWS) as ViewKey[]).map((key) => ({ key, label: VIEWS[key], href: `/requests?view=${key}` }));
const { publicViews, shared, foot } = requestViewSections(links);

describe("the request list's view menu sections", () => {
  it("offers only views that open", async () => {
    for (const v of [...publicViews, ...shared, ...foot]) await expect(inView(v.key as ViewKey), v.key).resolves.toBeInstanceOf(Array);
  });

  it("holds what was shared with the person under Shared requests", async () => {
    expect(shared.map((v) => v.key)).toEqual(["pending_shared", "shared"]);
    expect(await inView("pending_shared")).toEqual(["shared open"]);
    expect(await inView("shared")).toEqual(["shared closed", "shared open"]);
  });

  it("keeps the trashed and archived requests at the foot, and out of the public views", async () => {
    expect(foot.map((v) => v.key)).toEqual(["trash", "archived"]);
    expect(await inView("trash")).toEqual(["trashed"]);
    expect(await inView("archived")).toEqual(["archived"]);
    expect(await inView("all")).toEqual(["shared closed", "shared open"]);
  });
});
