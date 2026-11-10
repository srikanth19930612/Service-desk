// Phase 167: the load test kit's database work, on the development database marked as a load copy
// for the length of the test. Nothing happens without the mark; prepare makes people and history
// through the desk's own service; sessions are real; test mail becomes requests; clean-up leaves
// the database as it found it.
import { afterAll, describe, expect, it } from "vitest";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";
import {
  cleanupLoad,
  injectTestMail,
  isLoadCopy,
  LOAD_DOMAIN,
  LOAD_GROUP,
  loadPeople,
  markLoadCopy,
  openLoadSession,
  prepareLoad,
  requestNumbersFor,
  testMailResult,
  unmarkLoadCopy,
} from "@/lib/load/kit";
import { processInboundEmails } from "@/lib/requests/inbound";

const counts = async () => ({
  users: await db.user.count(),
  requests: await db.request.count(),
  sessions: await db.session.count(),
  groups: await db.technicianGroup.count(),
  mails: await db.emailMessage.count(),
  notifications: await db.notification.count(),
  audit: await db.auditLog.count(),
});

// Whatever happens, the development database is left unmarked and without the kit's people.
afterAll(async () => {
  await markLoadCopy();
  await cleanupLoad();
  await unmarkLoadCopy();
});

describe("the load test kit (Phase 167)", () => {
  it("changes nothing in a database that is not marked as the load copy", async () => {
    await unmarkLoadCopy();
    expect(await isLoadCopy()).toBe(false);
    await expect(prepareLoad({ technicians: 1, requesters: 1, requests: 0 })).rejects.toThrow(/not a load test copy/);
    await expect(cleanupLoad()).rejects.toThrow(/not a load test copy/);
    const someone = await db.user.findFirstOrThrow({ select: { id: true } });
    await expect(openLoadSession(someone.id)).rejects.toThrow(/not a load test copy/);
  });

  it("makes people and history, opens sessions, takes in test mail, and cleans up after itself", async () => {
    await markLoadCopy();
    const before = await counts();

    const made = await prepareLoad({ technicians: 2, requesters: 3, requests: 6 });
    expect(made).toMatchObject({ technicians: 2, requesters: 3, requests: 6, madePeople: 5, madeRequests: 6 });
    // Again with the same numbers: nothing new.
    expect(await prepareLoad({ technicians: 2, requesters: 3, requests: 6 })).toMatchObject({ madePeople: 0, madeRequests: 0, requests: 6 });

    const people = await loadPeople();
    expect(people.technicians.map((p) => p.email)).toEqual([`load-tech-0001${LOAD_DOMAIN}`, `load-tech-0002${LOAD_DOMAIN}`]);
    expect(people.requesters).toHaveLength(3);
    const techs = await db.user.findMany({ where: { email: { endsWith: LOAD_DOMAIN }, userType: "TECHNICIAN" }, select: { passwordHash: true, roles: { select: { role: { select: { name: true } } } } } });
    // No password anyone could sign in with; the plain Technician role, no Setup rights.
    expect(techs.every((t) => t.passwordHash === null && t.roles.map((r) => r.role.name).join() === "Technician")).toBe(true);
    const group = await db.technicianGroup.findFirstOrThrow({ where: { name: LOAD_GROUP }, include: { members: true } });
    expect(group.members).toHaveLength(2);

    const volume = await db.request.findMany({ where: { groupId: group.id }, select: { number: true, createdAt: true, technicianId: true, status: { select: { systemKey: true } } } });
    expect(volume).toHaveLength(6);
    expect(volume.every((r) => r.technicianId && ["open", "closed"].includes(r.status.systemKey ?? ""))).toBe(true);
    // Seven in every ten closed by position: of six, the first three stay open.
    expect(volume.filter((r) => r.status.systemKey === "open")).toHaveLength(3);
    // Spread over the past year, not all made today.
    expect(volume.some((r) => Date.now() - r.createdAt.getTime() > 86_400_000)).toBe(true);
    expect((await requestNumbersFor("technician", people.technicians[0].id)).sort()).toEqual(volume.map((r) => r.number).sort());
    // Writers add notes only to requests still being worked.
    const open = await requestNumbersFor("technician", people.technicians[0].id, true);
    expect(open.sort()).toEqual(volume.filter((r) => r.status.systemKey === "open").map((r) => r.number).sort());
    expect(await requestNumbersFor("requester", people.requesters[0].id)).toHaveLength(2);

    // A real session: only its hash is stored, and only for the kit's own people.
    const session = await openLoadSession(people.requesters[0].id);
    const row = await db.session.findUniqueOrThrow({ where: { tokenHash: hashToken(session.token) } });
    expect(row).toMatchObject({ id: session.id, userId: people.requesters[0].id, userAgent: "Load test kit" });
    const outsider = await db.user.findFirstOrThrow({ where: { NOT: { email: { endsWith: LOAD_DOMAIN } } }, select: { id: true } });
    await expect(openLoadSession(outsider.id)).rejects.toThrow(/only for its own people/);

    // Test mail goes into the incoming queue and becomes requests from the requesters.
    const runId = `t${Date.now()}`;
    for (let i = 0; i < 3; i++) expect(await injectTestMail(runId, i, people.requesters[i])).toBe(true);
    expect(await injectTestMail(runId, 0, people.requesters[0])).toBe(false);
    expect(await testMailResult(runId)).toMatchObject({ injected: 3, pending: 3, processed: 0 });
    await processInboundEmails(200);
    const mail = await testMailResult(runId);
    expect(mail).toMatchObject({ injected: 3, processed: 3, pending: 0, failed: 0, ignored: 0 });
    expect(mail.lag.count).toBe(3);
    const fromMail = await db.request.findMany({ where: { subject: { startsWith: `LOAD mail ${runId}` } }, select: { requesterId: true } });
    expect(fromMail.map((r) => r.requesterId).sort()).toEqual(people.requesters.map((p) => p.id).sort());

    const gone = await cleanupLoad();
    expect(gone.people).toBe(5);
    expect(gone.requests).toBe(9);
    expect(await db.user.count({ where: { email: { endsWith: LOAD_DOMAIN } } })).toBe(0);
    expect(await db.technicianGroup.count({ where: { name: LOAD_GROUP } })).toBe(0);
    expect(await db.emailMessage.count({ where: { subject: { startsWith: "LOAD " } } })).toBe(0);
    expect(await counts()).toEqual(before);
  });
});
