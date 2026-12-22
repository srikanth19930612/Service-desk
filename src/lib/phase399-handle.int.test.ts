// Phase 399: who may mark a requester's escalation handled from the console request page. Anyone
// who may edit the request; otherwise only the people it went to and the active members of the
// group it went to, even when their role only lets them view the request. Everyone else is refused,
// and an archived request is read-only for the recipients too.
// Signed in for real (session cookie), so the console guard and the request scope run as they do live.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { handleEscalationAction } from "@/app/(console)/requests/[number]/actions";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";
import { createRequest } from "@/lib/requests/service";

const jar = vi.hoisted(() => ({ token: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "sd_session" && jar.token ? { name, value: jar.token } : undefined) }),
  headers: async () => new Headers({ "x-sd-area": "console" }),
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

const MARK = "@p399h.int.test";
const P = "INTP399H ";
const VIEW_ROLE = `${P}View requests only`;
type Person = "editor" | "named" | "member" | "stranger" | "requester";
const tokens = {} as Record<Person, string>;
const ids = {} as Record<Person, string>;
let groupId = "";

const signedInAs = (key: Person) => {
  jar.token = tokens[key];
};
const handle = (requestId: string, note: string) => {
  const f = new FormData();
  f.set("note", note);
  return handleEscalationAction(requestId, undefined, f);
};
const isOpen = async (id: string) => Boolean((await db.request.findUniqueOrThrow({ where: { id } })).escalationRaisedAt);

/** An open escalation that went to the named technician and the group, as raising one leaves it. */
async function escalated(subject: string) {
  const r = await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId: ids.requester }, { id: ids.requester, name: "P399H requester", type: "user" });
  await db.request.update({
    where: { id: r.id },
    data: { escalationRaisedAt: new Date(), escalationRaisedById: ids.requester, escalationReason: "Too slow", escalationToIds: [ids.named], escalationToGroupId: groupId },
  });
  return r;
}

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const reqs = (await db.request.findMany({ where: { OR: [{ subject: { startsWith: P } }, { requesterId: { in: uids } }] }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityType: "Request", entityId: { in: reqs } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityType: "Request", entityId: { in: reqs } } });
  await db.notification.deleteMany({ where: { OR: [{ userId: { in: uids } }, { entityType: "Request", entityId: { in: reqs } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.session.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.role.deleteMany({ where: { name: VIEW_ROLE } });
}

beforeAll(async () => {
  await cleanup();
  const roleId = async (name: string) => (await db.role.findUniqueOrThrow({ where: { name } })).id;
  const viewOnly = (await db.role.create({ data: { name: VIEW_ROLE, permissions: { create: [{ module: "requests", action: "view" }] } } })).id;
  const make = async (key: Person, userType: "TECHNICIAN" | "REQUESTER", role: string) => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P399H ${key}`, userType, roles: { create: { roleId: role } } } });
    tokens[key] = `p399h-${key}-${u.id}`;
    await db.session.create({ data: { userId: u.id, tokenHash: hashToken(tokens[key]), expiresAt: new Date(Date.now() + 3_600_000) } });
    ids[key] = u.id;
  };
  await make("editor", "TECHNICIAN", await roleId("Administrator"));
  await make("named", "TECHNICIAN", viewOnly);
  await make("member", "TECHNICIAN", viewOnly);
  await make("stranger", "TECHNICIAN", viewOnly);
  await make("requester", "REQUESTER", await roleId("Requester"));
  groupId = (await db.technicianGroup.create({ data: { name: `${P}Escalations`, members: { create: [{ userId: ids.member }] } } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("marking a requester's escalation handled", () => {
  it("is refused to a technician who may only view the request and was not told of it", async () => {
    const r = await escalated("Stranger");
    signedInAs("stranger");
    expect(await handle(r.id, "Not mine")).toEqual({ error: "You cannot edit this request." });
    expect(await isOpen(r.id)).toBe(true);
    expect(await db.auditLog.count({ where: { entityId: r.id, action: "request.escalation_handled" } })).toBe(0);
  });

  it("is allowed to the technician it was sent to, and to a member of its group, without the right to edit", async () => {
    for (const who of ["named", "member"] as const) {
      const r = await escalated(`Handled by ${who}`);
      signedInAs(who);
      expect(await handle(r.id, "Called them back.")).toEqual({ ok: true, message: "Escalation marked handled." });
      expect(await isOpen(r.id)).toBe(false);
      const [entry] = await db.auditLog.findMany({ where: { entityId: r.id, action: "request.escalation_handled" } });
      expect(entry.actorId).toBe(ids[who]);
      expect(entry.changes).toEqual({ note: "Called them back." });
    }
  });

  it("is allowed to anyone who may edit the request", async () => {
    const r = await escalated("Editor");
    signedInAs("editor");
    expect((await handle(r.id, ""))?.ok).toBe(true);
    expect(await isOpen(r.id)).toBe(false);
  });

  it("is refused to the recipients once the request is archived, and to the requester in the console", async () => {
    const r = await escalated("Archived");
    await db.request.update({ where: { id: r.id }, data: { archivedAt: new Date() } });
    for (const who of ["named", "member"] as const) {
      signedInAs(who);
      expect(await handle(r.id, "Late")).toEqual({ error: "You cannot edit this request." });
    }
    expect(await isOpen(r.id)).toBe(true);

    const own = await escalated("Requester");
    signedInAs("requester");
    await expect(handle(own.id, "Mine")).rejects.toThrow("REDIRECT:/portal");
    expect(await isOpen(own.id)).toBe(true);
  });
});
