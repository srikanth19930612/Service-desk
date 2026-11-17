// Phase 233: the request list's Data export (CSV) on real requests: all data whatever the view, the
// current view (as before), and the ticked requests, which stay within the view and the person's scope.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadUserContext } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { exportHref } from "@/lib/requests/export-scope";
import { requestExportWhere } from "@/lib/requests/export-where";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p233.int.test";
const P = "INTP233 ";
const ids: Record<string, string> = {};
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

/** The subjects of this test's requests an export address takes. */
async function exported(href: string) {
  const ctx = await loadUserContext(techId);
  const read = await requestExportWhere(ctx!, new URL(`http://x${href}`).searchParams);
  if (!read) return null;
  const rows = await db.request.findMany({ where: { AND: [read.where, { subject: { startsWith: P } }] }, select: { subject: true }, orderBy: { subject: "asc" } });
  return rows.map((r) => r.subject.slice(P.length));
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P233 Tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P233 Requester", userType: "REQUESTER" } });
  techId = t.id;
  const actor = { id: t.id, name: t.name, type: "user" as const };
  for (const key of ["mine one", "mine two", "other"]) ids[key] = (await createRequest({ kind: "INCIDENT", subject: `${P}${key}`, requesterId: requester.id }, actor)).id;
  // Two are the tech's own: they show in "My open requests".
  await db.request.updateMany({ where: { id: { in: [ids["mine one"], ids["mine two"]] } }, data: { technicianId: t.id } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the request list's data export", () => {
  it("takes the current view, as before", async () => {
    expect(await exported(exportHref("view", "?view=mine"))).toEqual(["mine one", "mine two"]);
    expect(await exported(exportHref("view", `?view=all&q=${encodeURIComponent(`${P}other`)}`))).toEqual(["other"]);
  });

  it("takes all data whatever the view", async () => {
    expect(await exported(exportHref("all", "?view=mine&q=nothing-matches"))).toEqual(["mine one", "mine two", "other"]);
  });

  it("takes the ticked requests, only those within the current view", async () => {
    expect(await exported(exportHref("selected", "?view=mine", [ids["mine two"]]))).toEqual(["mine two"]);
    // A ticked id outside the view (or an unknown one) is left out.
    expect(await exported(exportHref("selected", "?view=mine", [ids["mine one"], ids.other, "nosuchid"]))).toEqual(["mine one"]);
    expect(await exported(exportHref("selected", "?view=mine", []))).toEqual([]);
  });
});
