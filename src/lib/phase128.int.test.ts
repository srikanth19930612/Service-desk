// Phase 128: a request linked to a release carries its relation (started the release, or caused
// by it); linking again only changes the relation, and unlinking removes the row.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createRelease } from "@/lib/releases/service";
import { linkRelease, unlinkRelease } from "@/lib/requests/associations";
import { createRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p128.int.test";
const P = "INTP128 ";
let actor: Actor;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const entities = [...reqs.map((r) => r.id), ...releases.map((r) => r.id)];
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: entities } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: entities } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `tech${MARK}`, name: "P128 Tech", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a request's relation to a release", () => {
  it("is stored with the link, changed by linking again, and gone with the link", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}Outage`, requesterId: actor.id! }, actor);
    const release = await createRelease({ title: `${P}Hotfix` }, actor);
    await linkRelease(r.id, release.number, actor, "CAUSED");
    const link = () => db.requestRelease.findUnique({ where: { requestId_releaseId: { requestId: r.id, releaseId: release.id } } });
    expect((await link())?.kind).toBe("CAUSED");
    await linkRelease(r.id, release.number, actor);
    expect((await link())?.kind).toBe("INITIATED");
    expect(await db.requestRelease.count({ where: { requestId: r.id } })).toBe(1);
    await unlinkRelease(r.id, release.id, actor);
    expect(await link()).toBeNull();
  });
});
