// Phase 257: the reference's Delegation settings on the real database: delegation off counts for
// nothing and sets nothing up (ending still works); who may set it up; and the original approver
// waiting while a delegate who can act covers, but never when the delegate cannot.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { actingFor, addDelegation, approverIdsFor, delegatesOf, delegatorsOf, endDelegation } from "@/lib/delegation";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p257.int.test";
const people = { approver: "", delegate: "", tech: "", requester: "", other: "" };
let original: Awaited<ReturnType<typeof getSetting<"delegation">>>;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  await db.approvalDelegation.deleteMany({ where: { OR: [{ delegatorId: { in: ids } }, { delegateId: { in: ids } }] } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

const hour = 3_600_000;
const span = (from: number, to: number) => ({ startsAt: new Date(Date.now() + from * hour), endsAt: new Date(Date.now() + to * hour) });

beforeAll(async () => {
  await cleanup();
  original = await getSetting("delegation");
  for (const key of Object.keys(people) as (keyof typeof people)[]) {
    people[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P257 ${key}`, userType: key === "requester" ? "REQUESTER" : "TECHNICIAN" } })).id;
  }
  await addDelegation(people.approver, { delegateId: people.delegate, ...span(-1, 24), reason: null });
});

afterAll(async () => {
  await saveSetting("delegation", original);
  await cleanup();
  await db.$disconnect();
});

describe("delegation settings", () => {
  it("default to how delegation worked: both the approver and the delegate decide", async () => {
    await saveSetting("delegation", { ...original, enabled: true, technicians: true, requesters: true, originalApproverActs: true });
    expect(await actingFor(db, people.approver, people.approver)).toEqual({ onBehalfOf: null });
    expect(await actingFor(db, people.approver, people.delegate)).toEqual({ onBehalfOf: "P257 approver" });
    expect(await approverIdsFor(db, people.approver)).toEqual([people.approver]);
    expect((await approverIdsFor(db, people.delegate)).sort()).toEqual([people.delegate, people.approver].sort());
  });

  it("let only the delegate decide while they can, when the original approver may not act", async () => {
    await saveSetting("delegation", { ...original, enabled: true, originalApproverActs: false });
    expect(await actingFor(db, people.approver, people.approver)).toBeNull();
    expect(await actingFor(db, people.approver, people.delegate)).toEqual({ onBehalfOf: "P257 approver" });
    expect(await approverIdsFor(db, people.approver)).toEqual([]);
    // Once the delegation is over, the approver decides again.
    const later = new Date(Date.now() + 48 * hour);
    expect(await actingFor(db, people.approver, people.approver, later)).toEqual({ onBehalfOf: null });
    // A delegate who can no longer sign in leaves it with the approver, not with nobody.
    await db.user.update({ where: { id: people.delegate }, data: { loginEnabled: false } });
    try {
      expect(await actingFor(db, people.approver, people.approver)).toEqual({ onBehalfOf: null });
      expect(await approverIdsFor(db, people.approver)).toEqual([people.approver]);
    } finally {
      await db.user.update({ where: { id: people.delegate }, data: { loginEnabled: true } });
    }
  });

  it("count delegations for nothing when turned off, set none up, and still end them", async () => {
    await saveSetting("delegation", { ...original, enabled: false });
    expect(await delegatorsOf(db, people.delegate)).toEqual([]);
    expect(await delegatesOf(db, [people.approver])).toEqual([]);
    expect(await actingFor(db, people.approver, people.delegate)).toBeNull();
    expect(await actingFor(db, people.approver, people.approver)).toEqual({ onBehalfOf: null });
    expect(await approverIdsFor(db, people.delegate)).toEqual([people.delegate]);
    await expect(addDelegation(people.tech, { delegateId: people.other, ...span(1, 5), reason: null })).rejects.toThrow("Approval delegation is turned off.");
    const later = await db.approvalDelegation.create({ data: { delegatorId: people.other, delegateId: people.tech, ...span(10, 20) } });
    await endDelegation(people.other, later.id);
    expect(await db.approvalDelegation.count({ where: { id: later.id } })).toBe(0);
  });

  it("let only the kinds of people allowed set one up", async () => {
    await saveSetting("delegation", { ...original, enabled: true, technicians: true, requesters: false, originalApproverActs: true });
    await expect(addDelegation(people.requester, { delegateId: people.other, ...span(1, 5), reason: null })).rejects.toThrow("Requesters cannot set up delegation.");
    await expect(addDelegation(people.tech, { delegateId: people.other, ...span(1, 5), reason: null })).resolves.toMatchObject({ delegatorId: people.tech });
    await saveSetting("delegation", { ...original, enabled: true, technicians: false, requesters: true, originalApproverActs: true });
    await expect(addDelegation(people.other, { delegateId: people.tech, ...span(30, 40), reason: null })).rejects.toThrow("Technicians cannot set up delegation.");
    // Those already set up keep running.
    expect(await actingFor(db, people.approver, people.delegate)).toEqual({ onBehalfOf: "P257 approver" });
  });
});
