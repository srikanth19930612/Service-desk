// Phase 305: Pick up takes unassigned requests only. A request another technician holds (one who may
// have taken it after the page was drawn) is refused, naming them; Assign can still give it to anyone.
// Two people picking up the same request at once: one gets it, the other is told who did.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createRequest, updateRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p305.int.test";
const P = "INTP305 ";
let requesterId = "";
let ann: Actor;
let ben: Actor;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const all = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: all } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: all } }, { subject: { contains: P } }] } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: all } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

async function unassigned(subject: string) {
  const r = await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId } as never, ann, { source: "console" });
  // Whatever automatic assignment did, the test starts from an unassigned request.
  await db.request.update({ where: { id: r.id }, data: { technicianId: null } });
  return r.id;
}

const technicianOf = async (id: string) => (await db.request.findUniqueOrThrow({ where: { id }, select: { technicianId: true } })).technicianId;
const pickUp = (id: string, who: Actor) => updateRequest(id, { technicianId: who.id }, who, { pickUp: true });

beforeAll(async () => {
  await cleanup();
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P305 Requester" } })).id;
  const a = await db.user.create({ data: { email: `ann${MARK}`, name: "P305 Ann", userType: "TECHNICIAN" } });
  const b = await db.user.create({ data: { email: `ben${MARK}`, name: "P305 Ben", userType: "TECHNICIAN" } });
  ann = { id: a.id, name: a.name, type: "user" };
  ben = { id: b.id, name: b.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("Pick up", () => {
  it("takes an unassigned request, and again one already the person's own", async () => {
    const id = await unassigned("Badge reader");
    await pickUp(id, ann);
    expect(await technicianOf(id)).toBe(ann.id);
    await expect(pickUp(id, ann)).resolves.toBeTruthy();
    expect(await technicianOf(id)).toBe(ann.id);
  });

  it("refuses a request someone else holds, naming them; Assign still gives it to anyone", async () => {
    const id = await unassigned("Projector");
    await pickUp(id, ann);
    await expect(pickUp(id, ben)).rejects.toThrow("Already assigned to P305 Ann. Use Assign to give it to someone else.");
    expect(await technicianOf(id)).toBe(ann.id);
    await updateRequest(id, { technicianId: ben.id }, ann);
    expect(await technicianOf(id)).toBe(ben.id);
  });

  it("gives a request two people pick up at once to one of them only", async () => {
    const id = await unassigned("Scanner");
    const [a, b] = await Promise.allSettled([pickUp(id, ann), pickUp(id, ben)]);
    const won = [a, b].filter((r) => r.status === "fulfilled");
    const lost = [a, b].filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    const winner = a.status === "fulfilled" ? ann : ben;
    expect(String(lost[0].reason?.message)).toBe(`Already assigned to ${winner.name}. Use Assign to give it to someone else.`);
    expect(await technicianOf(id)).toBe(winner.id);
  });
});
