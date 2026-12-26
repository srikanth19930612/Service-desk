// Phase 131: the survey's schedule. "After every N requests completed" counts the desk's
// completed requests, whoever raised them; "of a requester" counts theirs; "every time" sends
// for each one. The organisation's survey settings are restored afterwards.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { maybeSendSurvey } from "@/lib/requests/survey";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p131.int.test";
const P = "INTP131 ";
let saved: Awaited<ReturnType<typeof getSetting<"survey">>>;
let closedId = "";
let requesterId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.surveyResponse.deleteMany({ where: { requestId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  saved = await getSetting("survey");
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P131 Requester" } })).id;
  closedId = (await db.status.findFirstOrThrow({ where: { systemKey: "closed" } })).id;
});

afterAll(async () => {
  await saveSetting("survey", saved);
  await cleanup();
  await db.$disconnect();
});

/** A request of the test requester, already closed (as the update that closes it would leave it). */
async function closedRequest(n: number) {
  const last = await db.request.aggregate({ _max: { number: true } });
  return db.request.create({ data: { number: (last._max.number ?? 0) + 1, kind: "INCIDENT", subject: `${P}${n}`, requesterId, statusId: closedId } });
}

const prefixes = { incidentPrefix: "INC-", servicePrefix: "SR-" };
const sent = (id: string) => db.surveyResponse.count({ where: { requestId: id } });

describe("the survey's schedule", () => {
  it("sends every time, or after every N completed requests of the desk or of the requester", async () => {
    const desk = await db.request.count({ where: { isDeleted: false, status: { statusType: "COMPLETED", NOT: { systemKey: "canceled" } } } });

    await saveSetting("survey", { ...saved, enabled: true, schedule: "EVERY", everyNth: 7 });
    const a = await closedRequest(1);
    await db.$transaction((tx) => maybeSendSurvey(tx, a.id, prefixes as never, "closed"));
    expect(await sent(a.id)).toBe(1);

    // The desk's count with the next one is desk + 2. An N above 2 that divides it sends for the
    // desk, where the requester's own count (2) would not; an N that does not divide it sends nothing.
    const total = desk + 2;
    const fits = Array.from({ length: 98 }, (_, i) => i + 3).find((k) => total % k === 0);
    const misses = Array.from({ length: 98 }, (_, i) => i + 3).find((k) => total % k !== 0)!;
    await saveSetting("survey", { ...saved, enabled: true, schedule: "NTH_ALL", everyNth: fits ?? misses });
    const b = await closedRequest(2);
    await db.$transaction((tx) => maybeSendSurvey(tx, b.id, prefixes as never, "closed"));
    expect(await sent(b.id)).toBe(fits ? 1 : 0);

    // Per requester: their third completed request with N = 3.
    await saveSetting("survey", { ...saved, enabled: true, schedule: "NTH_REQUESTER", everyNth: 3 });
    const c = await closedRequest(3);
    await db.$transaction((tx) => maybeSendSurvey(tx, c.id, prefixes as never, "closed"));
    expect(await sent(c.id)).toBe(1);
    const d = await closedRequest(4);
    await db.$transaction((tx) => maybeSendSurvey(tx, d.id, prefixes as never, "closed"));
    expect(await sent(d.id)).toBe(0);
  });
});
