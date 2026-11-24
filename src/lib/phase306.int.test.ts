// Phase 306: Pick up on problems (technician), changes (change owner) and releases (release
// engineer) takes only one nobody else holds, as Phase 305 made it for requests: one someone else
// holds is refused, naming them, while Assign can still give it to anyone; two people picking up at
// once leave it with one of them.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange, updateChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { createProblem, updateProblem } from "@/lib/problems/service";
import { createRelease, updateRelease } from "@/lib/releases/service";

const MARK = "@p306.int.test";
const P = "INTP306 ";
type Who = { id: string; name: string; type: "user" };
let ann: Who;
let ben: Who;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((x) => x.id);
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const records = [...releases, ...changes, ...problems].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: records } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: records } }, { subject: { contains: P } }] } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

type Kind = {
  name: string;
  /** A new record nobody holds. */
  make: (title: string) => Promise<string>;
  /** Who holds it. */
  holder: (id: string) => Promise<string | null>;
  /** Give it to `to`, as Pick up (pickUp) or as Assign. */
  give: (id: string, to: Who, by: Who, pickUp: boolean) => Promise<unknown>;
};

const KINDS: Kind[] = [
  {
    name: "a problem (its technician)",
    make: async (title) => {
      const p = await createProblem({ title: `${P}${title}` }, ann);
      await db.problem.update({ where: { id: p.id }, data: { technicianId: null } });
      return p.id;
    },
    holder: async (id) => (await db.problem.findUniqueOrThrow({ where: { id } })).technicianId,
    give: (id, to, by, pickUp) => updateProblem(id, { technicianId: to.id }, by, { pickUp }),
  },
  {
    name: "a change (its owner)",
    make: async (title) => {
      const workflowId = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
      const c = (await createChange({ title: `${P}${title}`, workflowId }, ann, { canChooseWorkflow: true })).change;
      await db.change.update({ where: { id: c.id }, data: { ownerId: null } });
      return c.id;
    },
    holder: async (id) => (await db.change.findUniqueOrThrow({ where: { id } })).ownerId,
    give: (id, to, by, pickUp) => updateChange(id, { ownerId: to.id }, by, { pickUp }),
  },
  {
    name: "a release (its engineer)",
    make: async (title) => {
      const r = await createRelease({ title: `${P}${title}` }, ann);
      await db.release.update({ where: { id: r.id }, data: { engineerId: null } });
      return r.id;
    },
    holder: async (id) => (await db.release.findUniqueOrThrow({ where: { id } })).engineerId,
    give: (id, to, by, pickUp) => updateRelease(id, { engineerId: to.id }, by, { pickUp }),
  },
];

beforeAll(async () => {
  await cleanup();
  const a = await db.user.create({ data: { email: `ann${MARK}`, name: "P306 Ann", userType: "TECHNICIAN" } });
  const b = await db.user.create({ data: { email: `ben${MARK}`, name: "P306 Ben", userType: "TECHNICIAN" } });
  ann = { id: a.id, name: a.name, type: "user" };
  ben = { id: b.id, name: b.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe.each(KINDS)("Pick up on $name", (k) => {
  it("takes it while nobody holds it, and again by its own holder", async () => {
    const id = await k.make("Free");
    await k.give(id, ann, ann, true);
    expect(await k.holder(id)).toBe(ann.id);
    await expect(k.give(id, ann, ann, true)).resolves.toBeTruthy();
    expect(await k.holder(id)).toBe(ann.id);
  });

  it("refuses one someone else holds, naming them; Assign still gives it to anyone", async () => {
    const id = await k.make("Held");
    await k.give(id, ann, ann, true);
    await expect(k.give(id, ben, ben, true)).rejects.toThrow("Already assigned to P306 Ann. Use Assign to give it to someone else.");
    expect(await k.holder(id)).toBe(ann.id);
    await k.give(id, ben, ann, false);
    expect(await k.holder(id)).toBe(ben.id);
  });

  it("leaves it with one of two people picking it up at once", async () => {
    const id = await k.make("Race");
    const [a, b] = await Promise.allSettled([k.give(id, ann, ann, true), k.give(id, ben, ben, true)]);
    expect([a, b].filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = [a, b].find((r): r is PromiseRejectedResult => r.status === "rejected")!;
    const winner = a.status === "fulfilled" ? ann : ben;
    expect(String(lost.reason?.message)).toBe(`Already assigned to ${winner.name}. Use Assign to give it to someone else.`);
    expect(await k.holder(id)).toBe(winner.id);
  });
});
