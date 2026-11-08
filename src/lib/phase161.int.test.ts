// Phase 161: security hardening from the 2026-11-08 review (docs/security/2026-11-08-review.md).
// Webhooks kept off this server and the internal network, unless the server configuration allows
// a host, and their header values sealed in the database; received mail refused when the
// receiving server found its sender forged; sign-in failures held per account and address.
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ACCOUNT_LIMITS, clearAccountFailures, isAccountThrottled, recordAccountFailure } from "@/lib/auth/throttle";
import { sealConfigHeaders, testWebhook } from "@/lib/automation/webhooks";
import { db } from "@/lib/db";
import { storeInbound } from "@/lib/mail/inbound";
import { processInboundEmails } from "@/lib/requests/inbound";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p161.int.test";
const P = "P161 ";
const KEY = Buffer.alloc(32, 7).toString("base64");
const envBefore = { key: process.env.SETTINGS_SECRET_KEY, allow: process.env.WEBHOOK_ALLOWED_HOSTS };

let server: Server;
let port = 0;
const seen: { headers: IncomingMessage["headers"]; body: string }[] = [];

async function cleanup() {
  const actions = await db.customAction.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  await db.webhookCall.deleteMany({ where: { actionId: { in: actions.map((a) => a.id) } } });
  await db.customAction.deleteMany({ where: { id: { in: actions.map((a) => a.id) } } });
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  for (const id of ids) await clearAccountFailures(id);
  const requests = await db.request.findMany({ where: { OR: [{ requesterId: { in: ids } }, { subject: { startsWith: P } }] }, select: { id: true } });
  await db.emailMessage.deleteMany({ where: { OR: [{ fromAddress: { endsWith: MARK } }, { entityId: { in: requests.map((r) => r.id) } }] } });
  await db.request.deleteMany({ where: { id: { in: requests.map((r) => r.id) } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  process.env.SETTINGS_SECRET_KEY = KEY;
  server = createServer((req, res) => {
    // A stand-in that never answers, and one that answers but never finishes its body.
    if (req.url?.startsWith("/hang")) return;
    if (req.url?.startsWith("/drip")) {
      res.writeHead(200);
      res.write("x");
      return;
    }
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      seen.push({ headers: req.headers, body });
      res.writeHead(204).end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  process.env.SETTINGS_SECRET_KEY = envBefore.key;
  if (envBefore.allow === undefined) delete process.env.WEBHOOK_ALLOWED_HOSTS;
  else process.env.WEBHOOK_ALLOWED_HOSTS = envBefore.allow;
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await cleanup();
  await db.$disconnect();
});

let hooks = 0;

describe("webhooks (SEC-01, SEC-14)", () => {
  async function hook(host: string, path = "hook") {
    const config = sealConfigHeaders({ url: `http://${host}:${port}/${path}`, method: "POST" as const, headers: [{ name: "X-Api-Key", value: "p161-not-a-real-key" }], params: [{ name: "ref", value: "{{request.ref}}" }] });
    return db.customAction.create({ data: { name: `${P}hook ${host} ${++hooks}`, kind: "WEBHOOK", config } });
  }

  it("never call this server by name or address, and seal the header values they keep", async () => {
    delete process.env.WEBHOOK_ALLOWED_HOSTS;
    const byName = await hook("localhost");
    const stored = (byName.config as { headers: { value: string }[] }).headers[0].value;
    expect(stored.startsWith("v1:")).toBe(true);
    expect(stored).not.toContain("p161-not-a-real-key");

    const before = seen.length;
    const refused = await testWebhook(byName.id);
    expect(refused.error).toMatch(/own address/);
    expect(refused.statusCode).toBeNull();
    const byAddress = await testWebhook((await hook("[::ffff:127.0.0.1]")).id);
    expect(byAddress.error).toMatch(/own address/);
    expect(seen.length).toBe(before);
  });

  it("call a host the server configuration allows, with the header opened only on the wire", async () => {
    process.env.WEBHOOK_ALLOWED_HOSTS = "127.0.0.1";
    const action = await hook("127.0.0.1");
    const call = await testWebhook(action.id);
    expect([call.statusCode, call.error]).toEqual([204, null]);
    const got = seen.at(-1)!;
    expect(got.headers["x-api-key"]).toBe("p161-not-a-real-key");
    expect(JSON.parse(got.body).ref).toBe("INC-0");
    // The call log keeps the header sealed too.
    const logged = (call.headers as Record<string, string>)["X-Api-Key"];
    expect(logged.startsWith("v1:")).toBe(true);
    delete process.env.WEBHOOK_ALLOWED_HOSTS;
  });

  it("let a name that resolves inside through only when the name itself is allowed", async () => {
    process.env.WEBHOOK_ALLOWED_HOSTS = "127.0.0.1";
    // "localhost" resolves to an allowed address, but local names stay refused unless listed.
    expect((await testWebhook((await hook("localhost")).id)).error).toMatch(/own address/);
    process.env.WEBHOOK_ALLOWED_HOSTS = "localhost";
    expect((await testWebhook((await hook("localhost")).id)).statusCode).toBe(204);
    delete process.env.WEBHOOK_ALLOWED_HOSTS;
  });
});

describe("a slow endpoint (Phase 161)", () => {
  it("is cut off after ten seconds in all, and one that answers is done at its status", async () => {
    process.env.WEBHOOK_ALLOWED_HOSTS = "127.0.0.1";
    try {
      const config = (path: string) => sealConfigHeaders({ url: `http://127.0.0.1:${port}/${path}`, method: "POST" as const, headers: [], params: [] });
      const drip = await db.customAction.create({ data: { name: `${P}drip`, kind: "WEBHOOK", config: config("drip") } });
      let started = Date.now();
      const answered = await testWebhook(drip.id);
      expect([answered.statusCode, answered.error]).toEqual([200, null]);
      expect(Date.now() - started).toBeLessThan(5_000);

      const hang = await db.customAction.create({ data: { name: `${P}hang`, kind: "WEBHOOK", config: config("hang") } });
      started = Date.now();
      const cut = await testWebhook(hang.id);
      expect(cut.error).toBe("Timed out after 10 seconds");
      expect(Date.now() - started).toBeLessThan(14_000);
    } finally {
      delete process.env.WEBHOOK_ALLOWED_HOSTS;
    }
  }, 30_000);
});

describe("received mail with a forged sender (SEC-02)", () => {
  const mime = (from: string, results: string[], id: string) =>
    Buffer.from(
      [...results.map((r) => `Authentication-Results: ${r}`), `From: Someone <${from}>`, "To: support@servicedesk.test", `Subject: ${P}mail ${id}`, `Message-ID: <${id}@p161>`, "Date: Sun, 08 Nov 2026 08:00:00 +0000", "", "Please help."].join("\r\n"),
    );

  it("keep the receiving server's verdict when the mail is stored", async () => {
    await storeInbound(mime(`a${MARK}`, ["mx.example.net; dmarc=fail header.from=p161.int.test", "dmarc=pass"], "verdict-1"), "x");
    await storeInbound(mime(`a${MARK}`, ["mx.example.net; dkim=pass header.d=p161.int.test"], "verdict-2"), "x");
    await storeInbound(mime(`a${MARK}`, [], "verdict-3"), "x");
    const rows = await db.emailMessage.findMany({ where: { messageId: { in: ["<verdict-1@p161>", "<verdict-2@p161>", "<verdict-3@p161>"] } }, orderBy: { messageId: "asc" } });
    expect(rows.map((r) => (r.headers as { senderAuth: string }).senderAuth)).toEqual(["fail", "pass", "none"]);
    expect((rows[0].headers as { authResults: string }).authResults).toContain("dmarc=fail");
    await db.emailMessage.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
  });

  it("refuse forged mail, and with the strict check also mail nobody vouched for", async () => {
    const mail = await getSetting("mail");
    const inbound = (n: string, senderAuth: string) =>
      db.emailMessage.create({ data: { direction: "INBOUND", status: "RECEIVED", messageId: `<${n}-${Date.now()}@p161>`, fromAddress: `${n}${MARK}`, toAddresses: ["support@servicedesk.test"], subject: `${P}${n}`, textBody: "Hello", headers: { senderAuth } } });
    try {
      const forged = await inbound("forged", "fail");
      const plain = await inbound("plain", "none");
      const vouched = await inbound("vouched", "pass");
      await processInboundEmails();
      const [f, p, v] = await Promise.all([forged, plain, vouched].map((m) => db.emailMessage.findUniqueOrThrow({ where: { id: m.id } })));
      expect([f.status, f.entityId]).toEqual(["IGNORED", null]);
      expect(f.note).toMatch(/forged/);
      expect(p.entityId).not.toBeNull();
      expect(v.entityId).not.toBeNull();

      await saveSetting("mail", { ...mail, senderCheck: "unverified" });
      const unproven = await inbound("unproven", "none");
      await processInboundEmails();
      const u = await db.emailMessage.findUniqueOrThrow({ where: { id: unproven.id } });
      expect([u.status, u.entityId]).toEqual(["IGNORED", null]);
      expect(u.note).toMatch(/could not be verified/);

      await saveSetting("mail", { ...mail, senderCheck: "off" });
      const trusted = await inbound("trusted", "fail");
      await processInboundEmails();
      expect((await db.emailMessage.findUniqueOrThrow({ where: { id: trusted.id } })).entityId).not.toBeNull();
    } finally {
      await saveSetting("mail", mail);
    }
  });
});

describe("sign-in failures (SEC-08)", () => {
  it("hold back one address after five, and lock the account only after twenty from anywhere", async () => {
    const user = await db.user.create({ data: { email: `lock${MARK}`, name: "P161 Lock", userType: "TECHNICIAN" } });
    for (let i = 0; i < ACCOUNT_LIMITS.perAddress; i++) expect(await recordAccountFailure(user.id, "203.0.113.9")).toBe(false);
    expect(await isAccountThrottled(user.id, "203.0.113.9")).toBe(true);
    // The owner, from another address, is not held back by a stranger's guesses.
    expect(await isAccountThrottled(user.id, "198.51.100.20")).toBe(false);

    let locked = false;
    for (let i = ACCOUNT_LIMITS.perAddress; i < ACCOUNT_LIMITS.perAccount; i++) locked = await recordAccountFailure(user.id, `192.0.2.${i}`);
    expect(locked).toBe(true);

    await clearAccountFailures(user.id);
    expect(await isAccountThrottled(user.id, "203.0.113.9")).toBe(false);
  });
});
