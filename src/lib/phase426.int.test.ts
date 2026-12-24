// Phase 426 and 427, against the database: a key opens the API and nothing else does, a key sees
// and does only what the person it acts as may, and an alarm opens one request however often it
// is reported.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as alarms } from "@/app/api/v1/alarms/route";
import { GET as me } from "@/app/api/v1/me/route";
import { POST as addNote } from "@/app/api/v1/requests/[number]/notes/route";
import { GET as getOne } from "@/app/api/v1/requests/[number]/route";
import { GET as list, POST as create } from "@/app/api/v1/requests/route";
import { newKey, type ApiScope } from "@/lib/api/keys";
import { resetApiLimits } from "@/lib/api/limits";
import { db } from "@/lib/db";

const MARK = "p426.int.test";
const P = "INTP426 ";
const SOURCE = "p426-int";
const ALL: ApiScope[] = ["requests.read", "requests.write", "alarms"];
let techId = "";
let bareId = "";
let requesterEmail = "";

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: `@${MARK}` } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { OR: [{ subject: { startsWith: P } }, { subject: { startsWith: `[${SOURCE}` } }] }, select: { id: true } })).map((r) => r.id);
  await db.alarm.deleteMany({ where: { source: { startsWith: SOURCE } } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.role.deleteMany({ where: { name: `${P}role` } });
}

async function keyFor(userId: string, scopes: ApiScope[] = ALL, extra: { revokedAt?: Date; expiresAt?: Date } = {}) {
  const made = newKey();
  const row = await db.apiKey.create({ data: { name: `${P}key`, prefix: made.prefix, hash: made.hash, scopes, userId, ...extra } });
  return { key: made.key, id: row.id, prefix: made.prefix };
}

const call = (path: string, key?: string | null, body?: unknown, init: RequestInit = {}) =>
  new Request(`http://desk.test${path}`, {
    method: body === undefined ? "GET" : "POST",
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    ...init,
    headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(init.headers as Record<string, string> | undefined) },
  });
const ctx = (number: number | string) => ({ params: Promise.resolve({ number: String(number) }) }) as never;

beforeAll(async () => {
  await cleanup();
  const role = await db.role.create({
    data: { name: `${P}role`, permissions: { create: ["view", "create", "edit"].map((action) => ({ module: "requests", action, scope: "ALL" as const })) } },
  });
  // The key's person never signs in themself: sign-in is off, and the key still works.
  techId = (await db.user.create({ data: { email: `tech@${MARK}`, name: "P426 Integration", userType: "TECHNICIAN", loginEnabled: false, roles: { create: { roleId: role.id } } } })).id;
  bareId = (await db.user.create({ data: { email: `bare@${MARK}`, name: "P426 No Rights", userType: "TECHNICIAN" } })).id;
  requesterEmail = (await db.user.create({ data: { email: `asker@${MARK}`, name: "P426 Asker", userType: "REQUESTER" } })).email;
});

beforeEach(() => resetApiLimits());

afterAll(async () => {
  delete process.env.API_ALARM_REQUESTS_PER_HOUR;
  delete process.env.API_RATE_PER_MINUTE;
  delete process.env.TRUSTED_PROXY_COUNT;
  await cleanup();
  await db.$disconnect();
});

describe("a key", () => {
  it("is the only thing that opens the API", async () => {
    const good = await keyFor(techId);
    const revoked = await keyFor(techId, ALL, { revokedAt: new Date() });
    const ended = await keyFor(techId, ALL, { expiresAt: new Date(Date.now() - 1000) });
    const never = newKey().key;
    for (const key of [null, never, revoked.key, ended.key, "not-a-key"]) {
      const res = await me(call("/api/v1/me", key));
      expect(res.status).toBe(401);
      expect(res.headers.get("WWW-Authenticate")).toContain("Bearer");
      expect((await res.json()).error.code).toBe("unauthorized");
    }
    // A session cookie is not a key.
    expect((await me(call("/api/v1/me", null, undefined, { headers: { Cookie: "sd_session=anything" } }))).status).toBe(401);

    const res = await me(call("/api/v1/me", good.key));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect((await res.json()).data).toEqual({ key: `${P}key`, starts_with: good.prefix, scopes: ALL, acts_as: "P426 Integration" });
    const row = await db.apiKey.findUniqueOrThrow({ where: { id: good.id } });
    expect(row.lastUsedAt).not.toBeNull();
    // Nothing kept can be turned back into the key.
    expect(JSON.stringify(row)).not.toContain(good.key.slice(13));
  });

  it("does only what it was made for, and only while its person is an active technician", async () => {
    const reader = await keyFor(techId, ["requests.read"]);
    expect((await list(call("/api/v1/requests?limit=1", reader.key))).status).toBe(200);
    const refused = await create(call("/api/v1/requests", reader.key, { subject: `${P}no` }));
    expect(refused.status).toBe(403);
    expect((await refused.json()).error.message).toContain("requests.write");
    expect((await alarms(call("/api/v1/alarms", reader.key, { source: SOURCE, key: "x", state: "problem", title: "x" }))).status).toBe(403);
    expect(await db.request.count({ where: { subject: `${P}no` } })).toBe(0);

    const asker = await db.user.findFirstOrThrow({ where: { email: requesterEmail } });
    expect((await me(call("/api/v1/me", (await keyFor(asker.id)).key))).status).toBe(403);
    const gone = await db.user.create({ data: { email: `gone@${MARK}`, name: "P426 Gone", userType: "TECHNICIAN", isActive: false } });
    expect((await me(call("/api/v1/me", (await keyFor(gone.id)).key))).status).toBe(403);
  });

  it("is slowed when it calls too often, and an address that guesses is stopped", async () => {
    const good = await keyFor(techId);
    process.env.API_RATE_PER_MINUTE = "2";
    expect((await me(call("/api/v1/me", good.key))).status).toBe(200);
    expect((await me(call("/api/v1/me", good.key))).status).toBe(200);
    const slow = await me(call("/api/v1/me", good.key));
    expect(slow.status).toBe(429);
    expect(Number(slow.headers.get("Retry-After"))).toBeGreaterThan(0);
    delete process.env.API_RATE_PER_MINUTE;
    resetApiLimits();

    // Behind the desk's own proxy the caller's address is known, and wrong keys are counted against it.
    process.env.TRUSTED_PROXY_COUNT = "1";
    const from = (address: string) => ({ headers: { "X-Forwarded-For": address } });
    for (let i = 0; i < 20; i++) expect((await me(call("/api/v1/me", newKey().key, undefined, from("203.0.113.9")))).status).toBe(401);
    const stopped = await me(call("/api/v1/me", good.key, undefined, from("203.0.113.9")));
    expect(stopped.status).toBe(429);
    expect((await stopped.json()).error.code).toBe("too_many_attempts");
    // Another address is not held back by it, and a caller with no known address is never counted with others.
    expect((await me(call("/api/v1/me", good.key, undefined, from("203.0.113.10")))).status).toBe(200);
    delete process.env.TRUSTED_PROXY_COUNT;
    for (let i = 0; i < 25; i++) expect((await me(call("/api/v1/me", newKey().key))).status).toBe(401);
    expect((await me(call("/api/v1/me", good.key))).status).toBe(200);
  });
});

describe("requests over the API", () => {
  it("are raised, read, listed and noted as the key's person", async () => {
    const key = await keyFor(techId);
    const made = await create(call("/api/v1/requests", key.key, { subject: `${P}Website form: quote wanted`, description: "Two lines\nof text", requester_email: requesterEmail.toUpperCase(), kind: "service_request" }));
    expect(made.status).toBe(201);
    const request = (await made.json()).data;
    expect(request).toMatchObject({ subject: `${P}Website form: quote wanted`, description: "Two lines\nof text", kind: "service_request", open: true, requester: { email: requesterEmail } });
    expect(request.url).toMatch(new RegExp(`/requests/${request.number}$`));

    const row = await db.request.findUniqueOrThrow({ where: { number: request.number } });
    expect(row.createdById).toBe(techId);
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: row.id, action: "api.create" } });
    expect(log.changes).toEqual({ apiKey: key.prefix });

    const one = await getOne(call(`/api/v1/requests/${request.number}`, key.key), ctx(request.number));
    expect((await one.json()).data.ref).toBe(request.ref);
    const page = await (await list(call(`/api/v1/requests?after=${request.number - 1}&limit=1&status=open`, key.key))).json();
    expect(page.data.map((r: { number: number }) => r.number)).toEqual([request.number]);
    expect(page.data[0].description).toBeUndefined();

    const note = await addNote(call(`/api/v1/requests/${request.number}/notes`, key.key, { text: "Called back: wants 20 seats." }), ctx(request.number));
    expect(note.status).toBe(201);
    expect(await db.requestComment.count({ where: { requestId: row.id, body: "Called back: wants 20 seats.", isPublic: false } })).toBe(1);
  });

  it("refuse what is not understood rather than guess", async () => {
    const key = await keyFor(techId);
    const cases: [Record<string, unknown>, string][] = [
      [{}, "subject"],
      [{ subject: `${P}x`, requester_email: `nobody@${MARK}` }, "requester_email"],
      [{ subject: `${P}x`, priority: "No Such Priority 426" }, "priority"],
      [{ subject: `${P}x`, technician: "someone" }, ""],
    ];
    for (const [body, field] of cases) {
      const res = await create(call("/api/v1/requests", key.key, body));
      expect(res.status).toBe(422);
      const error = (await res.json()).error;
      expect(error.code).toBe("invalid");
      if (field) expect(Object.keys(error.fields)).toContain(field);
    }
    expect(await db.request.count({ where: { subject: `${P}x` } })).toBe(0);
    expect((await list(call("/api/v1/requests?limit=500", key.key))).status).toBe(422);
    expect((await create(call("/api/v1/requests", key.key, undefined, { method: "POST", body: "subject=x", headers: { "Content-Type": "text/plain" } }))).status).toBe(415);
  });

  it("show a key nothing its person may not see", async () => {
    const full = await keyFor(techId);
    const bare = await keyFor(bareId);
    const made = await (await create(call("/api/v1/requests", full.key, { subject: `${P}Only for those who may` }))).json();
    expect((await list(call("/api/v1/requests", bare.key))).status).toBe(403);
    expect((await getOne(call(`/api/v1/requests/${made.data.number}`, bare.key), ctx(made.data.number))).status).toBe(404);
    expect((await addNote(call(`/api/v1/requests/${made.data.number}/notes`, bare.key, { text: "x" }), ctx(made.data.number))).status).toBe(404);
    expect((await create(call("/api/v1/requests", bare.key, { subject: `${P}x` }))).status).toBe(403);
    expect((await getOne(call("/api/v1/requests/abc", full.key), ctx("abc"))).status).toBe(404);
  });
});

describe("an alarm", () => {
  const report = async (key: string, body: Record<string, unknown>) => {
    const res = await alarms(call("/api/v1/alarms", key, { source: SOURCE, ...body }));
    return { status: res.status, body: await res.json() };
  };

  it("opens one request, counts repeats, notes that it cleared or came back, and opens a new one once the first is closed", async () => {
    const key = await keyFor(techId);
    const first = await report(key.key, { key: "nas-01/disk", state: "problem", title: "Disk almost full", detail: "94% used", severity: "critical" });
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({ opened: true, state: "problem", count: 1 });
    const number: number = first.body.data.request.number;
    const request = await db.request.findUniqueOrThrow({ where: { number } });
    expect(request.subject).toBe(`[${SOURCE}] Disk almost full`);
    expect(request.description).toContain("Key: nas-01/disk");
    expect(request.description).toContain("94% used");
    expect(request.requesterId).toBe(techId);

    for (const expected of [2, 3]) {
      const again = await report(key.key, { key: "nas-01/disk", state: "problem", title: "Disk almost full" });
      expect(again.status).toBe(200);
      expect(again.body.data).toMatchObject({ opened: false, count: expected, request: { number } });
    }
    expect(await db.request.count({ where: { subject: { startsWith: `[${SOURCE}]` } } })).toBe(1);
    expect(await db.requestComment.count({ where: { requestId: request.id } })).toBe(0);

    const cleared = await report(key.key, { key: "nas-01/disk", state: "resolved", title: "Disk almost full" });
    expect(cleared.body.data).toMatchObject({ opened: false, state: "resolved", request: { number } });
    expect(await db.requestComment.count({ where: { requestId: request.id, body: { startsWith: "The alarm cleared" } } })).toBe(1);
    // Clearing does not close: that is a technician's decision.
    expect((await db.request.findUniqueOrThrow({ where: { number }, include: { status: true } })).status.statusType).toBe("IN_PROGRESS");

    const back = await report(key.key, { key: "nas-01/disk", state: "problem", title: "Disk almost full" });
    expect(back.body.data).toMatchObject({ opened: false, state: "problem", request: { number } });
    expect(await db.requestComment.count({ where: { requestId: request.id, body: { startsWith: "The alarm is back" } } })).toBe(1);

    const done = await db.status.findFirstOrThrow({ where: { statusType: "COMPLETED", isActive: true } });
    await db.request.update({ where: { id: request.id }, data: { statusId: done.id } });
    const anew = await report(key.key, { key: "nas-01/disk", state: "problem", title: "Disk almost full" });
    expect(anew.status).toBe(201);
    expect(anew.body.data.request.number).not.toBe(number);

    expect((await report(key.key, { key: "never-seen", state: "resolved", title: "x" })).body.data).toMatchObject({ opened: false, request: null });
  });

  it("stops opening requests when a monitoring system floods the desk", async () => {
    const key = await keyFor(techId);
    process.env.API_ALARM_REQUESTS_PER_HOUR = "2";
    expect((await report(key.key, { key: "flood/1", state: "problem", title: "One" })).status).toBe(201);
    expect((await report(key.key, { key: "flood/2", state: "problem", title: "Two" })).status).toBe(201);
    const third = await report(key.key, { key: "flood/3", state: "problem", title: "Three" });
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe("alarm_limit");
    expect(await db.request.count({ where: { subject: `[${SOURCE}] Three` } })).toBe(0);
    // A repeat of one that is already open still answers.
    expect((await report(key.key, { key: "flood/1", state: "problem", title: "One" })).status).toBe(200);
    delete process.env.API_ALARM_REQUESTS_PER_HOUR;
  });

  it("opens one request when two reports of it arrive together", async () => {
    const key = await keyFor(techId);
    const body = { key: "together/1", state: "problem", title: "Link down" };
    const both = await Promise.all([report(key.key, body), report(key.key, body)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 202]);
    expect(await db.request.count({ where: { subject: `[${SOURCE}] Link down` } })).toBe(1);
  });
});
