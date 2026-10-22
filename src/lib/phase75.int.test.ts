// Phase 75: a service request's SLA picked by the person (Request settings), and the switch
// that leaves technicians out of the requester list.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { serviceSla } from "@/lib/requests/sla";
import { createRequest, RequestError, updateRequest, type Actor } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p75.int.test";
const P = "INTP75 ";
let tech: Actor;
let requesterId = "";
let original: Awaited<ReturnType<typeof getSetting<"requests">>>;
const sla: Record<string, string> = {};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.sla.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

const set = (over: Partial<typeof original>) => saveSetting("requests", { ...original, ...over });
const newSr = (subject: string, slaId?: string) => createRequest({ kind: "SERVICE_REQUEST", subject: `${P}${subject}`, requesterId, ...(slaId ? { slaId } : {}) }, tech, { source: "console" });
const slaOf = async (id: string) => db.request.findUniqueOrThrow({ where: { id }, select: { slaId: true, slaChosen: true } });

beforeAll(async () => {
  original = await getSetting("requests");
  await cleanup();
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P75 Tech", userType: "TECHNICIAN" } });
  tech = { id: t.id, name: t.name, type: "user" };
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P75 Requester" } })).id;
  // A condition SLA that matches "zzp75" first, a plain one to pick, and an incident SLA.
  sla.matched = (await db.sla.create({ data: { name: `${P}Matched`, kind: "SERVICE_REQUEST", sortOrder: -100, resolutionMinutes: 600, criteria: { match: "all", conditions: [{ field: "subject", operator: "contains", value: "zzp75" }] } } })).id;
  sla.picked = (await db.sla.create({ data: { name: `${P}Picked`, kind: "SERVICE_REQUEST", sortOrder: 9999, resolutionMinutes: 60, criteria: { match: "all", conditions: [{ field: "subject", operator: "contains", value: "never-matches-p75" }] } } })).id;
  sla.incident = (await db.sla.create({ data: { name: `${P}Incident`, kind: "INCIDENT", sortOrder: 9999, resolutionMinutes: 60 } })).id;
});

afterAll(async () => {
  await saveSetting("requests", original);
  await cleanup();
  await db.$disconnect();
});

describe("which SLA (the rule)", () => {
  const picked = { id: "p" };
  const matched = { id: "m" };
  it("follows the three modes and the conflict switch", () => {
    expect(serviceSla("CONDITION", false, picked, matched)).toEqual({ sla: matched, chosen: false });
    expect(serviceSla("USER", false, picked, matched)).toEqual({ sla: picked, chosen: true });
    expect(serviceSla("USER", false, null, matched)).toEqual({ sla: null, chosen: false });
    expect(serviceSla("BOTH", false, picked, matched)).toEqual({ sla: picked, chosen: true });
    expect(serviceSla("BOTH", true, picked, matched)).toEqual({ sla: matched, chosen: false });
    expect(serviceSla("BOTH", true, picked, null)).toEqual({ sla: picked, chosen: true });
    expect(serviceSla("BOTH", false, null, matched)).toEqual({ sla: matched, chosen: false });
  });
});

describe("service request SLA", () => {
  it("ignores a pick when conditions decide", async () => {
    await set({ srSlaMode: "CONDITION" });
    const r = await newSr("zzp75 laptop", sla.picked);
    expect(await slaOf(r.id)).toEqual({ slaId: sla.matched, slaChosen: false });
  });

  it("takes the person's pick, or none, when the user decides", async () => {
    await set({ srSlaMode: "USER" });
    const r = await newSr("zzp75 monitor", sla.picked);
    expect(await slaOf(r.id)).toEqual({ slaId: sla.picked, slaChosen: true });
    const none = await newSr("zzp75 chair");
    expect(await slaOf(none.id)).toEqual({ slaId: null, slaChosen: false });
    // An incident SLA cannot be picked for a service request.
    await expect(newSr("zzp75 desk", sla.incident)).rejects.toThrow(RequestError);
  });

  it("with both, uses the pick unless the condition match is set to win", async () => {
    await set({ srSlaMode: "BOTH", srSlaConditionWins: false });
    const r = await newSr("zzp75 phone", sla.picked);
    expect(await slaOf(r.id)).toEqual({ slaId: sla.picked, slaChosen: true });
    const unpicked = await newSr("zzp75 headset");
    expect(await slaOf(unpicked.id)).toEqual({ slaId: sla.matched, slaChosen: false });
    await set({ srSlaMode: "BOTH", srSlaConditionWins: true });
    const wins = await newSr("zzp75 tablet", sla.picked);
    expect(await slaOf(wins.id)).toEqual({ slaId: sla.matched, slaChosen: false });
  });

  it("keeps a picked SLA when other fields change, and follows a new pick", async () => {
    await set({ srSlaMode: "BOTH", srSlaConditionWins: false });
    const r = await newSr("plain request", sla.picked);
    const priority = await db.priority.findFirstOrThrow({ where: { isActive: true } });
    await updateRequest(r.id, { subject: `${P}zzp75 now matching`, priorityId: priority.id }, tech);
    expect(await slaOf(r.id)).toEqual({ slaId: sla.picked, slaChosen: true });
    // Clearing the pick hands it back to the conditions.
    await updateRequest(r.id, { slaId: null }, tech);
    expect(await slaOf(r.id)).toEqual({ slaId: sla.matched, slaChosen: false });
    await updateRequest(r.id, { slaId: sla.picked }, tech);
    expect(await slaOf(r.id)).toEqual({ slaId: sla.picked, slaChosen: true });
  });

  it("leaves incidents to the conditions whatever the mode", async () => {
    await set({ srSlaMode: "USER" });
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}incident`, requesterId, slaId: sla.incident }, tech, { source: "console" });
    expect((await slaOf(r.id)).slaChosen).toBe(false);
  });
});
