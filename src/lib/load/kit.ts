// Phase 167: the load test kit's database work. It runs only on the load test copy: every function
// that writes first checks the copy's mark, which `npm run load -- up` sets right after seeding an
// empty database. A restored production backup never carries the mark, so its people, saved mail
// servers and webhooks are never touched by the kit. Used by scripts/load (never by the app).
import { randomBytes } from "node:crypto";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";
import { mailIdentity } from "@/lib/mail/config";
import { storeInbound } from "@/lib/mail/inbound";
import { createRequest } from "@/lib/requests/service";
import { stats, testMailSource, type LoadRole, type MailResult } from "./plan";

/** The Setting row that marks a database as the load test copy. */
export const LOAD_MARK = "loadTest.copy";
/** Every person the kit makes has an address here, and clean-up removes exactly those. */
export const LOAD_DOMAIN = "@load.test";
export const LOAD_GROUP = "Load test";
const VOLUME_PREFIX = "LOAD volume";
const MAIL_PREFIX = "LOAD mail";
/** What the made-up requests are about; the search page looks for these words. */
export const LOAD_WORDS = ["printer", "laptop", "VPN", "password", "email", "monitor", "Wi-Fi", "access", "software", "phone"] as const;
const TROUBLES = ["does not start", "is slow", "keeps asking for a password", "shows an error", "stopped working after the update", "needs replacing"];

export async function isLoadCopy() {
  return (await db.setting.findUnique({ where: { key: LOAD_MARK } })) !== null;
}

export async function requireLoadCopy() {
  if (!(await isLoadCopy())) {
    throw new Error(
      "This database is not a load test copy, so the kit will not change it. The kit works only on the copy that `npm run load -- up` makes; it never runs against production or a restored backup.",
    );
  }
}

/** Marks this database as the load test copy. Only `load up`, right after seeding an empty copy, and the tests call it. */
export async function markLoadCopy() {
  const value = { markedAt: new Date().toISOString() };
  await db.setting.upsert({ where: { key: LOAD_MARK }, create: { key: LOAD_MARK, value }, update: { value } });
}

export async function unmarkLoadCopy() {
  await db.setting.deleteMany({ where: { key: LOAD_MARK } });
}

const pad = (n: number) => String(n).padStart(4, "0");
const emailOf = (role: LoadRole, n: number) => `load-${role === "technician" ? "tech" : "req"}-${pad(n)}${LOAD_DOMAIN}`;
const nameOf = (role: LoadRole, n: number) => `Load ${role === "technician" ? "Technician" : "Requester"} ${pad(n)}`;

export type PrepareResult = { technicians: number; requesters: number; requests: number; madePeople: number; madeRequests: number; seconds: number };

/**
 * People and history for the test: technicians (Technician role, in the "Load test" group) and
 * requesters, then requests raised through the desk's own service and spread over the past year,
 * seven in every ten closed. Running it again tops up to the numbers asked for.
 */
export async function prepareLoad(o: { technicians: number; requesters: number; requests: number; onProgress?: (done: number, total: number) => void }): Promise<PrepareResult> {
  await requireLoadCopy();
  const started = Date.now();
  const [techRole, requesterRole] = await Promise.all([db.role.findUnique({ where: { name: "Technician" } }), db.role.findUnique({ where: { name: "Requester" } })]);
  if (!techRole || !requesterRole) throw new Error('The copy needs the "Technician" and "Requester" roles that the desk is seeded with.');
  const group = (await db.technicianGroup.findFirst({ where: { name: LOAD_GROUP } })) ?? (await db.technicianGroup.create({ data: { name: LOAD_GROUP, description: "People made by the load test kit." } }));

  let madePeople = 0;
  for (const [role, count] of [["technician", o.technicians], ["requester", o.requesters]] as const) {
    for (let n = 1; n <= count; n++) {
      const email = emailOf(role, n);
      if (await db.user.findUnique({ where: { email }, select: { id: true } })) continue;
      const user = await db.user.create({
        data: {
          email,
          name: nameOf(role, n),
          userType: role === "technician" ? "TECHNICIAN" : "REQUESTER",
          // No password: the kit opens their sessions itself, and nobody can sign in as them.
          passwordHash: null,
          roles: { create: { roleId: role === "technician" ? techRole.id : requesterRole.id } },
        },
      });
      if (role === "technician") await db.technicianGroupMember.create({ data: { groupId: group.id, userId: user.id } });
      madePeople++;
    }
  }

  const people = await loadPeople();
  if (!people.requesters.length || !people.technicians.length) throw new Error("Make at least one technician and one requester.");
  const existing = await db.request.count({ where: { subject: { startsWith: VOLUME_PREFIX }, requesterId: { in: people.requesters.map((r) => r.id) } } });
  const made: string[] = [];
  const makeOne = async (k: number) => {
    const requester = people.requesters[k % people.requesters.length];
    const tech = people.technicians[k % people.technicians.length];
    const word = LOAD_WORDS[k % LOAD_WORDS.length];
    const trouble = TROUBLES[Math.floor(k / LOAD_WORDS.length) % TROUBLES.length];
    const req = await createRequest(
      {
        kind: k % 3 === 0 ? "SERVICE_REQUEST" : "INCIDENT",
        subject: `${VOLUME_PREFIX} ${k + 1}: the ${word} ${trouble}`,
        description: `Made by the load test kit. My ${word} ${trouble}; it started this week and happens every day.`,
        requesterId: requester.id,
        technicianId: tech.id,
        groupId: group.id,
      },
      { id: tech.id, name: tech.name, type: "user" },
      { source: "console" },
    );
    made.push(req.id);
    if (made.length % 100 === 0) o.onProgress?.(made.length, o.requests - existing);
  };
  // Phase 396: a few at a time, so that a year of a busy desk is made in minutes.
  let next = existing;
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (next < o.requests) await makeOne(next++);
    }),
  );
  if (made.length) {
    // A year of history: spread over the past 365 days, and seven in ten closed a day or two later.
    await db.$executeRaw`UPDATE "Request" SET "createdAt" = now() - random() * interval '365 days' WHERE id = ANY(${made})`;
    await db.$executeRaw`UPDATE "Request" SET "lastActivityAt" = "createdAt" + interval '1 hour' WHERE id = ANY(${made})`;
    // Seven in every ten closed, by position rather than chance, so even a handful leaves some open
    // for the writers' notes.
    const toClose = made.filter((_, i) => i % 10 >= 3);
    const closed = await db.status.findUnique({ where: { systemKey: "closed" } });
    if (closed && toClose.length) {
      await db.$executeRaw`UPDATE "Request" SET "statusId" = ${closed.id}, "resolvedAt" = "createdAt" + interval '1 day', "closedAt" = "createdAt" + interval '2 days', "statusChangedAt" = "createdAt" + interval '2 days', "lastActivityAt" = "createdAt" + interval '2 days' WHERE id = ANY(${toClose})`;
    }
    o.onProgress?.(made.length, o.requests - existing);
  }
  return {
    technicians: people.technicians.length,
    requesters: people.requesters.length,
    requests: existing + made.length,
    madePeople,
    madeRequests: made.length,
    seconds: Math.round((Date.now() - started) / 1000),
  };
}

export type LoadPerson = { id: string; email: string; name: string };

/** The kit's people, in order. */
export async function loadPeople(): Promise<{ technicians: LoadPerson[]; requesters: LoadPerson[] }> {
  const users = await db.user.findMany({ where: { email: { endsWith: LOAD_DOMAIN }, isActive: true }, select: { id: true, email: true, name: true, userType: true }, orderBy: { email: "asc" } });
  const strip = ({ id, email, name }: LoadPerson) => ({ id, email, name });
  return { technicians: users.filter((u) => u.userType === "TECHNICIAN").map(strip), requesters: users.filter((u) => u.userType === "REQUESTER").map(strip) };
}

/** A signed-in session for one of the kit's people; the token stays in memory (only its hash is stored). */
export async function openLoadSession(userId: string): Promise<{ id: string; token: string }> {
  await requireLoadCopy();
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user?.email.endsWith(LOAD_DOMAIN)) throw new Error("The kit opens sessions only for its own people.");
  const token = randomBytes(32).toString("base64url");
  const session = await db.session.create({
    data: { tokenHash: hashToken(token), userId, expiresAt: new Date(Date.now() + 12 * 3_600_000), ipAddress: "127.0.0.1", userAgent: "Load test kit" },
  });
  return { id: session.id, token };
}

export async function closeLoadSessions(ids: string[]) {
  if (ids.length) await db.session.deleteMany({ where: { id: { in: ids } } });
}

/** The request numbers a person opens: the group's for technicians, their own for requesters. */
export async function requestNumbersFor(role: LoadRole, userId: string, openOnly = false): Promise<number[]> {
  const where = role === "technician" ? { group: { name: LOAD_GROUP } } : { requesterId: userId };
  const rows = await db.request.findMany({
    // Notes go on requests still being worked; closed ones are only read.
    where: { ...where, deletedAt: null, ...(openOnly ? { status: { statusType: "IN_PROGRESS" as const } } : {}) },
    select: { number: true },
    orderBy: { createdAt: "desc" },
    take: role === "technician" ? 500 : 100,
  });
  return rows.map((r) => r.number);
}

/** Puts one test mail from a requester in the incoming queue, as the support mailbox would. */
export async function injectTestMail(runId: string, seq: number, from: LoadPerson): Promise<boolean> {
  await requireLoadCopy();
  const word = LOAD_WORDS[seq % LOAD_WORDS.length];
  const source = testMailSource({
    from: from.email,
    fromName: from.name,
    to: (await mailIdentity()).address,
    subject: `${MAIL_PREFIX} ${runId} n${seq}: my ${word} needs help`,
    text: `Hello,\n\nMy ${word} ${TROUBLES[seq % TROUBLES.length]}. Sent by the load test kit.\n\n${from.name}`,
    messageId: `load-${runId}-${seq}@load.test`,
    date: new Date(),
  });
  return storeInbound(Buffer.from(source), `load-${runId}-${seq}`);
}

/** What became of one run's test mails, and how long each took to become a request. */
export async function testMailResult(runId: string): Promise<MailResult> {
  const mails = await db.emailMessage.findMany({
    where: { direction: "INBOUND", subject: { startsWith: `${MAIL_PREFIX} ${runId} ` } },
    select: { status: true, createdAt: true, entityType: true, entityId: true },
  });
  const requestIds = mails.filter((m) => m.entityType === "Request" && m.entityId).map((m) => m.entityId!);
  const created = new Map((await db.request.findMany({ where: { id: { in: requestIds } }, select: { id: true, createdAt: true } })).map((r) => [r.id, r.createdAt]));
  const lags = mails.flatMap((m) => {
    const at = m.entityId ? created.get(m.entityId) : undefined;
    return at ? [{ ms: Math.max(0, at.getTime() - m.createdAt.getTime()), error: null }] : [];
  });
  const count = (s: string) => mails.filter((m) => m.status === s).length;
  return { injected: mails.length, processed: count("PROCESSED"), ignored: count("IGNORED"), failed: count("FAILED"), pending: count("RECEIVED"), lag: stats(lags) };
}

export type CleanupResult = { people: number; requests: number; mails: number };

/**
 * Takes out everything the kit made: its people (their sessions, roles and notifications go with
 * them), every request they raised (with its history, notes and mails), the test mails, mail
 * addressed to them, and the "Load test" group.
 */
export async function cleanupLoad(): Promise<CleanupResult> {
  await requireLoadCopy();
  const users = await db.user.findMany({ where: { email: { endsWith: LOAD_DOMAIN } }, select: { id: true, email: true } });
  const ids = users.map((u) => u.id);
  const emails = users.map((u) => u.email);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: ids } }, { technicianId: { in: ids } }, { group: { name: LOAD_GROUP } }] }, select: { id: true } });
  const reqIds = reqs.map((r) => r.id);
  let mails = 0;
  for (let i = 0; i < reqIds.length; i += 1000) {
    const slice = reqIds.slice(i, i + 1000);
    // Rows that point at a request by type and id (no foreign key takes them with it).
    await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: slice } } });
    await db.notification.deleteMany({ where: { entityType: "Request", entityId: { in: slice } } });
    await db.recentItem.deleteMany({ where: { entityType: "Request", entityId: { in: slice } } });
    mails += (await db.emailMessage.deleteMany({ where: { entityType: "Request", entityId: { in: slice } } })).count;
    await db.request.deleteMany({ where: { id: { in: slice } } });
  }
  mails += (await db.emailMessage.deleteMany({ where: { OR: [{ subject: { startsWith: MAIL_PREFIX } }, { fromAddress: { endsWith: LOAD_DOMAIN } }, { toAddresses: { hasSome: emails.length ? emails : ["-"] } }] } })).count;
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.technicianGroup.deleteMany({ where: { name: LOAD_GROUP } });
  return { people: ids.length, requests: reqIds.length, mails };
}
