// Phase 509: a request, a problem, a change and a release go by their reference in the mails about
// their tasks, as on their own pages; and a request known by its number alone finds its reference.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { formatRef } from "@/lib/requests/ref";
import { requestRef, requestRefs } from "@/lib/requests/refs";
import { createRequest } from "@/lib/requests/service";
import { getSetting } from "@/lib/settings";
import { sendTaskEndReminders } from "@/lib/tasks/end-reminders";
import { sendTaskStartReminders } from "@/lib/tasks/reminders";

const MARK = "@p509.int.test";
const P = "INTP509 ";
let owner = "";
let request: { id: string; number: number; kind: "INCIDENT" | "SERVICE_REQUEST" };
let problem: { id: string; number: number };

async function cleanup() {
  const people = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const ids = [...(await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })), ...(await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } }))].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.request.deleteMany({ where: { id: { in: ids } } });
  await db.problem.deleteMany({ where: { id: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
}

beforeAll(async () => {
  await cleanup();
  owner = (await db.user.create({ data: { email: `owner${MARK}`, name: "P509 owner", userType: "TECHNICIAN" } })).id;
  const made = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}laptop`, requesterId: owner }, { id: owner, name: "P509 owner", type: "user" });
  request = await db.request.findUniqueOrThrow({ where: { id: made.id }, select: { id: true, number: true, kind: true } });
  const last = (await db.problem.aggregate({ _max: { number: true } }))._max.number ?? 0;
  problem = await db.problem.create({ data: { number: last + 900_000, title: `${P}switch` } });
});
afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const mail = (entityId: string) => db.emailMessage.findMany({ where: { entityId, toAddresses: { has: `owner${MARK}` } }, select: { subject: true, textBody: true } }).then((m) => m.map((x) => `${x.subject}\n${x.textBody}`).join("\n"));

describe("a record's reference", () => {
  it("is in the mails about its tasks, before they start and before they end", async () => {
    const soon = new Date(Date.now() + 5 * 60_000);
    const task = { ownerId: owner, notifyBeforeMinutes: 60, notifyBeforeEndMinutes: 60, scheduledStart: soon, scheduledEnd: soon };
    await db.requestTask.create({ data: { requestId: request.id, title: `${P}unpack`, ...task } });
    await db.workTask.create({ data: { problemId: problem.id, title: `${P}look`, ...task } });
    await sendTaskStartReminders();
    await sendTaskEndReminders();
    const [requests, itsm] = await Promise.all([getSetting("requests"), getSetting("itsm")]);
    const ref = formatRef(request, requests);
    expect(ref).toBe(`${requests.servicePrefix}${request.number}`);
    const about = await mail(request.id);
    expect(about).toContain(`request ${ref}`);
    expect(about).not.toContain(`#${request.number}`);
    // Both reminders of each task say it so.
    const saying = (entityId: string, words: string) => db.emailMessage.count({ where: { entityId, toAddresses: { has: `owner${MARK}` }, textBody: { contains: words } } });
    expect([await saying(request.id, `request ${ref}`), await saying(problem.id, `problem ${itsm.problemPrefix}${problem.number}`)]).toEqual([2, 2]);
  });

  it("is found from its number; one that is gone keeps the bare number", async () => {
    const settings = await getSetting("requests");
    const refOf = await requestRefs([request.number, request.number, 2_000_000_000]);
    expect([refOf(request.number), refOf(2_000_000_000), await requestRef(request.number)]).toEqual([formatRef(request, settings), "#2000000000", formatRef(request, settings)]);
    expect((await requestRefs([]))(7)).toBe("#7");
  });
});