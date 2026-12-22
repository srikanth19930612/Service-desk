// Phase 402: the marks the request list and an open request poll to tell whether what they show has
// changed. The list's covers every request the person may see; the request's covers the request and
// its history. They change for a new request, a reply, a field change and work recorded on the
// request, and not otherwise; and nobody learns of a request they may not see.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { loadUserContext } from "@/lib/auth/user-context";
import { listMark, requestMark } from "@/lib/requests/live";
import { addComment, createRequest, updateRequest, type Actor } from "@/lib/requests/service";
import { recordHistory } from "@/lib/requests/history";

const MARK = "@p402.int.test";
const P = "INTP402 ";
let actor: Actor;
let requesterId = "";
type Ctx = NonNullable<Awaited<ReturnType<typeof loadUserContext>>>;
let admin: Ctx;
let requester: Ctx;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: ids } }, { subject: { startsWith: P } }] }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.userRole.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const role = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P402 Tech", userType: "TECHNICIAN", roles: { create: { roleId: role.id } } } });
  actor = { id: t.id, name: t.name, type: "user" };
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P402 Requester" } })).id;
  admin = (await loadUserContext(t.id))!;
  requester = (await loadUserContext(requesterId))!;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const tick = () => new Promise((r) => setTimeout(r, 5));

describe("the request list's mark", () => {
  it("stays while nothing changes, and changes for a new request and for a reply", async () => {
    const before = await listMark(admin);
    expect(await listMark(admin)).toBe(before);
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}New one`, requesterId }, actor, { source: "console" });
    const afterNew = await listMark(admin);
    expect(afterNew).not.toBe(before);
    await tick();
    await addComment(r.id, { kind: "REQUESTER_MESSAGE", body: "Any news?", authorEmail: `req${MARK}` }, { id: requesterId, name: "P402 Requester", type: "user" });
    expect(await listMark(admin)).not.toBe(afterNew);
  });

  it("covers only what the person may see", async () => {
    // The requester sees their own requests only: a request of someone else's changes nothing for them.
    const before = await listMark(requester);
    const otherId = (await db.user.create({ data: { email: `other${MARK}`, name: "P402 Other" } })).id;
    await createRequest({ kind: "INCIDENT", subject: `${P}Not theirs`, requesterId: otherId }, actor, { source: "console" });
    expect(await listMark(requester)).toBe(before);
  });
});

describe("an open request's mark", () => {
  it("changes for a field, a reply and work recorded on it, and is null for a request one may not see", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}Open one`, requesterId }, actor, { source: "console" });
    const first = await requestMark(admin, r.id);
    expect(first).not.toBeNull();
    expect(await requestMark(admin, r.id)).toBe(first);
    await tick();
    await updateRequest(r.id, { subject: `${P}Open one, renamed` }, actor);
    const second = await requestMark(admin, r.id);
    expect(second).not.toBe(first);
    await tick();
    await addComment(r.id, { kind: "NOTE", body: "Checked the cable.", isPublic: false }, actor);
    const third = await requestMark(admin, r.id);
    expect(third).not.toBe(second);
    await tick();
    // Work that does not change the request row itself, only its history (a task, a worklog).
    await recordHistory(db, r.id, actor, "task.created", { detail: "Swap the cable" });
    expect(await requestMark(admin, r.id)).not.toBe(third);

    const otherId = (await db.user.findFirstOrThrow({ where: { email: `other${MARK}` } })).id;
    const theirs = await createRequest({ kind: "INCIDENT", subject: `${P}Someone else's`, requesterId: otherId }, actor, { source: "console" });
    expect(await requestMark(requester, theirs.id)).toBeNull();
  });
});
