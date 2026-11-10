import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { appUrl, enqueueEmail } from "@/lib/mail/outbox";
import { markAllRead, markRead, unreadCount } from "@/lib/notifications";
import { createRequest, type Actor } from "@/lib/requests/service";
import { globalSearch } from "@/lib/search";
import { getSetting } from "@/lib/settings";

const MARK = "@p9.int.test";
let requesterId: string;
let techId: string;
let actor: Actor;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { toAddresses: { hasSome: [`req${MARK}`, `tech${MARK}`] } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

const viewer = (id: string, scope: "ALL" | "OWN" | null): CurrentUser => ({
  id,
  email: "x",
  name: "x",
  userType: "TECHNICIAN",
  siteId: null,
  groupIds: [],
  siteIds: [],
  grants: scope ? [{ module: "requests", action: "view", scope }] : [],
});

beforeAll(async () => {
  await cleanup();
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P9 Requester" } })).id;
  const tech = await db.user.create({ data: { email: `tech${MARK}`, name: "P9 Tech", userType: "TECHNICIAN" } });
  techId = tech.id;
  actor = { id: tech.id, name: tech.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("global search", () => {
  it("finds requests by words and by reference, within the person's scope", async () => {
    const mine = await createRequest({ kind: "INCIDENT", subject: "P9 zebra keyboard sticks", requesterId, technicianId: techId }, actor, { source: "console" });
    // Raised by the requester themselves, so it is not the technician's own.
    const other = await createRequest({ kind: "INCIDENT", subject: "P9 zebra monitor flickers", requesterId }, { id: requesterId, name: "P9 Requester", type: "user" }, { source: "portal" });
    const settings = await getSetting("requests");
    const titles = async (user: CurrentUser, q: string) => (await globalSearch(user, q)).find((g) => g.key === "requests")?.hits.map((h) => h.title) ?? [];

    expect((await titles(viewer(techId, "ALL"), "p9 zebra")).sort()).toEqual(["P9 zebra keyboard sticks", "P9 zebra monitor flickers"]);
    // Narrow access: only what the person is assigned to (or raised).
    const other2 = viewer("someone-else", "OWN");
    expect(await titles(other2, "p9 zebra")).toEqual([]);
    expect(await titles({ ...viewer(techId, "OWN") }, "p9 zebra")).toEqual(["P9 zebra keyboard sticks"]);
    // No request access at all: no request group.
    expect((await globalSearch(viewer(techId, null), "p9 zebra")).find((g) => g.key === "requests")).toBeUndefined();

    // A reference finds the record and puts its group first.
    const ref = `${settings.incidentPrefix}${other.number}`;
    const byRef = await globalSearch(viewer(techId, "ALL"), ref);
    expect(byRef[0].key).toBe("requests");
    expect(byRef[0].hits.map((h) => h.href)).toContain(`/requests/${other.number}`);
    expect(mine.number).not.toBe(other.number);
  });
});

describe("in-app notifications", () => {
  it("are created with emails to known people, linking only to this site", async () => {
    const before = await unreadCount(techId);
    await enqueueEmail({ to: [`TECH${MARK}`, "stranger@example.com"], subject: "P9 Request assigned", text: `You have a new request.\n\n${appUrl()}/requests/7` });
    expect(await unreadCount(techId)).toBe(before + 1);
    const n = await db.notification.findFirstOrThrow({ where: { userId: techId }, orderBy: { createdAt: "desc" } });
    expect(n).toMatchObject({ title: "P9 Request assigned", body: "You have a new request.", link: "/requests/7" });

    // Password links never reach the bell.
    await enqueueEmail({ to: [`tech${MARK}`], subject: "P9 Reset", text: `${appUrl()}/reset-password?token=secret`, entityType: "User", entityId: techId });
    expect(await unreadCount(techId)).toBe(before + 1);

    // Someone else cannot mark it read; its owner can.
    expect(await markRead(requesterId, n.id)).toBeNull();
    expect(await unreadCount(techId)).toBe(before + 1);
    expect(await markRead(techId, n.id)).toBe("/requests/7");
    expect(await unreadCount(techId)).toBe(before);
    await enqueueEmail({ to: [`tech${MARK}`], subject: "P9 Another", text: "Plain" });
    await markAllRead(techId);
    expect(await unreadCount(techId)).toBe(0);
  });

  it("come with request emails, e.g. the requester's acknowledgement", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: "P9 acknowledged", requesterId }, actor, { source: "console" });
    const n = await db.notification.findFirst({ where: { userId: requesterId, entityId: r.id } });
    expect(n?.title).toContain("P9 acknowledged");
  });
});
